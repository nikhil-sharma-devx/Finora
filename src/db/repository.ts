import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_CATEGORIES } from '@/domain/categories';
import { isValidTime, nowIstTime, periodRange, todayIso, type IsoDate, type MonthKey } from '@/domain/dates';
import type { Budget, Category, NewTransaction, Transaction, TransactionInput, TxKind } from '@/domain/types';

import { emitLocalChange } from './changes';
import { budgetId, importedTransactionId } from './ids';
import { TOOL_TABLES } from './tool-tables';

export interface TransactionRow {
  id: string;
  kind: TxKind;
  amount_minor: number;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  note: string;
  occurred_on: string;
  occurred_time: string | null;
  source: Transaction['source'];
  dedupe_key: string | null;
  created_at: string;
  updated_at: string;
}

export function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    kind: row.kind,
    amountMinor: row.amount_minor,
    categoryId: row.category_id,
    accountId: row.account_id,
    toAccountId: row.to_account_id,
    note: row.note,
    occurredOn: row.occurred_on,
    occurredTime: row.occurred_time,
    source: row.source,
    dedupeKey: row.dedupe_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export const TX_COLUMNS = `id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on, occurred_time, source, dedupe_key, created_at, updated_at`;

/**
 * Active categories, in display order. Pass `includeArchived` when building a
 * lookup for existing transactions, so archived categories still show by name.
 */
/** The server accepts notes up to 500 characters; a longer one (e.g. a merged bank narration) would block every upload. */
const NOTE_MAX = 500;
const clipNote = (note: string) => (note.length > NOTE_MAX ? note.slice(0, NOTE_MAX) : note);

export async function listCategories(db: SQLiteDatabase, options: { includeArchived?: boolean } = {}): Promise<Category[]> {
  return db.getAllAsync<Category>(
    `SELECT id, name, kind, icon, color FROM categories
     ${options.includeArchived ? '' : 'WHERE deleted_at IS NULL'}
     ORDER BY deleted_at IS NOT NULL, sort_order, name`,
  );
}

export type CategoryInput = Pick<Category, 'name' | 'kind' | 'icon' | 'color'>;

/** Creates a category, or updates it when `id` is given. Returns the id. */
export async function saveCategory(db: SQLiteDatabase, input: CategoryInput, id?: string): Promise<string> {
  const name = input.name.trim();
  if (name === '') throw new Error('Give the category a name.');
  if (name.length > 40) throw new Error('Keep the name under 40 characters.');
  const clash = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM categories WHERE deleted_at IS NULL AND kind = ? AND lower(name) = lower(?) AND id IS NOT ?`,
    [input.kind, name, id ?? null],
  );
  if (clash) throw new Error(`You already have a category called "${name}".`);

  const now = new Date().toISOString();
  if (id) {
    await db.runAsync(`UPDATE categories SET name = ?, icon = ?, color = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [
      name,
      input.icon,
      input.color,
      now,
      id,
    ]);
  } else {
    id = `cat-${Crypto.randomUUID()}`;
    const order = await db.getFirstAsync<{ n: number }>(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM categories`);
    await db.runAsync(
      `INSERT INTO categories (id, name, kind, icon, color, sort_order, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, name, input.kind, input.icon, input.color, order?.n ?? 0, now, now],
    );
  }
  emitLocalChange();
  return id;
}

