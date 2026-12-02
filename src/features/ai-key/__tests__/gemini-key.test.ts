/**
 * The shared Gemini helper used by the Edge Functions (supabase/functions/_shared/gemini.ts):
 * the user's own key first, Finora's key as the fallback.
 */
import {
  callGemini,
  classifyFailure,
  looksLikeGeminiKey,
  QUOTA_RETRY_MS,
  shouldUseUserKey,
  validateKey,
  type RpcClient,
} from '../../../../supabase/functions/_shared/gemini';

/** Just enough of Response for the helper. */
function res(status: number, body: unknown = {}): Response {
  const make = (): Response =>
    ({ status, ok: status >= 200 && status < 300, json: async () => body, clone: () => make() }) as unknown as Response;
  return make();
}

const NOW = Date.parse('2026-11-28T12:00:00Z');

function fakeAdmin(row: { key: string; status: string; updated_at: string } | null) {
  const marks: string[] = [];
  const admin: RpcClient = {
    rpc: async (fn, args) => {
      if (fn === 'finora_ai_key_get') return { data: row ? [row] : [], error: null };
      if (fn === 'finora_ai_key_mark') {
        marks.push(String(args.p_status));
        return { data: null, error: null };
      }
      throw new Error(`unexpected ${fn}`);
    },
  };
  return { admin, marks };
}

/** fetch that answers per key: keysToStatus['user-key'] = 200, etc. */
function fakeFetch(keysToStatus: Record<string, number | Response>) {
  const used: string[] = [];
  const f = (async (_url: string, init?: RequestInit) => {
    const key = (init?.headers as Record<string, string>)['x-goog-api-key'];
    used.push(key);
    const answer = keysToStatus[key];
    return typeof answer === 'number' ? res(answer) : answer;
  }) as unknown as typeof fetch;
  return { f, used };
}

const userRow = (status = 'active', updated_at = '2026-11-28T11:59:00Z') => ({ key: 'user-key', status, updated_at });

describe('callGemini', () => {
  it("uses the user's key when it is active", async () => {
    const { admin } = fakeAdmin(userRow());
    const { f, used } = fakeFetch({ 'user-key': 200, 'server-key': 200 });
    const out = await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'models/m:generateContent', '{}');
    expect(out.keyOwner).toBe('user');
    expect(used).toEqual(['user-key']);
  });

  it("uses Finora's key when the user has none", async () => {
    const { admin } = fakeAdmin(null);
    const { f, used } = fakeFetch({ 'server-key': 200 });
    const out = await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(out.keyOwner).toBe('server');
    expect(used).toEqual(['server-key']);
  });

  it.each([
    [401, 'invalid'],
    [403, 'invalid'],
    [429, 'quota'],
  ])('marks the key on %i and retries once with Finora’s key', async (status, mark) => {
    const { admin, marks } = fakeAdmin(userRow());
    const { f, used } = fakeFetch({ 'user-key': status, 'server-key': 200 });
    const out = await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(out.keyOwner).toBe('server');
    expect(out.response.ok).toBe(true);
    expect(marks).toEqual([mark]);
    expect(used).toEqual(['user-key', 'server-key']);
  });

  it('treats a 400 that names the API key as an invalid key', async () => {
    const { admin, marks } = fakeAdmin(userRow());
    const bad = res(400, { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
    const { f } = fakeFetch({ 'user-key': bad, 'server-key': 200 });
    await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(marks).toEqual(['invalid']);
  });

  it('does not blame the key for a bad request, and does not retry', async () => {
    const { admin, marks } = fakeAdmin(userRow());
    const { f, used } = fakeFetch({ 'user-key': res(400, { error: { status: 'INVALID_ARGUMENT', message: 'Request too large' } }) });
    const out = await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(out.response.status).toBe(400);
    expect(marks).toEqual([]);
    expect(used).toEqual(['user-key']);
  });

  it('skips an invalid key until it is replaced', async () => {
    const { admin } = fakeAdmin(userRow('invalid'));
    const { f, used } = fakeFetch({ 'server-key': 200 });
    await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(used).toEqual(['server-key']);
  });

  it('tries a key out of quota again after an hour, and marks it active when it works', async () => {
    const old = new Date(NOW - QUOTA_RETRY_MS - 1000).toISOString();
    const { admin, marks } = fakeAdmin(userRow('quota', old));
    const { f, used } = fakeFetch({ 'user-key': 200 });
    const out = await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(out.keyOwner).toBe('user');
    expect(used).toEqual(['user-key']);
    expect(marks).toEqual(['active']);
  });

  it('falls back when the user key request fails on the network', async () => {
    const { admin, marks } = fakeAdmin(userRow());
    const used: string[] = [];
    const f = (async (_u: string, init?: RequestInit) => {
      const key = (init?.headers as Record<string, string>)['x-goog-api-key'];
      used.push(key);
      if (key === 'user-key') throw new TypeError('network');
      return res(200);
    }) as unknown as typeof fetch;
    const out = await callGemini({ admin, userId: 'u', serverKey: 'server-key', fetch: f, now: () => NOW }, 'p', '{}');
    expect(out.keyOwner).toBe('server');
    expect(marks).toEqual([]); // not the key's fault
  });

  it('reports not-configured when there is no key at all', async () => {
    const { admin } = fakeAdmin(null);
    await expect(callGemini({ admin, userId: 'u', serverKey: undefined, fetch: fakeFetch({}).f, now: () => NOW }, 'p', '{}')).rejects.toThrow('not-configured');
  });
});

describe('key checks', () => {
  it('recognises the shape of a Gemini key', () => {
    expect(looksLikeGeminiKey('AIzaSyD-abcdefghijklmnopqrstuvwxyz01234')).toBe(true);
    expect(looksLikeGeminiKey('hello world')).toBe(false);
    expect(looksLikeGeminiKey('short')).toBe(false);
  });

  it('classifies failures', async () => {
    expect(await classifyFailure(res(429))).toBe('quota');
    expect(await classifyFailure(res(403))).toBe('invalid');
    expect(await classifyFailure(res(500))).toBe('other');
  });

  it('validates a key with a free call', async () => {
    const ok = (async () => res(200)) as unknown as typeof fetch;
    const rejected = (async () => res(400, { error: { details: [{ reason: 'API_KEY_INVALID' }] } })) as unknown as typeof fetch;
    const down = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await validateKey(ok, 'k')).toBe('ok');
    expect(await validateKey(rejected, 'k')).toBe('invalid');
    expect(await validateKey(down, 'k')).toBe('unreachable');
  });

  it('decides when to use the user key', () => {
    expect(shouldUseUserKey(null, NOW)).toBe(false);
    expect(shouldUseUserKey({ key: 'k', status: 'active', updatedAt: '2026-11-28T11:00:00Z' }, NOW)).toBe(true);
    expect(shouldUseUserKey({ key: 'k', status: 'quota', updatedAt: '2026-11-28T11:30:00Z' }, NOW)).toBe(false);
    expect(shouldUseUserKey({ key: 'k', status: 'invalid', updatedAt: '2026-11-01T00:00:00Z' }, NOW)).toBe(false);
  });
});
