// Calls Gemini with the user's own API key when they have added one, and
// with Finora's key otherwise. If the user's key is rejected (invalid,
// restricted) or out of quota, its status is recorded so Settings can show it,
// and the request is retried once with Finora's key, so the feature keeps
// working.
//
// Pure TypeScript with injected dependencies (no Deno or npm imports), so the
// app's Jest suite can test it. Keys are never logged.

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export type KeyStatus = 'active' | 'invalid' | 'quota';

export interface UserKey {
  key: string;
  status: KeyStatus;
  updatedAt: string;
}

/** Minimal slice of a Supabase admin client: only rpc is used. */
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export interface GeminiDeps {
  admin: RpcClient;
  userId: string;
  serverKey: string | undefined;
  fetch: typeof fetch;
  now?: () => number;
}

/** A key out of quota is tried again after this long (Gemini quotas reset per minute or per day). */
export const QUOTA_RETRY_MS = 60 * 60 * 1000;

/** Whether the user's key should be tried for this request. */
export function shouldUseUserKey(key: UserKey | null, now: number): boolean {
  if (!key) return false;
  if (key.status === 'active') return true;
  if (key.status === 'quota') return now - Date.parse(key.updatedAt) >= QUOTA_RETRY_MS;
  return false; // invalid: only replacing the key brings it back
}

/**
 * What a failed Gemini response says about the key. 'other' means the
 * request itself failed (e.g. too large, server error), not the key.
 */
export async function classifyFailure(response: Response): Promise<'invalid' | 'quota' | 'other'> {
  if (response.status === 429) return 'quota';
  if (response.status === 401 || response.status === 403) return 'invalid';
  if (response.status === 400) {
    const body = await response.clone().json().catch(() => null);
    const details: { reason?: string }[] = Array.isArray(body?.error?.details) ? body.error.details : [];
    if (details.some((d) => d?.reason === 'API_KEY_INVALID')) return 'invalid';
    if (/api key/i.test(String(body?.error?.message ?? ''))) return 'invalid';
  }
  return 'other';
}

/** A Gemini API key looks like "AIza" + 35 characters; accept small variations, reject obvious junk. */
export function looksLikeGeminiKey(key: string): boolean {
  return /^[A-Za-z0-9_-]{30,64}$/.test(key);
}

export function last4(key: string): string {
  return key.slice(-4);
}

export async function readUserKey(admin: RpcClient, userId: string): Promise<UserKey | null> {
  const { data, error } = await admin.rpc('finora_ai_key_get', { p_user_id: userId });
  if (error) {
    console.error('ai key lookup failed', { message: error.message });
    return null; // fall back to Finora's key rather than failing the request
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row.key !== 'string') return null;
  return { key: row.key, status: row.status as KeyStatus, updatedAt: String(row.updated_at) };
}

async function markStatus(admin: RpcClient, userId: string, status: KeyStatus): Promise<void> {
  const { error } = await admin.rpc('finora_ai_key_mark', { p_user_id: userId, p_status: status });
  if (error) console.error('ai key status update failed', { status, message: error.message });
}

export interface GeminiResult {
  response: Response;
  /** Whose key produced the response. */
  keyOwner: 'user' | 'server';
}

/**
 * POSTs to a Gemini endpoint (e.g. "models/x:generateContent") with the right key.
 * Throws 'not-configured' when neither key is available; network errors propagate.
 */
export async function callGemini(deps: GeminiDeps, path: string, body: string, signal?: AbortSignal): Promise<GeminiResult> {
  const now = (deps.now ?? Date.now)();
  const post = (key: string) =>
    deps.fetch(`${GEMINI_BASE}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body,
      signal,
    });

  const userKey = await readUserKey(deps.admin, deps.userId);
  if (userKey && shouldUseUserKey(userKey, now)) {
    let response: Response | null = null;
    try {
      response = await post(userKey.key);
    } catch (e) {
      // A network failure is not the key's fault: try Finora's key below without changing its status.
      if (signal?.aborted) throw e;
    }
    if (response) {
      if (response.ok) {
        if (userKey.status !== 'active') await markStatus(deps.admin, deps.userId, 'active');
        return { response, keyOwner: 'user' };
      }
      const failure = await classifyFailure(response);
      if (failure === 'other') return { response, keyOwner: 'user' }; // the request is at fault; another key won't help
      await markStatus(deps.admin, deps.userId, failure);
    }
  }

  if (!deps.serverKey) throw new Error('not-configured');
  return { response: await post(deps.serverKey), keyOwner: 'server' };
}

/**
 * Checks a key with a free metadata call (no tokens used). 'ok', or why it was rejected.
 */
export async function validateKey(fetchFn: typeof fetch, key: string): Promise<'ok' | 'invalid' | 'quota' | 'unreachable'> {
  let response: Response;
  try {
    response = await fetchFn(`${GEMINI_BASE}/models?pageSize=1`, {
      headers: { 'x-goog-api-key': key },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return 'unreachable';
  }
  if (response.ok) return 'ok';
  const failure = await classifyFailure(response);
  if (failure === 'quota') return 'quota';
  if (failure === 'invalid' || response.status === 400 || response.status === 404) return 'invalid';
  return 'unreachable';
}
