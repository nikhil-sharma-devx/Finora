#!/usr/bin/env node
/**
 * Dev check for the `assistant` Edge Function and its Gemini prompt, using
 * speech synthesised on this machine (Windows System.Speech). Only synthetic
 * phrases and the built-in category names are sent; no user data.
 *
 *   node scripts/test-assistant.mjs direct      # straight to Gemini, no deploy needed
 *   node scripts/test-assistant.mjs function    # the deployed function, as a signed-in user
 *
 * Options:
 *   --file <path>    also send this recording (.wav .webm .ogg .m4a .mp4 .aac .mp3)
 *   --no-voice       skip the audio tests     --no-query   skip the question tests
 *
 * direct:   reads GEMINI_API_KEY (and GEMINI_MODEL) from supabase/functions/.env.local
 *           at runtime. The key is never printed or written anywhere.
 * function: needs FINORA_USER_JWT (a signed-in user's access token). The URL and
 *           publishable key come from FINORA_SUPABASE_URL / FINORA_SUPABASE_KEY or,
 *           failing that, EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.
 *
 * Uses the same prompts, schemas and request body as the function
 * (supabase/functions/assistant/prompts.ts; Node 22.18+ strips its types).
 * If DNS is slow on this machine: $env:NODE_OPTIONS='--dns-result-order=ipv4first'
 * Add --disable-warning=MODULE_TYPELESS_PACKAGE_JSON to NODE_OPTIONS to hide
 * Node's note about loading prompts.ts as an ES module.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_MODEL,
  geminiAudioType,
  geminiBody,
  QUERY_INSTRUCTIONS,
  QUERY_SCHEMA,
  queryParts,
  VOICE_INSTRUCTIONS,
  VOICE_SCHEMA,
  voiceParts,
} from '../supabase/functions/assistant/prompts.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const mode = args[0];
if (mode !== 'direct' && mode !== 'function') {
  console.error('Usage: node scripts/test-assistant.mjs <direct|function> [--file path] [--no-voice] [--no-query]');
  process.exit(2);
}
const fileArg = args.includes('--file') ? args[args.indexOf('--file') + 1] : null;

// ------------------------------------------------------------ synthetic inputs

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The app's built-in categories (src/domain/categories.ts) and two made-up accounts. */
const context = {
  today: localToday(),
  currency: 'INR',
  categories: [
    ['cat_food', 'Food & Dining', 'expense'],
    ['cat_groceries', 'Groceries', 'expense'],
    ['cat_transport', 'Transport', 'expense'],
    ['cat_fuel', 'Fuel', 'expense'],
    ['cat_shopping', 'Shopping', 'expense'],
    ['cat_bills', 'Bills & Utilities', 'expense'],
    ['cat_rent', 'Rent', 'expense'],
    ['cat_health', 'Health', 'expense'],
    ['cat_entertainment', 'Entertainment', 'expense'],
    ['cat_travel', 'Travel', 'expense'],
    ['cat_education', 'Education', 'expense'],
    ['cat_emi', 'EMI & Loans', 'expense'],
    ['cat_investments', 'Investments', 'expense'],
    ['cat_other_expense', 'Other', 'expense'],
    ['cat_salary', 'Salary', 'income'],
    ['cat_refund', 'Refunds & Cashback', 'income'],
    ['cat_other_income', 'Other', 'income'],
  ].map(([id, name, kind]) => ({ id, name, kind })),
  accounts: [
    { id: 'acc_cash', name: 'Cash (cash)' },
    { id: 'acc_hdfc_card', name: 'HDFC (credit card)' },
  ],
};

const PHRASES = [
  { label: 'English', text: "Spent four hundred fifty rupees on lunch at Haldiram's yesterday." },
  { label: 'Hinglish', text: 'Kal chai pe bees rupaye aur auto ke liye pachaas rupaye diye, cash se.' },
];

const QUESTIONS = [
  { language: 'en', text: 'How much did I spend on food in Diwali week?' },
  { language: 'hinglish', text: 'pichle mahine khane pe kitna kharcha hua?' },
  { language: 'hi', text: 'इस साल किराये पर कितना खर्च हुआ?' },
];

const MIME_BY_EXT = { '.wav': 'audio/wav', '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.m4a': 'audio/m4a', '.mp4': 'audio/mp4', '.aac': 'audio/aac', '.mp3': 'audio/mpeg' };

/** WAV files from System.Speech; returns [{ label, text, path }]. */
function synthesise(dir) {
  const out = PHRASES.map((p, i) => ({ ...p, path: join(dir, `phrase-${i}.wav`) }));
  // Text goes through an environment variable, not the command line, so quotes need no escaping.
  const script = `
    Add-Type -AssemblyName System.Speech
    $items = $env:FINORA_TTS | ConvertFrom-Json
    foreach ($item in $items) {
      $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
      $s.Rate = -1
      $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
      $s.SetOutputToWaveFile($item.path, $format)
      $s.Speak($item.text)
      $s.Dispose()
    }`;
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, FINORA_TTS: JSON.stringify(out.map(({ path, text }) => ({ path, text }))) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return out;
}

