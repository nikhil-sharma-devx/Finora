import type { SQLiteDatabase } from 'expo-sqlite';

import { daysBetween } from '@/domain/credit-card';
import { addDays, currentPeriod, periodRange, shiftMonth, todayIso } from '@/domain/dates';
import { getMonthSummary } from '@/db/repository';

import { buildHeatmap, burnRate, weekdayWeekend, type PatternExpense } from './patterns';

/** Eight whole weeks for weekday vs weekend, twelve for the heatmap (more weeks, steadier picture). */
export const WEEKDAY_WINDOW_DAYS = 56;
export const HEATMAP_WINDOW_DAYS = 84;
const PREVIOUS_MONTHS = 3;

export async function loadPatterns(db: SQLiteDatabase) {
  const today = todayIso();
  const windowStart = addDays(today, -(HEATMAP_WINDOW_DAYS - 1));
  const rows = await db.getAllAsync<{ occurred_on: string; occurred_time: string | null; amount_minor: number }>(
    `SELECT occurred_on, occurred_time, amount_minor FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?`,
    [windowStart, today],
  );
  const expenses: PatternExpense[] = rows.map((r) => ({ occurredOn: r.occurred_on, occurredTime: r.occurred_time, amountMinor: r.amount_minor }));

  const period = currentPeriod();
  const { start, end } = periodRange(period);
  const [summary, ...previous] = await Promise.all(
    [0, ...Array.from({ length: PREVIOUS_MONTHS }, (_, i) => -(i + 1))].map((delta) => getMonthSummary(db, shiftMonth(period, delta))),
  );

  return {
    weekdayWeekend: weekdayWeekend(expenses, addDays(today, -(WEEKDAY_WINDOW_DAYS - 1)), today),
    heatmap: buildHeatmap(expenses, windowStart, today),
    burnRate: burnRate({
      spentMinor: summary.expenseMinor,
      dayOfPeriod: daysBetween(start, today) + 1,
      daysInPeriod: daysBetween(start, end) + 1,
      previousTotalsMinor: previous.map((p) => p.expenseMinor),
    }),
    hasAnyExpenses: expenses.length > 0 || summary.expenseMinor > 0,
  };
}
