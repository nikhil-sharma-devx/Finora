/**
 * Who delivers the daily digest on this phone.
 *
 * - 'local': the phone schedules a local notification (guests, signed-out
 *   users, and whenever server push is not available on this install).
 * - 'server': Finora's server sends it as a push, worked out from synced
 *   data at send time (see src/features/push). The local notification is then
 *   cancelled and not scheduled, so nothing arrives twice.
 *
 * Stored in the local settings table, so the background task (which runs
 * without React) also knows to stay quiet.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';

/** '1' while this install's push_devices row is (believed to be) on the server. */
export const SERVER_DIGEST_KEY = 'push_digest_server';

export async function isServerDigestActive(db: SQLiteDatabase): Promise<boolean> {
  return (await getSetting(db, SERVER_DIGEST_KEY)) === '1';
}

export async function setServerDigestActive(db: SQLiteDatabase, active: boolean): Promise<void> {
  await setSetting(db, SERVER_DIGEST_KEY, active ? '1' : '0');
}
