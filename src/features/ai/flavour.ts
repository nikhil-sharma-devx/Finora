/**
 * Short, playful text for the roast, meme and payday-tip features.
 *
 * `facts` must never hold money amounts, merchant names or notes: only counts, days and yes/no flags (for
 * example `{ foodOrders: 4, daysLeft: 9 }`). The server rejects anything else. Gemini is optional and may be
 * unavailable (signed out, offline, no quota), so this never throws and always falls back to a ready-made line.
 */
import { invokeAssistant } from '@/features/ask/assistant-client';
import { supabase } from '@/lib/supabase';

import { localLine, type FlavourFacts, type FlavourKind, type FlavourLanguage } from './local-lines';

export type { FlavourFacts, FlavourKind, FlavourLanguage } from './local-lines';

export interface FlavourRequest {
  kind: FlavourKind;
  language: FlavourLanguage;
  facts?: FlavourFacts;
}

/** How long to wait for Gemini before using a ready-made line; jokes are not worth a spinner. */
const REMOTE_TIMEOUT_MS = 6000;

/** The lines in an assistant response, or null when it is not the expected shape. */
export function parseFlavourResponse(data: unknown): string[] | null {
  if (typeof data !== 'object' || data === null) return null;
  const lines = (data as { lines?: unknown }).lines;
  if (!Array.isArray(lines)) return null;
  const clean = lines.filter((l): l is string => typeof l === 'string' && l.trim() !== '').map((l) => l.trim());
  return clean.length > 0 ? clean : null;
}

/** Only numbers and booleans may leave the phone. */
export function sendableFacts(facts: FlavourFacts = {}): Record<string, number | boolean> {
  const out: Record<string, number | boolean> = {};
  for (const [key, value] of Object.entries(facts)) {
    if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean') out[key] = value;
  }
  return out;
}

async function remoteLines(request: FlavourRequest, count: number): Promise<string[] | null> {
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return null;
    const answer = await Promise.race([
      invokeAssistant({ mode: 'flavour', kind: request.kind, language: request.language, count, facts: sendableFacts(request.facts) }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), REMOTE_TIMEOUT_MS)),
    ]);
    return parseFlavourResponse(answer);
  } catch {
    return null;
  }
}

/** Up to `count` different lines: from Gemini when it answers, otherwise from the ready-made pool. */
export async function getFlavourLines(request: FlavourRequest, count: number): Promise<string[]> {
  const remote = await remoteLines(request, count);
  if (remote) return remote.slice(0, count);
  const lines = new Set<string>();
  for (let attempts = 0; lines.size < count && attempts < count * 6; attempts++) {
    lines.add(localLine(request.kind, request.language, request.facts ?? {}));
  }
  return [...lines];
}

export async function getFlavour(request: FlavourRequest): Promise<string> {
  return (await getFlavourLines(request, 1))[0];
}
