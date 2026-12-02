// Finora's AI assistant. Two modes, both stateless:
//
//   mode "voice": a short spoken clip ("chai 20 and metro 40 from cash") becomes
//     transaction DRAFTS. The app opens its normal form so the user confirms
//     each one; nothing is saved here.
//   mode "query": a question ("food in Diwali week?") becomes a STRUCTURED
//     FILTER. The app runs it against the on-device database. Gemini never
//     sees transactions or amounts from the database and never writes SQL.
//
// Every answer is validated against the category and account ids the app
// sent; unknown ids are dropped. Audio and questions are passed to Gemini and
// never stored or logged.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { adminClient, json, requireUser } from '../_shared/auth.ts';
import { callGemini } from '../_shared/gemini.ts';
import {
  AGGREGATES,
  DEFAULT_MODEL,
  FLAVOUR_INSTRUCTIONS,
  FLAVOUR_KINDS,
  FLAVOUR_LANGUAGES,
  FLAVOUR_SCHEMA,
  FLAVOUR_TEMPERATURE,
  flavourParts,
  MAX_FLAVOUR_LINES,
  geminiAudioType,
  geminiBody,
  GROUP_BYS,
  QUERY_INSTRUCTIONS,
  QUERY_SCHEMA,
  queryParts,
  VOICE_INSTRUCTIONS,
  VOICE_SCHEMA,
  voiceParts,
} from './prompts.ts';

/**
 * ≈ 60 s of the app's 32 kbps mono AAC or Opus is ~320 KB of base64; 1.5 MB
 * leaves headroom for browsers that ignore the requested bit rate (Safari).
 */
const MAX_AUDIO_BASE64 = 1_500_000;
const MAX_AUDIO_MS = 61_000;
const MAX_BODY_BYTES = 1_700_000;
const MAX_QUESTION = 300;
const MAX_CATEGORIES = 200;
const MAX_ACCOUNTS = 50;
const MAX_NAME = 60;
const MAX_DRAFTS = 10;
const MAX_NOTE = 100;
const MAX_TEXT = 60;
const MAX_AMOUNT_MINOR = 1e13;
const MAX_MIME = 100;
/** A short BCP 47-style tag ("hi", "en-IN") or "hinglish". */
const LANGUAGE = /^(?:[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?|hinglish)$/;
const ID = /^[A-Za-z0-9_:.-]{1,80}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

type Kind = 'expense' | 'income' | 'transfer';

interface Context {
  today: string;
  currency: string;
  categories: { id: string; name: string; kind: 'expense' | 'income' }[];
  accounts: { id: string; name: string }[];
}

// ---------------------------------------------------------------- input validation

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2200 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim() : '');

