import type { SQLiteDatabase } from 'expo-sqlite';

import { isBucket, type Bucket } from '@/domain/buckets';
import { periodKeySql, periodRange, type IsoDate, type MonthKey } from '@/domain/dates';
import type { TxKind } from '@/domain/types';

import { emitLocalChange } from './changes';
import type { MonthTotals } from './repository';

// ---------------------------------------------------------------- 50/30/20 buckets

/** The bucket each category was explicitly put in (categories using the default are absent). */
export async function getCategoryBuckets(db: SQLiteDatabase): Promise<Map<string, Bucket>> {
  const rows = await db.getAllAsync<{ id: string; bucket: string | null }>(`SELECT id, bucket FROM categories WHERE bucket IS NOT NULL`);
  const map = new Map<string, Bucket>();
  for (const r of rows) if (isBucket(r.bucket)) map.set(r.id, r.bucket);
  return map;
}

export async function getCategoryBucket(db: SQLiteDatabase, categoryId: string): Promise<Bucket | null> {
  const row = await db.getFirstAsync<{ bucket: string | null }>(`SELECT bucket FROM categories WHERE id = ?`, [categoryId]);
  return isBucket(row?.bucket) ? row.bucket : null;
}

/** Sets a category's needs/wants/savings bucket; null goes back to the default. Syncs like any category edit. */
export async function setCategoryBucket(db: SQLiteDatabase, categoryId: string, bucket: Bucket | null): Promise<void> {
  if (bucket !== null && !isBucket(bucket)) throw new Error('Unknown bucket.');
  const result = await db.runAsync(
    `UPDATE categories SET bucket = ?, updated_at = ?, dirty = 1 WHERE id = ? AND bucket IS NOT ?`,
    [bucket, new Date().toISOString(), categoryId, bucket],
  );
  if (result.changes > 0) emitLocalChange();
}

// ---------------------------------------------------------------- multi-year ranges

/** Every calendar year that has at least one transaction, newest first. */
export async function listDataYears(db: SQLiteDatabase): Promise<number[]> {
  const rows = await db.getAllAsync<{ year: string }>(
    `SELECT DISTINCT substr(occurred_on, 1, 4) AS year FROM transactions WHERE deleted_at IS NULL ORDER BY year DESC`,
  );
  return rows.map((r) => Number(r.year)).filter((y) => Number.isFinite(y));
}

/** Income and spending for every month from the first to the last month with data (gaps filled with zeros). */
export async function getAllMonthTotals(db: SQLiteDatabase): Promise<MonthTotals[]> {
  const rows = await db.getAllAsync<{ month: string; kind: TxKind; total: number }>(
    `SELECT ${periodKeySql('occurred_on')} AS month, kind, SUM(amount_minor) AS total FROM transactions
     WHERE deleted_at IS NULL AND kind IN ('income', 'expense') GROUP BY month, kind ORDER BY month`,
  );
  if (rows.length === 0) return [];
  const byMonth = new Map<string, MonthTotals>();
  for (const r of rows) {
    const entry = byMonth.get(r.month) ?? { month: r.month, incomeMinor: 0, expenseMinor: 0 };
    if (r.kind === 'income') entry.incomeMinor = r.total;
    else entry.expenseMinor = r.total;
    byMonth.set(r.month, entry);
  }
  const first = rows[0].month;
  const last = rows[rows.length - 1].month;
  const result: MonthTotals[] = [];
  let [y, m] = first.split('-').map(Number);
  for (let key = first; key <= last; ) {
    result.push(byMonth.get(key) ?? { month: key, incomeMinor: 0, expenseMinor: 0 });
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    key = `${y}-${String(m).padStart(2, '0')}`;
  }
  return result;
}

/** Spending by category in a date range (inclusive), biggest first. Omit the range for all time. */
export async function getCategoryTotals(
  db: SQLiteDatabase,
  range?: { start: IsoDate; end: IsoDate },
): Promise<{ categoryId: string; totalMinor: number; count: number }[]> {
  return db.getAllAsync(
    `SELECT category_id AS categoryId, SUM(amount_minor) AS totalMinor, COUNT(*) AS count FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' ${range ? 'AND occurred_on BETWEEN ? AND ?' : ''}
     GROUP BY category_id ORDER BY totalMinor DESC`,
    range ? [range.start, range.end] : [],
  );
}

/** Income in a date range (inclusive). Omit the range for all time. */
export async function getIncomeTotal(db: SQLiteDatabase, range?: { start: IsoDate; end: IsoDate }): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>(
    `SELECT SUM(amount_minor) AS total FROM transactions WHERE deleted_at IS NULL AND kind = 'income' ${range ? 'AND occurred_on BETWEEN ? AND ?' : ''}`,
    range ? [range.start, range.end] : [],
  );
  return row?.total ?? 0;
}

/** Spending per category per month from `from` to `to` (inclusive months), for trends. */
export async function getMonthlyCategorySpend(
  db: SQLiteDatabase,
  from: MonthKey,
  to: MonthKey,
): Promise<Map<MonthKey, { categoryId: string; totalMinor: number }[]>> {
  const rows = await db.getAllAsync<{ month: string; categoryId: string; totalMinor: number }>(
    `SELECT ${periodKeySql('occurred_on')} AS month, category_id AS categoryId, SUM(amount_minor) AS totalMinor FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?
     GROUP BY month, category_id`,
    [periodRange(from).start, periodRange(to).end],
  );
  const map = new Map<MonthKey, { categoryId: string; totalMinor: number }[]>();
  for (const r of rows) {
    const list = map.get(r.month) ?? [];
    list.push({ categoryId: r.categoryId, totalMinor: r.totalMinor });
    map.set(r.month, list);
  }
  return map;
}
