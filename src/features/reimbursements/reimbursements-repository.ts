import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { createTransaction } from '@/db/repository';
import { OTHER_INCOME_ID } from '@/domain/categories';
import { todayIso, type IsoDate } from '@/domain/dates';

import type { Reimbursement, ReimbursementStatus } from './reimbursements';

interface Row {
  id: string;
  title: string;
  amount_minor: number;
  claimed_on: string;
  status: ReimbursementStatus;
  received_on: string | null;
  tx_id: string | null;
  note: string;
}

const COLUMNS = 'id, title, amount_minor, claimed_on, status, received_on, tx_id, note';

const toClaim = (row: Row): Reimbursement => ({
  id: row.id,
  title: row.title,
  amountMinor: row.amount_minor,
  claimedOn: row.claimed_on,
  status: row.status,
  receivedOn: row.received_on,
  txId: row.tx_id,
  note: row.note,
});

export interface ReimbursementInput {
  title: string;
  amountMinor: number;
  claimedOn: IsoDate;
  note: string;
}

function validate(input: ReimbursementInput): ReimbursementInput {
  const title = input.title.trim();
  if (!title) throw new Error('Give the claim a name, like "Cab to client office".');
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Amount must be greater than zero.');
  return { ...input, title, note: input.note.trim() };
}

/** Pending claims first (oldest first, so the ones waiting longest are on top), then received ones, newest first. */
export async function listReimbursements(db: SQLiteDatabase): Promise<Reimbursement[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT ${COLUMNS} FROM reimbursements WHERE deleted_at IS NULL
     ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END,
              CASE status WHEN 'pending' THEN claimed_on END ASC,
              CASE status WHEN 'received' THEN received_on END DESC`,
  );
  return rows.map(toClaim);
}

export async function createReimbursement(db: SQLiteDatabase, input: ReimbursementInput): Promise<string> {
  const v = validate(input);
  const id = `reimb-${Crypto.randomUUID()}`;
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO reimbursements (id, title, amount_minor, claimed_on, status, note, created_at, updated_at, dirty)
     VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, 1)`,
    [id, v.title, v.amountMinor, v.claimedOn, v.note, now, now],
  );
  emitLocalChange();
  return id;
}

export async function updateReimbursement(db: SQLiteDatabase, id: string, input: ReimbursementInput): Promise<void> {
  const v = validate(input);
  await db.runAsync(
    `UPDATE reimbursements SET title = ?, amount_minor = ?, claimed_on = ?, note = ?, updated_at = ?, dirty = 1
     WHERE id = ? AND deleted_at IS NULL`,
    [v.title, v.amountMinor, v.claimedOn, v.note, new Date().toISOString(), id],
  );
  emitLocalChange();
}

export async function deleteReimbursement(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE reimbursements SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
  emitLocalChange();
}

export async function restoreReimbursement(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE reimbursements SET deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`, [new Date().toISOString(), id]);
  emitLocalChange();
}

/**
 * Marks a claim as paid back. With an account, the money is also recorded as income in it, so the account
 * balance matches what actually arrived. Returns the new transaction's id, if one was created.
 */
export async function markReceived(
  db: SQLiteDatabase,
  id: string,
  options: { receivedOn?: IsoDate; accountId: string | null },
): Promise<string | null> {
  const row = await db.getFirstAsync<Row>(`SELECT ${COLUMNS} FROM reimbursements WHERE id = ? AND deleted_at IS NULL`, [id]);
  if (!row) throw new Error('That claim no longer exists.');
  if (row.status === 'received') return row.tx_id;
  const receivedOn = options.receivedOn ?? todayIso();
  const txId = options.accountId
    ? await createTransaction(db, {
        kind: 'income',
        amountMinor: row.amount_minor,
        categoryId: OTHER_INCOME_ID,
        accountId: options.accountId,
        toAccountId: null,
        note: `Reimbursement: ${row.title}`,
        occurredOn: receivedOn,
      })
    : null;
  await db.runAsync(
    `UPDATE reimbursements SET status = 'received', received_on = ?, tx_id = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
    [receivedOn, txId, new Date().toISOString(), id],
  );
  emitLocalChange();
  return txId;
}

/** Puts a received claim back to pending (a mis-tap). The income entry it created, if any, stays in the ledger to be edited or deleted by hand. */
export async function reopenClaim(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(
    `UPDATE reimbursements SET status = 'pending', received_on = NULL, tx_id = NULL, updated_at = ?, dirty = 1 WHERE id = ?`,
    [new Date().toISOString(), id],
  );
  emitLocalChange();
}
