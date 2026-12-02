/**
 * "Was it worth it?": spends of at least a threshold are looked back on 2 days later. Only the last 30 days
 * are offered, so the first time the tool is used it does not ask about months-old spending.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import { addDays, todayIso, type IsoDate } from '@/domain/dates';

export type WorthAnswer = 'yes' | 'meh' | 'no';

export const WORTH_THRESHOLD_KEY = 'tool_worth_threshold';
/** ₹500, in paise. */
export const DEFAULT_WORTH_THRESHOLD_MINOR = 50_000;
export const REVIEW_DELAY_DAYS = 2;
export const REVIEW_WINDOW_DAYS = 30;

export interface ReviewItem {
  transactionId: string;
  amountMinor: number;
  note: string;
  categoryId: string | null;
  occurredOn: IsoDate;
}

export async function getWorthThreshold(db: SQLiteDatabase): Promise<number> {
  const parsed = Number(await getSetting(db, WORTH_THRESHOLD_KEY));
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_WORTH_THRESHOLD_MINOR;
}

export async function setWorthThreshold(db: SQLiteDatabase, minor: number): Promise<void> {
  if (!Number.isSafeInteger(minor) || minor <= 0) throw new Error('Enter an amount greater than zero.');
  await setSetting(db, WORTH_THRESHOLD_KEY, String(minor));
}

/** The dates a spend must fall in to be due today: at least 2 days ago, at most 30. */
export function dueWindow(today: IsoDate): { earliest: IsoDate; latest: IsoDate } {
  return { earliest: addDays(today, -REVIEW_WINDOW_DAYS), latest: addDays(today, -REVIEW_DELAY_DAYS) };
}

interface ReviewRow {
  id: string;
  amount_minor: number;
  note: string;
  category_id: string | null;
  occurred_on: string;
}

const toItem = (r: ReviewRow): ReviewItem => ({
  transactionId: r.id,
  amountMinor: r.amount_minor,
  note: r.note,
  categoryId: r.category_id,
  occurredOn: r.occurred_on,
});

export async function listDueReviews(db: SQLiteDatabase, today: IsoDate = todayIso()): Promise<ReviewItem[]> {
  const { earliest, latest } = dueWindow(today);
  const threshold = await getWorthThreshold(db);
  const rows = await db.getAllAsync<ReviewRow>(
    `SELECT t.id, t.amount_minor, t.note, t.category_id, t.occurred_on FROM transactions t
     WHERE t.deleted_at IS NULL AND t.kind = 'expense' AND t.amount_minor >= ?
       AND t.occurred_on BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM worth_it_reviews r WHERE r.transaction_id = t.id AND r.deleted_at IS NULL)
     ORDER BY t.occurred_on DESC, t.amount_minor DESC`,
    [threshold, earliest, latest],
  );
  return rows.map(toItem);
}

/** How many spends are waiting for an answer, for a badge on Home. */
export async function countDueReviews(db: SQLiteDatabase, today: IsoDate = todayIso()): Promise<number> {
  return (await listDueReviews(db, today)).length;
}

/** Saves an answer; answering again changes it. */
export async function answerReview(db: SQLiteDatabase, transactionId: string, answer: WorthAnswer): Promise<void> {
  const stamp = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO worth_it_reviews (id, transaction_id, answer, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, 1)
     ON CONFLICT (transaction_id) DO UPDATE SET answer = excluded.answer, deleted_at = NULL, updated_at = excluded.updated_at, dirty = 1`,
    [`worth-${transactionId}`, transactionId, answer, stamp, stamp],
  );
  emitLocalChange();
}

/** Spends you answered "no" to, newest first. */
export async function listRegrets(db: SQLiteDatabase): Promise<ReviewItem[]> {
  const rows = await db.getAllAsync<ReviewRow>(
    `SELECT t.id, t.amount_minor, t.note, t.category_id, t.occurred_on FROM worth_it_reviews r
     JOIN transactions t ON t.id = r.transaction_id
     WHERE r.deleted_at IS NULL AND r.answer = 'no' AND t.deleted_at IS NULL
     ORDER BY t.occurred_on DESC`,
  );
  return rows.map(toItem);
}

export const regretTotal = (items: readonly ReviewItem[]): number => items.reduce((sum, i) => sum + i.amountMinor, 0);

/** Counts of each answer, for the summary line. */
export async function answerCounts(db: SQLiteDatabase): Promise<Record<WorthAnswer, number>> {
  const rows = await db.getAllAsync<{ answer: WorthAnswer; n: number }>(
    `SELECT r.answer, COUNT(*) AS n FROM worth_it_reviews r JOIN transactions t ON t.id = r.transaction_id
     WHERE r.deleted_at IS NULL AND t.deleted_at IS NULL GROUP BY r.answer`,
  );
  const counts: Record<WorthAnswer, number> = { yes: 0, meh: 0, no: 0 };
  for (const row of rows) counts[row.answer] = row.n;
  return counts;
}
