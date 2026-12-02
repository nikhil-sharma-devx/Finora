/**
 * The user's own Gemini API key (optional). The key goes straight to the
 * `ai-key` Edge Function, which checks it with Google and stores it encrypted
 * in Supabase Vault. The app never keeps the key: it can only read the last
 * four characters and the key's status from the ai_keys table.
 */
import { useCallback, useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

export type AiKeyStatus = 'active' | 'invalid' | 'quota';

export interface AiKeyInfo {
  last4: string;
  status: AiKeyStatus;
  updatedAt: string;
}

export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';

export async function fetchAiKey(): Promise<AiKeyInfo | null> {
  const { data, error } = await supabase.from('ai_keys').select('last4, status, updated_at').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return { last4: data.last4 as string, status: data.status as AiKeyStatus, updatedAt: data.updated_at as string };
}

/** The server's message for a failed call, e.g. "Google rejected this key…". */
async function errorMessage(error: unknown, fallback: string): Promise<string> {
  const context = (error as { context?: { json?: () => Promise<{ error?: unknown }> } }).context;
  const body = await context?.json?.().catch(() => null);
  return typeof body?.error === 'string' ? body.error : fallback;
}

/** Checks the key with Google and saves it. Throws with a message to show the user. */
export async function saveAiKey(key: string): Promise<AiKeyInfo> {
  const { data, error } = await supabase.functions.invoke('ai-key', { method: 'POST', body: { key: key.trim() } });
  if (error) throw new Error(await errorMessage(error, 'Could not save the key. Check your connection and try again.'));
  return { last4: data.last4, status: data.status, updatedAt: new Date().toISOString() };
}

export async function removeAiKey(): Promise<void> {
  const { error } = await supabase.functions.invoke('ai-key', { method: 'DELETE' });
  if (error) throw new Error(await errorMessage(error, 'Could not remove the key. Check your connection and try again.'));
}

/** One line for Settings. */
export function describeAiKey(info: AiKeyInfo | null): string {
  if (!info) return "Not added · Finora's key is used";
  const masked = `••••${info.last4}`;
  if (info.status === 'active') return `${masked} · In use`;
  if (info.status === 'quota') return `${masked} · Out of quota, Finora's key is used for now`;
  return `${masked} · Not working, Finora's key is used`;
}

/** The signed-in user's key info, refreshed on demand. Null while signed out. */
export function useAiKey(userId: string | null) {
  const [state, setState] = useState<{ userId: string | null; info: AiKeyInfo | null; loaded: boolean }>({
    userId: null,
    info: null,
    loaded: false,
  });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchAiKey()
      .then((info) => active && setState({ userId, info, loaded: true }))
      // Offline: keep what we had, but stop showing "Checking…".
      .catch(() => active && setState((s) => ({ ...s, userId, loaded: true })));
    return () => {
      active = false;
    };
  }, [userId, version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const setInfo = useCallback((info: AiKeyInfo | null) => setState({ userId, info, loaded: true }), [userId]);

  // Another account's (or a signed-out) result never shows.
  const current = state.userId === userId;
  return { info: current ? state.info : null, loaded: !userId || (current && state.loaded), refresh, setInfo };
}