/** Duration of a PCM WAV from its header; other formats get a nominal value. */
function durationMs(path, bytes) {
  if (extname(path).toLowerCase() !== '.wav') return 10_000;
  const byteRate = bytes.readUInt32LE(28);
  return Math.max(1, Math.round(((bytes.length - 44) / byteRate) * 1000));
}

// ------------------------------------------------------------ transports

function readGeminiEnv() {
  const file = join(root, 'supabase', 'functions', '.env.local');
  const env = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is empty in supabase/functions/.env.local');
  return { key: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || DEFAULT_MODEL };
}

function readDotEnv() {
  try {
    const env = {};
    for (const line of readFileSync(join(root, '.env'), 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
    return env;
  } catch {
    return {};
  }
}

async function callGemini(gemini, instructions, parts, schema) {
  const started = Date.now();
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(gemini.model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': gemini.key },
    body: JSON.stringify(geminiBody(instructions, parts, schema)),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => null);
  const ms = Date.now() - started;
  if (!response.ok) return { ok: false, ms, status: response.status, error: body?.error?.message ?? body };
  const outParts = body?.candidates?.[0]?.content?.parts ?? [];
  const text = outParts.find((p) => typeof p.text === 'string' && !p.thought)?.text;
  try {
    return { ok: true, ms, result: JSON.parse(text ?? ''), usage: body?.usageMetadata };
  } catch {
    return { ok: false, ms, status: 200, error: `unparseable output (finishReason ${body?.candidates?.[0]?.finishReason})`, raw: text };
  }
}

async function callFunction(fn, payload) {
  const started = Date.now();
  const response = await fetch(`${fn.url.replace(/\/$/, '')}/functions/v1/assistant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fn.jwt}`, ...(fn.key ? { apikey: fn.key } : {}) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.json().catch(() => null);
  return { ok: response.ok, ms: Date.now() - started, status: response.status, result: body };
}

// ------------------------------------------------------------ run

function show(label, outcome) {
  console.log(`\n=== ${label}  (${outcome.ms} ms${outcome.ok ? '' : `, HTTP ${outcome.status}`})`);
  console.log(JSON.stringify(outcome.ok ? outcome.result : { error: outcome.error ?? outcome.result, raw: outcome.raw }, null, 2));
}

const gemini = mode === 'direct' ? readGeminiEnv() : null;
let fn = null;
if (mode === 'function') {
  const dotenv = readDotEnv();
  fn = {
    url: process.env.FINORA_SUPABASE_URL || dotenv.EXPO_PUBLIC_SUPABASE_URL,
    key: process.env.FINORA_SUPABASE_KEY || dotenv.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    jwt: process.env.FINORA_USER_JWT,
  };
  if (!fn.url || !fn.jwt) {
    console.error('function mode needs FINORA_USER_JWT and a Supabase URL (FINORA_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_URL in .env).');
    process.exit(2);
  }
}

console.log(`Mode: ${mode}${gemini ? `, model ${gemini.model}` : ''}; today ${context.today}`);
let failures = 0;
const dir = mkdtempSync(join(tmpdir(), 'finora-voice-'));
try {
  if (!args.includes('--no-voice')) {
    const clips = process.platform === 'win32' ? synthesise(dir) : [];
    if (clips.length === 0) console.log('(speech synthesis needs Windows; use --file)');
    if (fileArg) clips.push({ label: `file ${fileArg}`, text: '(recording)', path: resolve(fileArg) });
    for (const clip of clips) {
      const bytes = readFileSync(clip.path);
      const declared = MIME_BY_EXT[extname(clip.path).toLowerCase()];
      if (!declared) throw new Error(`Unknown audio type for ${clip.path}`);
      const audio = { data: bytes.toString('base64'), mimeType: declared, durationMs: durationMs(clip.path, bytes) };
      const label = `voice ${clip.label}: "${clip.text}" [${declared}, ${statSync(clip.path).size} bytes, ${audio.durationMs} ms]`;
      const outcome = gemini
        ? await callGemini(gemini, VOICE_INSTRUCTIONS, voiceParts(context, { mimeType: geminiAudioType(declared), data: audio.data }), VOICE_SCHEMA)
        : await callFunction(fn, { mode: 'voice', context, audio });
      if (!outcome.ok) failures++;
      show(label, outcome);
    }
  }
  if (!args.includes('--no-query')) {
    for (const q of QUESTIONS) {
      const outcome = gemini
        ? await callGemini(gemini, QUERY_INSTRUCTIONS, queryParts(context, q.text, q.language), QUERY_SCHEMA)
        : await callFunction(fn, { mode: 'query', context, question: q.text, language: q.language });
      if (!outcome.ok) failures++;
      show(`query [${q.language}]: ${q.text}`, outcome);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exit(failures ? 1 : 0);
