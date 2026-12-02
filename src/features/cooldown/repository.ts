import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';

import { unlockTime, type CooldownItem, type CooldownStatus } from './cooldown';
import { cancelScheduled, scheduleOnce } from './notify';

interface Row {
  id: string;
  name: string;
  amount_minor: number;
  note: string;
  wanted_at: string;
  status: CooldownStatus;
  resolved_at: string | null;
  notification_id: string | null;
}

const toItem = (r: Row): CooldownItem => ({
  id: r.id,
  name: r.name,
  amountMinor: r.amount_minor,
  note: r.note,
  wantedAt: r.wanted_at,
  status: r.status,
  resolvedAt: r.resolved_at,
  notificationId: r.notification_id,
});

const COLUMNS = 'id, name, amount_minor, note, wanted_at, status, resolved_at, notification_id';

export async function addCooldownItem(
  db: SQLiteDatabase,
  input: { name: string; amountMinor: number; note?: string },
  now: Date = new Date(),
): Promise<string> {
  const name = input.name.trim();
  if (name === '') throw new Error('Say what you want to buy.');
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Enter an amount greater than zero.');
  const id = `cool-${Crypto.randomUUID()}`;
  const wantedAt = now.toISOString();
  const stamp = new Date().toISOString();
  const notificationId = await scheduleOnce('Still want it?', `${name}: you waited 24 hours. Decide now: buy it or skip it.`, unlockTime(wantedAt));
  await db.runAsync(
    `INSERT INTO cooldown_items (id, name, amount_minor, note, wanted_at, status, notification_id, created_at, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, 'waiting', ?, ?, ?, 1)`,
    [id, name, input.amountMinor, (input.note ?? '').trim(), wantedAt, notificationId, stamp, stamp],
  );
  emitLocalChange();
  return id;
}

/** Waiting items (soonest to unlock first), then the resolved ones, newest first. */
export async function listCooldownItems(db: SQLiteDatabase): Promise<CooldownItem[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT ${COLUMNS} FROM cooldown_items WHERE deleted_at IS NULL
     ORDER BY status != 'waiting', CASE WHEN status = 'waiting' THEN wanted_at END, resolved_at DESC`,
  );
  return rows.map(toItem);
}

async function notificationOf(db: SQLiteDatabase, id: string): Promise<string | null> {
  return (await db.getFirstAsync<{ notification_id: string | null }>(`SELECT notification_id FROM cooldown_items WHERE id = ?`, [id]))?.notification_id ?? null;
}

export async function resolveCooldownItem(db: SQLiteDatabase, id: string, status: 'bought' | 'skipped'): Promise<void> {
  const stamp = new Date().toISOString();
  await cancelScheduled(await notificationOf(db, id));
  await db.runAsync(
    `UPDATE cooldown_items SET status = ?, resolved_at = ?, notification_id = NULL, updated_at = ?, dirty = 1 WHERE id = ? AND status = 'waiting'`,
    [status, stamp, stamp, id],
  );
  emitLocalChange();
}

export async function deleteCooldownItem(db: SQLiteDatabase, id: string): Promise<void> {
  const stamp = new Date().toISOString();
  await cancelScheduled(await notificationOf(db, id));
  await db.runAsync(`UPDATE cooldown_items SET deleted_at = ?, notification_id = NULL, updated_at = ?, dirty = 1 WHERE id = ?`, [stamp, stamp, id]);
  emitLocalChange();
}

/** Total of the items you decided to skip after waiting. */
export async function savedByWaiting(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount_minor) AS total FROM cooldown_items WHERE deleted_at IS NULL AND status = 'skipped'`,
  );
  return row?.total ?? 0;
}