function parseContext(raw: unknown): Context | null {
  if (!isObject(raw)) return null;
  const { today, currency, categories, accounts } = raw;
  if (!isIsoDate(today) || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  if (!Array.isArray(categories) || categories.length === 0 || categories.length > MAX_CATEGORIES) return null;
  if (!Array.isArray(accounts) || accounts.length > MAX_ACCOUNTS) return null;
  const cats: Context['categories'] = [];
  for (const c of categories) {
    if (!isObject(c) || typeof c.id !== 'string' || !ID.test(c.id) || (c.kind !== 'expense' && c.kind !== 'income')) return null;
    const name = cleanName(c.name);
    if (name === '' || name.length > MAX_NAME) return null;
    cats.push({ id: c.id, name, kind: c.kind });
  }
  const accs: Context['accounts'] = [];
  for (const a of accounts) {
    if (!isObject(a) || typeof a.id !== 'string' || !ID.test(a.id)) return null;
    const name = cleanName(a.name);
    if (name === '' || name.length > MAX_NAME) return null;
    accs.push({ id: a.id, name });
  }
  return { today, currency, categories: cats, accounts: accs };
}

// ---------------------------------------------------------------- output validation

const toMinor = (major: unknown): number | null => {
  if (typeof major !== 'number' || !Number.isFinite(major) || major < 0) return null;
  const minor = Math.round(major * 100);
  return minor <= MAX_AMOUNT_MINOR ? minor : null;
};

function sanitizeDrafts(raw: unknown, ctx: Context) {
  const list = isObject(raw) && Array.isArray(raw.transactions) ? raw.transactions : [];
  const categoryKind = new Map(ctx.categories.map((c) => [c.id, c.kind]));
  const accountIds = new Set(ctx.accounts.map((a) => a.id));
  const earliest = addDays(ctx.today, -400);
  const latest = addDays(ctx.today, 60);
  const drafts = [];
  for (const item of list.slice(0, MAX_DRAFTS)) {
    if (!isObject(item)) continue;
    const kind: Kind = item.kind === 'income' || item.kind === 'transfer' ? item.kind : 'expense';
    const amountMinor = toMinor(item.amount);
    if (amountMinor === null || amountMinor === 0) continue;
    const categoryId =
      kind !== 'transfer' && typeof item.categoryId === 'string' && categoryKind.get(item.categoryId) === kind ? item.categoryId : null;
    const accountId = typeof item.accountId === 'string' && accountIds.has(item.accountId) ? item.accountId : null;
    const toAccountId =
      kind === 'transfer' && typeof item.toAccountId === 'string' && accountIds.has(item.toAccountId) && item.toAccountId !== accountId
        ? item.toAccountId
        : null;
    const occurredOn = isIsoDate(item.occurredOn) && item.occurredOn >= earliest && item.occurredOn <= latest ? item.occurredOn : ctx.today;
    const note = cleanName(item.note).slice(0, MAX_NOTE);
    drafts.push({ kind, amountMinor, categoryId, accountId, toAccountId, note, occurredOn });
  }
  return drafts;
}

function sanitizeFilter(raw: unknown, ctx: Context) {
  if (!isObject(raw)) return null;
  const categoryIds = new Set(ctx.categories.map((c) => c.id));
  const accountIds = new Set(ctx.accounts.map((a) => a.id));
  const ids = (v: unknown, known: Set<string>) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && known.has(x)))] : [];
  const text = cleanName(raw.text).slice(0, MAX_TEXT);
  return {
    kind: raw.kind === 'expense' || raw.kind === 'income' || raw.kind === 'transfer' ? raw.kind : null,
    categoryIds: ids(raw.categoryIds, categoryIds),
    accountIds: ids(raw.accountIds, accountIds),
    dateFrom: isIsoDate(raw.dateFrom) ? raw.dateFrom : null,
    dateTo: isIsoDate(raw.dateTo) ? raw.dateTo : null,
    text: text === '' ? null : text,
    minMinor: toMinor(raw.minAmount),
    maxMinor: toMinor(raw.maxAmount),
    aggregate: AGGREGATES.includes(raw.aggregate as string) ? raw.aggregate : 'list',
    groupBy: GROUP_BYS.includes(raw.groupBy as string) ? raw.groupBy : 'none',
  };
}

// ---------------------------------------------------------------- Gemini

class UpstreamError extends Error {}

async function askGemini(
  admin: SupabaseClient,
  userId: string,
  instructions: string,
  parts: unknown[],
  schema: unknown,
  temperature = 0,
): Promise<unknown> {
  // `||`, not `??`: an empty GEMINI_MODEL secret means "use the default".
  const model = Deno.env.get('GEMINI_MODEL') || DEFAULT_MODEL;
  let response: Response;
  let keyOwner: 'user' | 'server';
  try {
    // The user's own key if they added one, otherwise (or if it fails) Finora's.
    ({ response, keyOwner } = await callGemini(
      { admin, userId, serverKey: Deno.env.get('GEMINI_API_KEY'), fetch },
      `models/${encodeURIComponent(model)}:generateContent`,
      JSON.stringify(geminiBody(instructions, parts, schema, temperature)),
      AbortSignal.timeout(30_000),
    ));
  } catch (e) {
    if (e instanceof Error && e.message === 'not-configured') throw e;
    // Status only: never log the request, which holds the user's audio or question.
    console.error('Gemini request failed', { error: e instanceof Error ? e.name : 'unknown', model });
    throw new UpstreamError();
  }
  if (!response.ok) {
    // Google's status code name ("INVALID_ARGUMENT") helps debugging; the message is not logged in case it quotes input.
    const reason = await response
      .json()
      .then((b) => (typeof b?.error?.status === 'string' ? b.error.status : null))
      .catch(() => null);
    console.error('Gemini request failed', { status: response.status, reason, model, keyOwner });
    throw new UpstreamError();
  }
  const result = await response.json();
  const out: { text?: string; thought?: boolean }[] = result?.candidates?.[0]?.content?.parts ?? [];
  const text = out.find((p) => typeof p.text === 'string' && !p.thought)?.text;
  try {
    return JSON.parse(text ?? '');
  } catch {
    console.error('Gemini returned unparseable output', { model, finishReason: result?.candidates?.[0]?.finishReason ?? null });
    throw new UpstreamError();
  }
}

