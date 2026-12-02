import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { accountTypeInfo } from '@/domain/accounts';
import {
  billStatus,
  cycleEndingOn,
  dueDateFor,
  lastStatementDate,
  nextStatementDate,
  type BillStatus,
} from '@/domain/credit-card';
import { addDays, type IsoDate } from '@/domain/dates';
import type { Account, AccountType, AccountWithBalance, Transaction } from '@/domain/types';

import { emitLocalChange } from './changes';
import { unbilledEmiPrincipalMinor } from './emi-repository';
import { TX_COLUMNS, toTransaction, type TransactionRow } from './repository';

interface AccountRow {
  id: string;
  name: string;
  type: AccountType;
  institution: string;
  last4: string | null;
  opening_balance_minor: number;
  credit_limit_minor: number | null;
  statement_day: number | null;
  due_day: number | null;
  color: string;
  balance_as_of: string | null;
  balance_set_at: string | null;
  archived_at: string | null;
  balance_minor?: number;
}

function toAccount(row: AccountRow): AccountWithBalance {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    institution: row.institution,
    last4: row.last4,
    openingBalanceMinor: row.opening_balance_minor,
    creditLimitMinor: row.credit_limit_minor,
    statementDay: row.statement_day,
    dueDay: row.due_day,
    color: row.color,
    balanceAsOf: row.balance_as_of,
    balanceSetAt: row.balance_set_at,
    archivedAt: row.archived_at ?? null,
    balanceMinor: row.balance_minor ?? row.opening_balance_minor,
  };
}

/** Signed effect of a transaction on account `a.id` (used inside a correlated subquery). */
const DELTA_FOR_ACCOUNT = `CASE
  WHEN t.kind = 'income' AND t.account_id = a.id THEN t.amount_minor
  WHEN t.kind = 'expense' AND t.account_id = a.id THEN -t.amount_minor
  WHEN t.kind = 'transfer' AND t.account_id = a.id THEN -t.amount_minor
  WHEN t.kind = 'transfer' AND t.to_account_id = a.id THEN t.amount_minor
  ELSE 0 END`;

const ACCOUNT_COLUMNS = `a.id, a.name, a.type, a.institution, a.last4, a.opening_balance_minor, a.credit_limit_minor,
  a.statement_day, a.due_day, a.color, a.balance_as_of, a.balance_set_at, a.archived_at`;

/**
 * True for a transaction that happened after the entered balance, so it
 * changes it: dated after the balance date, or added by hand later that same
 * day. Accounts without a balance date treat every transaction this way.
 */
const AFTER_ANCHOR = `(t.occurred_on > COALESCE(a.balance_as_of, '0000-01-01')
  OR (t.occurred_on = a.balance_as_of AND t.source = 'manual' AND t.created_at > COALESCE(a.balance_set_at, '')))`;

/**
 * Balance at the end of a date (two \`?\` placeholders, both that date): the
 * entered balance, plus later transactions up to the date, minus earlier ones
 * after the date (to work backwards for dates before the balance was entered).
 */
const BALANCE_AT = `a.opening_balance_minor + COALESCE((
  SELECT SUM((${DELTA_FOR_ACCOUNT}) * CASE
    WHEN ${AFTER_ANCHOR} AND t.occurred_on <= ? THEN 1
    WHEN NOT ${AFTER_ANCHOR} AND t.occurred_on > ? THEN -1
    ELSE 0 END)
  FROM transactions t
  WHERE t.deleted_at IS NULL AND (t.account_id = a.id OR t.to_account_id = a.id)
), 0)`;

// Archived accounts sort last, so "the first account" defaults never pick one.
const ORDER = `ORDER BY a.archived_at IS NOT NULL, CASE a.type WHEN 'bank' THEN 0 WHEN 'credit_card' THEN 1 WHEN 'wallet' THEN 2 ELSE 3 END, a.sort_order, a.created_at`;

export function isArchived(account: Pick<Account, 'archivedAt'>): boolean {
  return account.archivedAt !== null && account.archivedAt !== undefined;
}

/** Accounts that can be chosen for new money movements (not archived). */
export function activeAccounts<T extends Pick<Account, 'archivedAt'>>(accounts: readonly T[]): T[] {
  return accounts.filter((a) => !isArchived(a));
}

/**
 * Accounts (not deleted) with their balance at the end of `asOf`.
 *
 * `archived` chooses what happens to archived accounts:
 * - `'include'` (default): included, sorted last. Use for lookups (naming old
 *   transactions), net worth and exports: archived money still exists.
 * - `'exclude'`: only active accounts. Use for lists and pickers.
 * - `'only'`: just the archived ones.
 */
