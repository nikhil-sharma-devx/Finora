/**
 * Helpers for the "+ Repeat last" button and the quick-add sheet. The idea is
 * one-tap daily logging: your ₹20 chai, ₹500 petrol, Swiggy order from last
 * night — the kind of spend people stop logging when the form feels like work.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { createTransaction, getSetting, setSetting } from '@/db/repository';
import { todayIso } from '@/domain/dates';
import type { NewTransaction, Transaction, TxKind } from '@/domain/types';

const LAST_CASH_ACCOUNT_KEY = 'last_cash_account_id';
const LAST_CATEGORY_BY_KIND_PREFIX = 'last_category_';

interface LastTransactionRow {
  id: string;
  kind: TxKind;
  amount_minor: number;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  note: string;
  occurred_on: string;
}

/**
 * Most recent non-transfer transaction. Transfers are excluded because a
 * "Repeat" of a transfer is almost never what someone wants — splitting money
 * between your own accounts isn't a daily habit; a ₹20 chai is.
 */
export async function getLastRepeatable(db: SQLiteDatabase): Promise<Transaction | null> {
  const row = await db.getFirstAsync<LastTransactionRow>(
    `SELECT id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on
       FROM transactions
       WHERE deleted_at IS NULL AND kind != 'transfer'
       ORDER BY occurred_on DESC, created_at DESC
       LIMIT 1`,
  );
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    amountMinor: row.amount_minor,
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    note: row.note,
    occurredOn: row.occurred_on,
  } as Transaction;
}

/** Clones last expense/income as a new entry dated today — same amount, category, account, note. */
export async function repeatLast(db: SQLiteDatabase): Promise<{ id: string; tx: Transaction } | null> {
  const last = await getLastRepeatable(db);
  if (!last) return null;
  const input: NewTransaction = {
    kind: last.kind,
    amountMinor: last.amountMinor,
    categoryId: last.categoryId,
    accountId: last.accountId,
    toAccountId: null,
    note: last.note,
    occurredOn: todayIso(),
  };
  const id = await createTransaction(db, input);
  return { id, tx: { ...last, id, occurredOn: input.occurredOn } };
}

/** Remembers which cash/bank account was used last for the quick-cash sheet, so it defaults correctly. */
export async function getPreferredCashAccountId(db: SQLiteDatabase): Promise<string | null> {
  return getSetting(db, LAST_CASH_ACCOUNT_KEY);
}

export async function setPreferredCashAccountId(db: SQLiteDatabase, accountId: string): Promise<void> {
  await setSetting(db, LAST_CASH_ACCOUNT_KEY, accountId);
}

/** Last-used category for a given kind, so the quick-cash sheet opens on your most common choice. */
export async function getLastCategoryFor(db: SQLiteDatabase, kind: TxKind): Promise<string | null> {
  return getSetting(db, `${LAST_CATEGORY_BY_KIND_PREFIX}${kind}`);
}

export async function setLastCategoryFor(db: SQLiteDatabase, kind: TxKind, categoryId: string): Promise<void> {
  await setSetting(db, `${LAST_CATEGORY_BY_KIND_PREFIX}${kind}`, categoryId);
}

/**
 * "Shake to undo" only acts on something you just saved — otherwise shaking
 * your phone an hour later would wipe a legitimate day-old entry. 15 seconds
 * feels like "I just hit save" without the window being so tight that the
 * physical shake hasn't landed yet.
 */
export const SHAKE_UNDO_WINDOW_MS = 15_000;

export async function getUndoableRecent(db: SQLiteDatabase): Promise<{ id: string; createdAt: string } | null> {
  const row = await db.getFirstAsync<{ id: string; created_at: string }>(
    `SELECT id, created_at FROM transactions
       WHERE deleted_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
  );
  if (!row) return null;
  const createdMs = Date.parse(row.created_at);
  if (!Number.isFinite(createdMs)) return null;
  if (Date.now() - createdMs > SHAKE_UNDO_WINDOW_MS) return null;
  return { id: row.id, createdAt: row.created_at };
}