/** Hides a category from pickers. Its transactions keep it and still show its name. */
export async function archiveCategory(db: SQLiteDatabase, id: string): Promise<void> {
  const remaining = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM categories WHERE deleted_at IS NULL AND kind = (SELECT kind FROM categories WHERE id = ?)`,
    [id],
  );
  if ((remaining?.n ?? 0) <= 1) throw new Error('Keep at least one category of each type.');
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE categories SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
  emitLocalChange();
}

export async function countCategoryUsage(db: SQLiteDatabase): Promise<Map<string, number>> {
  const rows = await db.getAllAsync<{ category_id: string; n: number }>(
    `SELECT category_id, COUNT(*) AS n FROM transactions WHERE deleted_at IS NULL AND category_id IS NOT NULL GROUP BY category_id`,
  );
  return new Map(rows.map((r) => [r.category_id, r.n]));
}

export interface TransactionFilter {
  /** Matches the note or the category name, case-insensitively. */
  text?: string;
  kind?: TxKind | null;
  accountId?: string | null;
  categoryId?: string | null;
  start?: IsoDate;
  end?: IsoDate;
  limit?: number;
}

/** Transactions matching every given filter, newest first. */
export async function searchTransactions(db: SQLiteDatabase, filter: TransactionFilter): Promise<Transaction[]> {
  const where = ['t.deleted_at IS NULL'];
  const params: (string | number)[] = [];
  const text = filter.text?.trim();
  if (text) {
    // Escape LIKE wildcards so "50%" or "a_b" are searched literally.
    const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(`(t.note LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')`);
    params.push(like, like);
  }
  if (filter.kind) {
    where.push('t.kind = ?');
    params.push(filter.kind);
  }
  if (filter.accountId) {
    where.push('(t.account_id = ? OR t.to_account_id = ?)');
    params.push(filter.accountId, filter.accountId);
  }
  if (filter.categoryId) {
    where.push('t.category_id = ?');
    params.push(filter.categoryId);
  }
  if (filter.start) {
    where.push('t.occurred_on >= ?');
    params.push(filter.start);
  }
  if (filter.end) {
    where.push('t.occurred_on <= ?');
    params.push(filter.end);
  }
  params.push(filter.limit ?? 500);
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT ${TX_COLUMNS.split(', ').map((c) => `t.${c}`).join(', ')} FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${where.join(' AND ')}
     ORDER BY t.occurred_on DESC, t.created_at DESC LIMIT ?`,
    params,
  );
  return rows.map(toTransaction);
}

export async function listTransactions(
  db: SQLiteDatabase,
  range: { start: IsoDate; end: IsoDate },
): Promise<Transaction[]> {
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT ${TX_COLUMNS} FROM transactions
     WHERE deleted_at IS NULL AND occurred_on BETWEEN ? AND ?
     ORDER BY occurred_on DESC, COALESCE(occurred_time, '') DESC, created_at DESC`,
    [range.start, range.end],
  );
  return rows.map(toTransaction);
}

export async function listAllTransactions(db: SQLiteDatabase): Promise<Transaction[]> {
  const rows = await db.getAllAsync<TransactionRow>(
    `SELECT ${TX_COLUMNS} FROM transactions WHERE deleted_at IS NULL ORDER BY occurred_on, COALESCE(occurred_time, ''), created_at`,
  );
  return rows.map(toTransaction);
}

export async function getTransaction(db: SQLiteDatabase, id: string): Promise<Transaction | null> {
  const row = await db.getFirstAsync<TransactionRow>(
    `SELECT ${TX_COLUMNS} FROM transactions WHERE id = ? AND deleted_at IS NULL`,
    [id],
  );
  return row ? toTransaction(row) : null;
}

export interface MonthSummary {
  incomeMinor: number;
  expenseMinor: number;
  byCategory: { categoryId: string; totalMinor: number }[];
}

export async function getMonthSummary(db: SQLiteDatabase, month: MonthKey): Promise<MonthSummary> {
  const { start, end } = periodRange(month);
  const totals = await db.getAllAsync<{ kind: TxKind; total: number }>(
    `SELECT kind, SUM(amount_minor) AS total FROM transactions
     WHERE deleted_at IS NULL AND occurred_on BETWEEN ? AND ? GROUP BY kind`,
    [start, end],
  );
  const byCategory = await db.getAllAsync<{ categoryId: string; totalMinor: number }>(
    `SELECT category_id AS categoryId, SUM(amount_minor) AS totalMinor FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?
     GROUP BY category_id ORDER BY totalMinor DESC`,
    [start, end],
  );
  return {
    incomeMinor: totals.find((t) => t.kind === 'income')?.total ?? 0,
    expenseMinor: totals.find((t) => t.kind === 'expense')?.total ?? 0,
    byCategory,
  };
}

/** Rules every saved transaction must follow; the database enforces the same ones. */
export function validateTransaction(input: TransactionInput): void {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Amount must be greater than zero.');
  if (input.kind === 'transfer') {
    if (!input.accountId && !input.toAccountId) throw new Error('Choose at least one account for a transfer.');
    if (input.accountId && input.accountId === input.toAccountId) throw new Error('Choose two different accounts.');
  } else if (!input.categoryId) {
    throw new Error('Choose a category.');
  }
}

/** The time to store: what was given, or "now" for a manual entry dated today; imports and backdated entries have none. */
function timeToStore(input: NewTransaction): string | null {
  if (input.occurredTime !== undefined) return isValidTime(input.occurredTime) ? input.occurredTime : null;
  return (input.source ?? 'manual') === 'manual' && input.occurredOn === todayIso() ? nowIstTime() : null;
}

export async function createTransaction(db: SQLiteDatabase, input: NewTransaction): Promise<string> {
  validateTransaction(input);
  const id = Crypto.randomUUID();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO transactions (id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on, occurred_time, source, dedupe_key, created_at, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      id,
      input.kind,
      input.amountMinor,
      input.kind === 'transfer' ? null : input.categoryId,
      input.accountId,
      input.kind === 'transfer' ? input.toAccountId : null,
      clipNote(input.note),
      input.occurredOn,
      timeToStore(input),
      input.source ?? 'manual',
      input.dedupeKey ?? null,
      now,
      now,
    ],
  );
  emitLocalChange();
  return id;
}