// ---------------------------------------------------------------- handler

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const admin = adminClient();
  const user = await requireUser(req, admin);
  if (!user) return json({ error: 'Not signed in' }, 401);

  const declared = Number(req.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY_BYTES) return json({ error: 'Request is too large' }, 413);
  let body: unknown;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: 'Request is too large' }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  if (!isObject(body)) return json({ error: 'Body must be a JSON object' }, 400);

  // Playful text needs no transactions, categories or accounts, so it is handled before the context check.
  // Facts are limited to numbers and booleans: nothing a user wrote (merchants, notes) can reach Gemini here.
  if (body.mode === 'flavour') {
    const kind = FLAVOUR_KINDS.find((k) => k === body.kind);
    const language = FLAVOUR_LANGUAGES.find((l) => l === body.language);
    const count = typeof body.count === 'number' && Number.isInteger(body.count) && body.count >= 1 && body.count <= MAX_FLAVOUR_LINES ? body.count : 1;
    if (!kind || !language) return json({ error: 'kind and language are required' }, 400);
    const facts: Record<string, number | boolean> = {};
    if (body.facts !== undefined) {
      if (!isObject(body.facts) || Object.keys(body.facts).length > 12) return json({ error: 'facts must be a small object' }, 400);
      for (const [key, value] of Object.entries(body.facts)) {
        const ok = typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 1e6);
        if (!/^[A-Za-z]{1,24}$/.test(key) || !ok) return json({ error: 'facts hold only numbers and yes/no values' }, 400);
        facts[key] = value as number | boolean;
      }
    }
    try {
      const answer = await askGemini(admin, user.id, FLAVOUR_INSTRUCTIONS, flavourParts(kind, language, facts, count), FLAVOUR_SCHEMA, FLAVOUR_TEMPERATURE);
      const lines = (isObject(answer) && Array.isArray(answer.lines) ? answer.lines : [])
        .filter((l): l is string => typeof l === 'string')
        .map((l) => cleanName(l).slice(0, 160))
        .filter((l) => l !== '')
        .slice(0, count);
      if (lines.length === 0) return json({ error: 'The assistant returned an unexpected answer.' }, 502);
      return json({ lines });
    } catch (e) {
      if (e instanceof Error && e.message === 'not-configured') return json({ error: 'The assistant is not configured' }, 503);
      return json({ error: 'The assistant is unavailable right now. Please try again later.' }, 502);
    }
  }

  const ctx = parseContext(body.context);
  if (!ctx) {
    return json({ error: `context must have today, currency, 1-${MAX_CATEGORIES} categories and up to ${MAX_ACCOUNTS} accounts with short names` }, 400);
  }

  try {
    if (body.mode === 'voice') {
      const audio = body.audio;
      if (
        !isObject(audio) ||
        typeof audio.data !== 'string' ||
        audio.data.length === 0 ||
        audio.data.length > MAX_AUDIO_BASE64 ||
        !BASE64.test(audio.data) ||
        typeof audio.mimeType !== 'string' ||
        audio.mimeType.length > MAX_MIME ||
        typeof audio.durationMs !== 'number' ||
        !(audio.durationMs > 0 && audio.durationMs <= MAX_AUDIO_MS)
      ) {
        return json({ error: 'audio must be a base64 clip of up to 60 seconds in a supported format' }, 400);
      }
      const mimeType = geminiAudioType(audio.mimeType);
      if (!mimeType) return json({ error: 'audio must be webm, ogg, mp4/m4a, aac, wav or mp3' }, 400);
      const answer = await askGemini(admin, user.id, VOICE_INSTRUCTIONS, voiceParts(ctx, { mimeType, data: audio.data }), VOICE_SCHEMA);
      const heard = isObject(answer) ? cleanName(answer.heard).slice(0, 200) : '';
      return json({ heard, drafts: sanitizeDrafts(answer, ctx) });
    }

    if (body.mode === 'query') {
      const question = typeof body.question === 'string' ? body.question.trim() : '';
      if (question === '' || question.length > MAX_QUESTION) return json({ error: `question must be 1-${MAX_QUESTION} characters` }, 400);
      // Optional hint from the app ("hi", "hinglish", "en"); anything malformed is ignored.
      const language = typeof body.language === 'string' && LANGUAGE.test(body.language) ? body.language : null;
      const answer = await askGemini(admin, user.id, QUERY_INSTRUCTIONS, queryParts(ctx, question, language), QUERY_SCHEMA);
      const filter = sanitizeFilter(answer, ctx);
      if (!filter) return json({ error: 'The assistant returned an unexpected answer.' }, 502);
      return json({ filter });
    }

    return json({ error: 'mode must be "voice", "query" or "flavour"' }, 400);
  } catch (e) {
    if (e instanceof Error && e.message === 'not-configured') return json({ error: 'The assistant is not configured' }, 503);
    return json({ error: 'The assistant is unavailable right now. Please try again later.' }, 502);
  }
});
