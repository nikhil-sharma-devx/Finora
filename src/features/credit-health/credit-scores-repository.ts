import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { isValidYmd } from '@/domain/dates';

import { isValidScore, SCORE_MAX, SCORE_MIN, type CreditScoreEntry } from './cibil';

interface Row {
  id: string;
  score: number;
  recorded_on: string;
  reason: string;
}

const toEntry = (r: Row): CreditScoreEntry => ({ id: r.id, score: r.score, recordedOn: r.recorded_on, reason: r.reason });

export const REASON_MAX = 120;

export interface CreditScoreInput {
  score: number;
  recordedOn: string;
  reason: string;
}

export function validateCreditScore(input: CreditScoreInput): string | null {
  if (!isValidScore(input.score)) return `Enter a score between ${SCORE_MIN} and ${SCORE_MAX}.`;
  const [y, m, d] = input.recordedOn.split('-').map(Number);
  if (!isValidYmd(y, m, d)) return 'Choose a valid date.';
  if (input.reason.length > REASON_MAX) return `Keep the reason under ${REASON_MAX} characters.`;
  return null;
}

/** Newest first. */
export async function listCreditScores(db: SQLiteDatabase): Promise<CreditScoreEntry[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT id, score, recorded_on, reason FROM credit_scores WHERE deleted_at IS NULL ORDER BY recorded_on DESC, created_at DESC`,
  );
  return rows.map(toEntry);
}

export async function saveCreditScore(db: SQLiteDatabase, input: CreditScoreInput, id?: string): Promise<string> {
  const problem = validateCreditScore(input);
  if (problem) throw new Error(problem);
  const now = new Date().toISOString();
  const reason = input.reason.trim();
  if (id) {
    await db.runAsync(`UPDATE credit_scores SET score = ?, recorded_on = ?, reason = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [
      input.score,
      input.recordedOn,
      reason,
      now,
      id,
    ]);
    emitLocalChange();
    return id;
  }
  const newId = `crs-${Crypto.randomUUID()}`;
  await db.runAsync(
    `INSERT INTO credit_scores (id, score, recorded_on, reason, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [newId, input.score, input.recordedOn, reason, now, now],
  );
  emitLocalChange();
  return newId;
}

export async function deleteCreditScore(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE credit_scores SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
  emitLocalChange();
}

export async function restoreCreditScore(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE credit_scores SET deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`, [new Date().toISOString(), id]);
  emitLocalChange();
}