export async function listAccounts(
  db: SQLiteDatabase,
  asOf: IsoDate,
  options: { archived?: 'include' | 'exclude' | 'only' } = {},
): Promise<AccountWithBalance[]> {
  const archived = options.archived ?? 'include';
  const filter = archived === 'exclude' ? 'AND a.archived_at IS NULL' : archived === 'only' ? 'AND a.archived_at IS NOT NULL' : '';
  const rows = await db.getAllAsync<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS}, ${BALANCE_AT} AS balance_minor FROM accounts a WHERE a.deleted_at IS NULL ${filter} ${ORDER}`,
    [asOf, asOf],
  );
  return rows.map(toAccount);
}

/** One account (archived ones included), or null if missing or deleted. */
export async function getAccount(db: SQLiteDatabase, id: string, asOf: IsoDate): Promise<AccountWithBalance | null> {
  const row = await db.getFirstAsync<AccountRow>(
    `SELECT ${ACCOUNT_COLUMNS}, ${BALANCE_AT} AS balance_minor FROM accounts a WHERE a.id = ? AND a.deleted_at IS NULL`,
    [asOf, asOf, id],
  );
  return row ? toAccount(row) : null;
}

/**
 * Hides an account from pickers and the main lists while keeping its
 * transactions, balance history and its share of net worth. Reversible with
 * `unarchiveAccount`.
 */
export async function archiveAccount(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE accounts SET archived_at = ?, updated_at = ?, dirty = 1 WHERE id = ? AND archived_at IS NULL AND deleted_at IS NULL`,
    [now, now, id],
  );
  emitLocalChange();
}

export async function unarchiveAccount(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE accounts SET archived_at = NULL, updated_at = ?, dirty = 1 WHERE id = ? AND archived_at IS NOT NULL`, [now, id]);
  emitLocalChange();
}

/** Balance of one account at the end of `asOf` (deleted accounts included, for bill history). */
async function balanceAsOf(db: SQLiteDatabase, account: Account, asOf: IsoDate): Promise<number> {
  const row = await db.getFirstAsync<{ balance: number }>(`SELECT ${BALANCE_AT} AS balance FROM accounts a WHERE a.id = ?`, [
    asOf,
    asOf,
    account.id,
  ]);
  return row?.balance ?? account.openingBalanceMinor;
}

export type AccountInput = Omit<Account, 'id' | 'color' | 'balanceSetAt'>;

export function validateAccount(input: AccountInput): void {
  if (input.name.trim() === '') throw new Error('Give the account a name.');
  if (input.balanceAsOf !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.balanceAsOf)) throw new Error('Choose the date of the balance.');
  if (input.last4 !== null && !/^\d{4}$/.test(input.last4)) throw new Error('Last 4 digits must be exactly 4 numbers.');
  if (input.type === 'credit_card') {
    const validDay = (d: number | null) => d !== null && Number.isInteger(d) && d >= 1 && d <= 31;
    if (!validDay(input.statementDay)) throw new Error('Choose the day your card bill is generated.');
    if (!validDay(input.dueDay)) throw new Error('Choose the day your card payment is due.');
    if (input.creditLimitMinor !== null && input.creditLimitMinor <= 0) throw new Error('Credit limit must be greater than zero.');
  }
}

/** Creates an account, or updates it when `id` is given. Returns the id. */
export async function saveAccount(db: SQLiteDatabase, input: AccountInput, id?: string): Promise<string> {
  validateAccount(input);
  const now = new Date().toISOString();
  const isCard = input.type === 'credit_card';
  const values = [
    input.name.trim(),
    input.type,
    input.institution.trim(),
    input.last4,
    input.openingBalanceMinor,
    isCard ? input.creditLimitMinor : null,
    isCard ? input.statementDay : null,
    isCard ? input.dueDay : null,
    input.balanceAsOf,
  ];

  if (id) {
    // Re-entering the balance or its date re-anchors it at this moment.
    const before = await db.getFirstAsync<{ opening_balance_minor: number; balance_as_of: string | null; balance_set_at: string | null }>(
      `SELECT opening_balance_minor, balance_as_of, balance_set_at FROM accounts WHERE id = ?`,
      [id],
    );
    const reanchored = !before || before.opening_balance_minor !== input.openingBalanceMinor || before.balance_as_of !== input.balanceAsOf;
    await db.runAsync(
      `UPDATE accounts SET name = ?, type = ?, institution = ?, last4 = ?, opening_balance_minor = ?, credit_limit_minor = ?,
         statement_day = ?, due_day = ?, balance_as_of = ?, balance_set_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...values, reanchored ? now : (before?.balance_set_at ?? now), now, id],
    );
  } else {
    id = Crypto.randomUUID();
    const order = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM accounts`);
    await db.runAsync(
      `INSERT INTO accounts (id, name, type, institution, last4, opening_balance_minor, credit_limit_minor, statement_day, due_day,
         balance_as_of, balance_set_at, color, sort_order, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, ...values, now, accountTypeInfo(input.type).color, order?.n ?? 0, now, now],
    );
  }
  emitLocalChange();
  return id;
}

