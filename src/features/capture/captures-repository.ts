/**
 * Payments read from notifications, waiting for the user to confirm them.
 * Local only (never synced): a capture becomes a real transaction only when
 * the user saves it from the transaction form.
 */
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { learnCategory } from '@/db/planning-repository';
import { OTHER_EXPENSE_ID, OTHER_INCOME_ID } from '@/domain/categories';

import { parseNotification, paymentFingerprint, type ParsedPayment } from './parse-notification';

export type CaptureStatus = 'pending' | 'added' | 'ignored';

export interface Capture {
  id: string;
  /** Android package of the app that posted it. */
  source: string;
  text: string;
  kind: 'expense' | 'income';
  amountMinor: number;
  payee: string | null;
  upiId: string | null;
  accountHint: string | null;
  /** ISO timestamp (UTC) of the notification. */
  postedAt: string;
  status: CaptureStatus;
  transactionId: string | null;
}

export interface NewCapture {
  source: string;
  text: string;
  parsed: ParsedPayment;
  postedAt: Date;
}

/** One payment reported by both the bank SMS and the UPI app arrives within minutes. */
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const KEEP_DAYS = 30;

const COLUMNS = `id, source, text, kind, amount_minor AS amountMinor, payee, upi_id AS upiId, account_hint AS accountHint,
  posted_at AS postedAt, status, transaction_id AS transactionId`;

/**
 * Whether an earlier capture is this same payment. Same amount and direction within the window, and either
 * the same text (a re-posted notification) or a different app (bank SMS + UPI app). The same app reporting
 * the same amount twice with a different text is two payments (two ₹20 chais), and two different reference
 * numbers always mean two payments.
 */
function isSamePayment(existing: { source: string; text: string }, next: NewCapture): boolean {
  if (existing.text === next.text) return true;
  const a = parseNotification(existing.text)?.reference ?? null;
  const b = next.parsed.reference;
  if (a && b) return a === b;
  return existing.source !== next.source;
}

/**
 * Saves a capture unless it is already here. The id is derived from the notification itself, so draining
 * the same item twice is ignored by the primary key; the time-window check catches the second report of
 * the same payment. Returns the new id, or null when it was a duplicate.
 */
export async function insertCapture(db: SQLiteDatabase, input: NewCapture): Promise<string | null> {
  const fingerprint = paymentFingerprint(input.parsed);
  const posted = input.postedAt.getTime();
  const nearby = await db.getAllAsync<{ source: string; text: string }>(
    `SELECT source, text FROM captures WHERE fingerprint = ? AND posted_at BETWEEN ? AND ?`,
    [fingerprint, new Date(posted - DUPLICATE_WINDOW_MS).toISOString(), new Date(posted + DUPLICATE_WINDOW_MS).toISOString()],
  );
  if (nearby.some((row) => isSamePayment(row, input))) return null;

  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${input.source}\n${posted}\n${input.text}`);
  const id = `cap-${hash.slice(0, 32)}`;
  const p = input.parsed;
  const result = await db.runAsync(
    `INSERT OR IGNORE INTO captures (id, source, text, kind, amount_minor, payee, upi_id, account_hint, posted_at, status, fingerprint)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [id, input.source, input.text, p.kind, p.amountMinor, p.payee, p.upiId, p.accountHint, input.postedAt.toISOString(), fingerprint],
  );
  if (result.changes === 0) return null;
  emitLocalChange();
  return id;
}

/** Captures waiting for the user, newest first. */
export async function listPendingCaptures(db: SQLiteDatabase): Promise<Capture[]> {
  return db.getAllAsync<Capture>(`SELECT ${COLUMNS} FROM captures WHERE status = 'pending' ORDER BY posted_at DESC`);
}

export async function countPendingCaptures(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM captures WHERE status = 'pending'`);
  return row?.n ?? 0;
}

export async function getCapture(db: SQLiteDatabase, id: string): Promise<Capture | null> {
  return db.getFirstAsync<Capture>(`SELECT ${COLUMNS} FROM captures WHERE id = ?`, [id]);
}

export async function markCaptureAdded(db: SQLiteDatabase, id: string, transactionId: string): Promise<void> {
  await db.runAsync(`UPDATE captures SET status = 'added', transaction_id = ? WHERE id = ?`, [transactionId, id]);
  emitLocalChange();
}

export async function markCaptureIgnored(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE captures SET status = 'ignored' WHERE id = ? AND status = 'pending'`, [id]);
  emitLocalChange();
}

/** Undo for Ignore. */
export async function restoreCapture(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE captures SET status = 'pending' WHERE id = ? AND status = 'ignored'`, [id]);
  emitLocalChange();
}

/** Drops added and ignored captures older than 30 days; pending ones stay until the user decides. */
export async function clearOldCaptures(db: SQLiteDatabase, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const result = await db.runAsync(`DELETE FROM captures WHERE status != 'pending' AND posted_at < ?`, [cutoff]);
  if (result.changes > 0) emitLocalChange();
  return result.changes;
}

/**
 * The text a capture is remembered by: its UPI ID when it has one (people and small shops), else the payee.
 * Used as the transaction note, so a category learned from either the inbox or the form is found again.
 */
export function captureMerchantText(c: Pick<Capture, 'payee' | 'upiId' | 'text'>): string {
  if (c.payee && c.upiId) return `${c.payee} (${c.upiId})`;
  return c.payee ?? c.upiId ?? '';
}

/**
 * The user saved the capture as a transaction: mark it added and remember the category for this payee, so the
 * next payment to the same UPI ID or merchant gets it straight away.
 */
export async function confirmCapture(
  db: SQLiteDatabase,
  captureId: string,
  transactionId: string,
  categoryId: string | null,
  kind: 'expense' | 'income' | 'transfer',
): Promise<void> {
  const capture = await getCapture(db, captureId);
  if (!capture) return;
  await markCaptureAdded(db, captureId, transactionId);
  if (kind === 'transfer' || !categoryId || categoryId === OTHER_EXPENSE_ID || categoryId === OTHER_INCOME_ID) return;
  const text = captureMerchantText(capture);
  if (text) await learnCategory(db, text, kind, categoryId);
}