export async function updateTransaction(
  db: SQLiteDatabase,
  id: string,
  input: TransactionInput,
): Promise<void> {
  validateTransaction(input);
  await db.runAsync(
    `UPDATE transactions SET kind = ?, amount_minor = ?, category_id = ?, account_id = ?, to_account_id = ?, note = ?,
       occurred_on = ?, occurred_time = CASE WHEN ? = 1 THEN ? ELSE occurred_time END, updated_at = ?, dirty = 1
     WHERE id = ?`,
    [
      input.kind,
      input.amountMinor,
      input.kind === 'transfer' ? null : input.categoryId,
      input.accountId,
      input.kind === 'transfer' ? input.toAccountId : null,
      clipNote(input.note),
      input.occurredOn,
      input.occurredTime === undefined ? 0 : 1,
      isValidTime(input.occurredTime) ? input.occurredTime : null,
      new Date().toISOString(),
      id,
    ],
  );
  emitLocalChange();
}

/** Soft delete, so the deletion can sync to other devices later. */
export async function deleteTransaction(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE transactions SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
  emitLocalChange();
}

/** Undoes a delete (the "Undo" in the toast after deleting). */
export async function restoreTransaction(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE transactions SET deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`, [new Date().toISOString(), id]);
  emitLocalChange();
}

/** Returns which of the given dedupe keys already exist (including deleted rows). */
export async function findExistingDedupeKeys(db: SQLiteDatabase, keys: readonly string[]): Promise<Set<string>> {
  const existing = new Set<string>();
  const CHUNK = 500; // stay well below SQLite's bound-parameter limit
  for (let i = 0; i < keys.length; i += CHUNK) {
    const chunk = keys.slice(i, i + CHUNK);
    const rows = await db.getAllAsync<{ dedupe_key: string }>(
      `SELECT dedupe_key FROM transactions WHERE dedupe_key IN (${chunk.map(() => '?').join(',')})`,
      chunk as string[],
    );
    rows.forEach((r) => existing.add(r.dedupe_key));
  }
  return existing;
}

/** Inserts imported lines in one transaction; lines whose dedupe key already exists are skipped. Returns the inserted count. */
export async function importTransactions(db: SQLiteDatabase, items: readonly NewTransaction[]): Promise<number> {
  items.forEach(validateTransaction);
  let inserted = 0;
  await db.withTransactionAsync(async () => {
    const now = new Date().toISOString();
    for (const item of items) {
      const result = await db.runAsync(
        `INSERT OR IGNORE INTO transactions (id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on, source,
           dedupe_key, created_at, updated_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'import', ?, ?, ?, 1)`,
        [
          item.dedupeKey ? await importedTransactionId(item.dedupeKey) : Crypto.randomUUID(),
          item.kind,
          item.amountMinor,
          item.kind === 'transfer' ? null : item.categoryId,
          item.accountId,
          item.kind === 'transfer' ? item.toAccountId : null,
          clipNote(item.note),
          item.occurredOn,
          item.dedupeKey ?? null,
          now,
          now,
        ],
      );
      inserted += result.changes;
    }
  });
  if (inserted > 0) emitLocalChange();
  return inserted;
}

export async function getSetting(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [key]);
  return row?.value ?? null;
}

export async function setSetting(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

// ---------------------------------------------------------------- budgets

interface BudgetRow {
  id: string;
  category_id: string | null;
  amount_minor: number;
}

export async function listBudgets(db: SQLiteDatabase): Promise<Budget[]> {
  const rows = await db.getAllAsync<BudgetRow>(
    `SELECT id, category_id, amount_minor FROM budgets WHERE deleted_at IS NULL ORDER BY category_id IS NOT NULL, category_id`,
  );
  return rows.map((r) => ({ id: r.id, categoryId: r.category_id, amountMinor: r.amount_minor }));
}

/** Creates or replaces the budget for a category (null = overall). */
export async function saveBudget(db: SQLiteDatabase, categoryId: string | null, amountMinor: number): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO budgets (id, category_id, amount_minor, created_at, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, ?, ?, NULL, 1)
     ON CONFLICT (id) DO UPDATE SET amount_minor = excluded.amount_minor, updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
    [budgetId(categoryId), categoryId, amountMinor, now, now],
  );
  emitLocalChange();
}

export async function deleteBudget(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE budgets SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
  emitLocalChange();
}

// ---------------------------------------------------------------- reports

export interface MonthTotals {
  month: MonthKey;
  incomeMinor: number;
  expenseMinor: number;
}

/** Income and expense per month for one calendar year, always 12 entries. */
export async function getYearByMonth(db: SQLiteDatabase, year: number): Promise<MonthTotals[]> {
  const rows = await db.getAllAsync<{ month: string; kind: TxKind; total: number }>(
    `SELECT substr(occurred_on, 1, 7) AS month, kind, SUM(amount_minor) AS total FROM transactions
     WHERE deleted_at IS NULL AND occurred_on BETWEEN ? AND ? GROUP BY month, kind`,
    [`${year}-01-01`, `${year}-12-31`],
  );
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    return {
      month,
      incomeMinor: rows.find((r) => r.month === month && r.kind === 'income')?.total ?? 0,
      expenseMinor: rows.find((r) => r.month === month && r.kind === 'expense')?.total ?? 0,
    };
  });
}

export async function getYearByCategory(
  db: SQLiteDatabase,
  year: number,
): Promise<{ categoryId: string; totalMinor: number; count: number }[]> {
  return db.getAllAsync(
    `SELECT category_id AS categoryId, SUM(amount_minor) AS totalMinor, COUNT(*) AS count FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?
     GROUP BY category_id ORDER BY totalMinor DESC`,
    [`${year}-01-01`, `${year}-12-31`],
  );
}

// ---------------------------------------------------------------- account switching

/** Number of local changes not yet uploaded to the cloud. */
export async function countPendingChanges(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM transactions WHERE dirty = 1)
          + (SELECT COUNT(*) FROM budgets WHERE dirty = 1)
          + (SELECT COUNT(*) FROM accounts WHERE dirty = 1)
          + (SELECT COUNT(*) FROM card_statements WHERE dirty = 1)
          + (SELECT COUNT(*) FROM recurring_rules WHERE dirty = 1)
          + (SELECT COUNT(*) FROM goals WHERE dirty = 1)
          + (SELECT COUNT(*) FROM loans WHERE dirty = 1)
          + (SELECT COUNT(*) FROM templates WHERE dirty = 1)
          + (SELECT COUNT(*) FROM people WHERE dirty = 1)
          + (SELECT COUNT(*) FROM splits WHERE dirty = 1)
          + (SELECT COUNT(*) FROM settlements WHERE dirty = 1)
          + (SELECT COUNT(*) FROM card_emis WHERE dirty = 1)
          + (SELECT COUNT(*) FROM card_settings WHERE dirty = 1)
          + (SELECT COUNT(*) FROM split_shares WHERE dirty = 1)
          + (SELECT COUNT(*) FROM categories WHERE dirty = 1)
          + (SELECT COUNT(*) FROM category_rules WHERE dirty = 1)
          + (SELECT COUNT(*) FROM reimbursements WHERE dirty = 1)
          + (SELECT COUNT(*) FROM credit_scores WHERE dirty = 1)
          + (SELECT COUNT(*) FROM cooldown_items WHERE dirty = 1)
          + (SELECT COUNT(*) FROM worth_it_reviews WHERE dirty = 1)
          + (SELECT COUNT(*) FROM journal_entries WHERE dirty = 1)
          + (SELECT COUNT(*) FROM snapshots WHERE dirty = 1)
          + (SELECT COUNT(*) FROM udhar_entries WHERE dirty = 1)
          + (SELECT COUNT(*) FROM udhar_payments WHERE dirty = 1) AS n`,
  );
  return row?.n ?? 0;
}