/** Soft delete. Its transactions are kept and shown without an account. */
export async function deleteAccount(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE accounts SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
  emitLocalChange();
}

export async function listAccountTransactions(db: SQLiteDatabase, accountId: string, limit = 100): Promise<Transaction[]> {
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT ${TX_COLUMNS} FROM transactions
     WHERE deleted_at IS NULL AND (account_id = ? OR to_account_id = ?)
     ORDER BY occurred_on DESC, created_at DESC LIMIT ?`,
    [accountId, accountId, limit],
  );
  return rows.map(toTransaction);
}

// ---------------------------------------------------------------- credit card bills

export interface CardBill {
  accountId: string;
  statementDate: IsoDate;
  dueDate: IsoDate;
  cycleStart: IsoDate;
  /** Amount owed at the end of the statement date according to recorded transactions. */
  computedDueMinor: number;
  /** Purchases and withdrawals made during this cycle. */
  newChargesMinor: number;
  /** The figure to pay: the amount the user confirmed from their bank, otherwise the computed one. */
  totalDueMinor: number;
  minDueMinor: number | null;
  confirmed: boolean;
  /** Payments into the card after the statement date (up to the next statement). */
  paidMinor: number;
  status: BillStatus;
}

export function cardStatementId(accountId: string, statementDate: IsoDate): string {
  return `stmt-${accountId}-${statementDate}`;
}

export async function getCardBill(
  db: SQLiteDatabase,
  card: Account,
  statementDate: IsoDate,
  today: IsoDate,
): Promise<CardBill> {
  const statementDay = card.statementDay!;
  const dueDate = dueDateFor(statementDate, statementDay, card.dueDay!);
  const { start } = cycleEndingOn(statementDate, statementDay);
  const paymentWindowEnd = nextStatementDate(statementDate, statementDay);

  const [closingBalance, unbilledEmiMinor, charges, payments, confirmed] = await Promise.all([
    balanceAsOf(db, card, statementDate),
    unbilledEmiPrincipalMinor(db, card.id, statementDay, statementDate),
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount_minor) AS total FROM transactions
       WHERE deleted_at IS NULL AND account_id = ? AND kind IN ('expense', 'transfer') AND occurred_on BETWEEN ? AND ?`,
      [card.id, start, statementDate],
    ),
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount_minor) AS total FROM transactions
       WHERE deleted_at IS NULL AND kind = 'transfer' AND to_account_id = ? AND occurred_on > ? AND occurred_on <= ?`,
      [card.id, statementDate, paymentWindowEnd],
    ),
    db.getFirstAsync<{ amount_minor: number | null; min_due_minor: number | null }>(
      `SELECT amount_minor, min_due_minor FROM card_statements WHERE id = ? AND deleted_at IS NULL`,
      [cardStatementId(card.id, statementDate)],
    ),
  ]);

  // EMI instalments this statement has not billed yet are owed, but not due now.
  const computedDueMinor = Math.max(-closingBalance - unbilledEmiMinor, 0);
  const totalDueMinor = confirmed?.amount_minor ?? computedDueMinor;
  const paidMinor = payments?.total ?? 0;
  return {
    accountId: card.id,
    statementDate,
    dueDate,
    cycleStart: start,
    computedDueMinor,
    newChargesMinor: charges?.total ?? 0,
    totalDueMinor,
    minDueMinor: confirmed?.min_due_minor ?? null,
    confirmed: confirmed?.amount_minor !== null && confirmed?.amount_minor !== undefined,
    paidMinor,
    status: honestStatus(billStatus({ totalDueMinor, paidMinor, dueDate, today }), card, dueDate, confirmed !== null),
  };
}

/**
 * A bill whose due date had already passed when the user entered the card's
 * balance is not known to be overdue: the balance is what they owe today, and
 * the old bill may well have been paid before Finora knew about the card.
 * Shown as due (so it can be marked paid) unless the user confirmed that bill.
 */
function honestStatus(status: BillStatus, card: Account, dueDate: IsoDate, confirmed: boolean): BillStatus {
  return status === 'overdue' && !confirmed && card.balanceAsOf !== null && dueDate < card.balanceAsOf ? 'unpaid' : status;
}

/** The latest generated bill, or null for a card without billing days. */
export async function getLatestCardBill(db: SQLiteDatabase, card: Account, today: IsoDate): Promise<CardBill | null> {
  if (card.type !== 'credit_card' || !card.statementDay || !card.dueDay) return null;
  return getCardBill(db, card, lastStatementDate(today, card.statementDay), today);
}

/**
 * The earliest bill Finora actually knows something about: the one the entered
 * balance belongs to (the last statement on or before the balance date), the
 * first one that includes a transaction on the card, or a bill amount the user
 * confirmed. Earlier cycles have no data, so no bills are invented for them.
 */
async function earliestKnownStatementDate(db: SQLiteDatabase, card: Account): Promise<IsoDate | null> {
  const day = card.statementDay!;
  const firstOnOrAfter = (date: IsoDate) => {
    const last = lastStatementDate(date, day);
    return last === date ? last : nextStatementDate(date, day);
  };
  const [firstTx, firstConfirmed] = await Promise.all([
    db.getFirstAsync<{ d: IsoDate | null }>(
      `SELECT MIN(occurred_on) AS d FROM transactions WHERE deleted_at IS NULL AND (account_id = ? OR to_account_id = ?)`,
      [card.id, card.id],
    ),
    db.getFirstAsync<{ d: IsoDate | null }>(
      `SELECT MIN(statement_date) AS d FROM card_statements WHERE deleted_at IS NULL AND account_id = ?`,
      [card.id],
    ),
  ]);
  const candidates: IsoDate[] = [];
  // Older accounts have no balance date; their balance then tells nothing about any particular bill.
  if (card.balanceAsOf) candidates.push(lastStatementDate(card.balanceAsOf, day));
  if (firstTx?.d) candidates.push(firstOnOrAfter(firstTx.d));
  if (firstConfirmed?.d) candidates.push(firstConfirmed.d);
  return candidates.sort()[0] ?? null;
}

/** Most recent bills first: the latest bill, then only earlier bills Finora has data for (at most `count` in all). */
export async function getCardBillHistory(db: SQLiteDatabase, card: Account, today: IsoDate, count: number): Promise<CardBill[]> {
  if (!card.statementDay || !card.dueDay) return [];
  const earliest = await earliestKnownStatementDate(db, card);
  const bills: CardBill[] = [];
  let statementDate = lastStatementDate(today, card.statementDay);
  for (let i = 0; i < count; i++) {
    // The latest bill is always shown; earlier ones only within the period Finora has data for.
    if (i > 0 && (earliest === null || statementDate < earliest)) break;
    bills.push(await getCardBill(db, card, statementDate, today));
    statementDate = lastStatementDate(addDays(statementDate, -1), card.statementDay);
  }
  return bills;
}

/** Spending so far in the open cycle (since the last statement). */
export async function getCurrentCycle(
  db: SQLiteDatabase,
  card: Account,
  today: IsoDate,
): Promise<{ start: IsoDate; closesOn: IsoDate; spentMinor: number } | null> {
  if (!card.statementDay) return null;
  const start = addDays(lastStatementDate(today, card.statementDay), 1);
  const closesOn = nextStatementDate(today, card.statementDay);
  const row = await db.getFirstAsync<{ total: number | null }>(
    // Refunds and cashback on the card (income) reduce what is owed; future-dated entries are not spent yet.
    `SELECT SUM(CASE WHEN kind = 'income' THEN -amount_minor ELSE amount_minor END) AS total FROM transactions
     WHERE deleted_at IS NULL AND account_id = ? AND kind IN ('expense', 'transfer', 'income') AND occurred_on >= ? AND occurred_on <= ?`,
    [card.id, start, today],
  );
  return { start, closesOn, spentMinor: Math.max(row?.total ?? 0, 0) };
}

/** Saves the bill amount (and minimum due) exactly as printed on the bank's statement. Null clears it. */
export async function saveCardStatement(
  db: SQLiteDatabase,
  accountId: string,
  statementDate: IsoDate,
  amountMinor: number | null,
  minDueMinor: number | null,
): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO card_statements (id, account_id, statement_date, amount_minor, min_due_minor, created_at, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 1)
     ON CONFLICT (id) DO UPDATE SET amount_minor = excluded.amount_minor, min_due_minor = excluded.min_due_minor,
       updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
    [cardStatementId(accountId, statementDate), accountId, statementDate, amountMinor, minDueMinor, now, now],
  );
  emitLocalChange();
}
