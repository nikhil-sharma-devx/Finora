/**
 * Calls the `assistant` Edge Function (supabase/functions/assistant) the same
 * way the statement importer calls `map-statement`: supabase.functions.invoke,
 * which attaches the signed-in user's token. Errors become a small set of
 * user-facing reasons so screens can react (offer sign-in, fall back offline).
 */
import { supabase } from '@/lib/supabase';

import type { AssistantContext } from './assistant-context';

export type AssistantFailure = 'signed-out' | 'offline' | 'unavailable' | 'rejected';

export class AssistantError extends Error {
  constructor(
    readonly reason: AssistantFailure,
    message: string,
  ) {
    super(message);
    this.name = 'AssistantError';
  }
}

export type AssistantRequest =
  /** Playful text. `facts` holds only numbers and booleans: the server rejects anything else. */
  | { mode: 'flavour'; kind: string; language: string; count: number; facts: Record<string, number | boolean> }
  | { mode: 'voice'; context: AssistantContext; audio: { data: string; mimeType: string; durationMs: number } }
  | {
      mode: 'query';
      context: AssistantContext;
      question: string;
      /** The app's guess at the question's language ("en", "hi", "hinglish"); the model may override it. */
      language?: string;
    };

export async function invokeAssistant(body: AssistantRequest): Promise<unknown> {
  const { data, error } = await supabase.functions.invoke('assistant', { body });
  if (!error) return data;

  const name = (error as { name?: string }).name;
  const status = (error as { context?: { status?: number } }).context?.status;
  if (name === 'FunctionsFetchError') throw new AssistantError('offline', 'You seem to be offline. Check your connection and try again.');
  if (status === 401) throw new AssistantError('signed-out', 'Sign in again to use the assistant.');
  if (status === 400 || status === 413) throw new AssistantError('rejected', 'That was too long or not understood. Try something shorter.');
  throw new AssistantError('unavailable', 'The assistant is unavailable right now. Please try again later.');
}