/** Removes all personal data from this phone and restores the default categories (used on sign-out / account switch). */
export async function wipeLocalData(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DELETE FROM transactions;
      DELETE FROM budgets;
      DELETE FROM card_statements;
      DELETE FROM accounts;
      DELETE FROM recurring_rules;
      DELETE FROM category_rules;
      DELETE FROM goals;
      DELETE FROM loans;
      DELETE FROM templates;
      DELETE FROM split_shares;
      DELETE FROM splits;
      DELETE FROM settlements;
      DELETE FROM card_emis;
      DELETE FROM card_settings;
      DELETE FROM captures;
      DELETE FROM people;
      DELETE FROM categories;
      DELETE FROM settings WHERE key LIKE 'sync_%' OR key LIKE 'budget_alert:%' OR key LIKE 'tool_%'
        OR key LIKE 'streak_%' OR key LIKE 'unusual_alerted%'
        OR key IN ('my_upi_id', 'last_account_id', 'last_cash_account_id', 'big_spend_threshold_minor');
      ${TOOL_TABLES.map((table) => `DELETE FROM ${table};`).join('\n      ')}
    `);
    const now = new Date().toISOString();
    for (const [index, c] of DEFAULT_CATEGORIES.entries()) {
      await db.runAsync(
        `INSERT INTO categories (id, name, kind, icon, color, sort_order, created_at, updated_at, dirty)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [c.id, c.name, c.kind, c.icon, c.color, index, now, now],
      );
    }
  });
  emitLocalChange();
}
