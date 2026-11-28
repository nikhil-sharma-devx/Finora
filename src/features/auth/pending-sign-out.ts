/**
 * Finishes a sign-out that happened offline.
 *
 * Signing out has two halves: the phone forgets the account (always possible)
 * and the server side (needs internet): changes that never reached the cloud
 * are uploaded from the sign-out outbox, the server stops sending the
 * account's daily summary to this phone, and the session is ended. When the
 * server cannot be reached, the second half is saved here, one record per
 * account, and done the next time the app is online.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SupabaseClient } from '@supabase/supabase-js';

import { emitLocalChange } from '@/db/changes';
import { createIsolatedClient, supabase } from '@/lib/supabase';

import { deliverOutbox, hasOutbox, pruneOutboxes, type OutboxStore } from './sign-out-outbox';

/** Kept in AsyncStorage (where the session itself was stored), not the database, which sign-out wipes. */
const KEY = 'finora.pending_sign_out';

interface PendingSignOut {
  userId: string;
  refreshToken: string;
  deviceId: string;
}

export interface StoredSession {
  userId: string;
  refreshToken: string;
}

function storageKey(): string {
  return (supabase.auth as unknown as { storageKey: string }).storageKey;
}

/**
 * The session as saved on the phone. Unlike getSession(), this still works
 * offline after the access token has expired (getSession then returns null
 * because it cannot refresh), which is exactly when it is needed.
 */
export async function readStoredSession(): Promise<StoredSession | null> {
  try {
    const raw = await AsyncStorage.getItem(storageKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { refresh_token?: string; user?: { id?: string } };
    if (!parsed.refresh_token || !parsed.user?.id) return null;
    return { userId: parsed.user.id, refreshToken: parsed.refresh_token };
  } catch {
    return null;
  }
}

/**
 * Signs out on this phone without telling the server, so the session stays
 * valid for uploading the outbox later. Returns the session that was stored.
 */
export async function forgetSessionOnThisPhone(): Promise<StoredSession | null> {
  // No token refresh may rotate the refresh token between reading and forgetting it.
  supabase.auth.stopAutoRefresh();
  const stored = await readStoredSession();
  await AsyncStorage.multiRemove([storageKey(), `${storageKey()}-code-verifier`]);
  // With nothing stored there is no request to the server; this only clears the client and fires SIGNED_OUT.
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
  supabase.auth.startAutoRefresh();
  return stored;
}

async function readRecords(): Promise<Record<string, PendingSignOut>> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as PendingSignOut | Record<string, PendingSignOut>;
    // Records from 1.3.0 held a single sign-out.
    if (typeof (parsed as PendingSignOut).userId === 'string') {
      const single = parsed as PendingSignOut;
      return { [single.userId]: single };
    }
    return parsed as Record<string, PendingSignOut>;
  } catch {
    return {};
  }
}

async function writeRecords(records: Record<string, PendingSignOut>): Promise<void> {
  if (Object.keys(records).length === 0) await AsyncStorage.removeItem(KEY);
  else await AsyncStorage.setItem(KEY, JSON.stringify(records));
}

export async function savePendingSignOut(session: StoredSession, deviceId: string): Promise<void> {
  const records = await readRecords();
  records[session.userId] = { ...session, deviceId };
  await writeRecords(records);
}

let running: Promise<void> | null = null;

/** Safe to call often (launch, foreground, sign-in). Never throws; keeps what it could not finish. */
export function finishPendingSignOut(store?: OutboxStore): Promise<void> {
  running ??= finish(store)
    .catch(() => {})
    .finally(() => {
      running = null;
    });
  return running;
}

async function finish(store?: OutboxStore): Promise<void> {
  const records = await readRecords();
  let delivered = false;
  for (const record of Object.values(records)) {
    const persist = () => writeRecords(records);
    const outcome = await finishOne(record, persist, store).catch(() => 'retry' as const);
    if (outcome === 'retry') continue;
    if (outcome === 'done-delivered') delivered = true;
    delete records[record.userId];
    await writeRecords(records);
  }

  // The old session was rejected (password changed, signed out everywhere) but that
  // account is signed in here again: deliver its outbox with the current session.
  const { data } = await supabase.auth.getSession();
  const current = data.session?.user.id;
  if (current && !records[current] && hasOutbox(current, store)) {
    if (await deliverOutbox(supabase, current, store).catch(() => false)) delivered = true;
  }

  // Pull what was just uploaded into the account now signed in on this phone, if it is the same one.
  if (delivered && current) emitLocalChange();
  await pruneOutboxes(store).catch(() => {});
}

type Outcome = 'retry' | 'done' | 'done-delivered';

/** Throws (meaning: retry later) if the outbox upload fails. */
async function finishOne(record: PendingSignOut, persist: () => Promise<void>, store?: OutboxStore): Promise<Outcome> {
  // A separate client, so the old account never becomes the app's signed-in user again.
  const client = createIsolatedClient();
  const { data, error } = await client.auth.refreshSession({ refresh_token: record.refreshToken });
  if (error || !data.session) {
    // Offline: try again later. Rejected token: the session is already over. Its outbox
    // (if any) stays and is delivered when that account signs in on this phone again.
    return isNetworkError(error) ? 'retry' : 'done';
  }
  // Refreshing rotated the token; a retry must use the new one (reusing an old one can end the session).
  record.refreshToken = data.session.refresh_token;
  await persist();

  const delivered = await deliverOutbox(client as unknown as SupabaseClient, record.userId, store);

  // If the same account has signed in on this phone again, its new registration must stay.
  const { data: current } = await supabase.auth.getSession();
  if (current.session?.user.id !== record.userId) {
    const { error: deleteError } = await client.from('push_devices').delete().eq('user_id', record.userId).eq('device_id', record.deviceId);
    if (deleteError && isNetworkError(deleteError)) return 'retry';
  }
  // Ends only the session this phone had; the account stays signed in on other devices.
  const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
  if (signOutError && isNetworkError(signOutError)) return 'retry';
  return delivered ? 'done-delivered' : 'done';
}

function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: string; status?: number; message?: string };
  if (e.name === 'AuthRetryableFetchError') return true;
  if (typeof e.status === 'number' && e.status >= 500) return true;
  return /network|fetch|timed? ?out|connection/i.test(e.message ?? '');
}
