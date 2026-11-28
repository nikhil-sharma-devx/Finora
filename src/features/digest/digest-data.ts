import type { SQLiteDatabase } from 'expo-sqlite';

import { periodOf, periodRange, type IsoDate } from '@/domain/dates';

import type { DigestFigures } from './digest-text';

/** Spending on `date`, in its month so far, and the overall monthly budget. */
export async function loadDigestFigures(db: SQLiteDatabase, date: IsoDate): Promise<DigestFigures> {
  // The whole month, like the budget screen, so "left" matches what the app shows.
  const { start, end } = periodRange(periodOf(date));
  const [day, month, budget] = await Promise.all([
    db.getFirstAsync<{ total: number | null; n: number }>(
      `SELECT SUM(amount_minor) AS total, COUNT(*) AS n FROM transactions WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on = ?`,
      [date],
    ),
    db.getFirstAsync<{ total: number | null }>(
      `SELECT SUM(amount_minor) AS total FROM transactions WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?`,
      [start, end],
    ),
    db.getFirstAsync<{ amount_minor: number }>(`SELECT amount_minor FROM budgets WHERE deleted_at IS NULL AND category_id IS NULL LIMIT 1`),
  ]);
  return {
    spentTodayMinor: day?.total ?? 0,
    expenseCountToday: day?.n ?? 0,
    spentThisMonthMinor: month?.total ?? 0,
    monthlyBudgetMinor: budget?.amount_minor ?? null,
  };
}
