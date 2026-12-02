/**
 * "No-spend day streak": consecutive days with no expense, counting back from today.
 *
 * Choices, so the number is honest:
 * - Today counts while no expense has been logged yet (it can still be broken before the day ends). The
 *   moment an expense is logged today, the streak is 0 and starts again from the next day.
 * - Days before the first transaction ever logged are not counted, so a new user does not start with a long
 *   streak made of days the app did not exist for.
 * - Only expenses break a streak. Income and transfers between your own accounts do not.
 * - A day with nothing logged at all counts as no-spend, so the number is only as good as the logging.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, todayIso, type IsoDate } from '@/domain/dates';

/** Looking back further than this is pointless and keeps the query small. */
const MAX_DAYS = 400;

export function noSpendStreak(expenseDays: ReadonlySet<IsoDate>, firstDay: IsoDate | null, today: IsoDate): number {
  if (firstDay === null || firstDay > today) return 0;
  let count = 0;
  let day = today;
  while (count < MAX_DAYS && day >= firstDay && !expenseDays.has(day)) {
    count += 1;
    day = addDays(day, -1);
  }
  return count;
}

export async function computeNoSpendStreak(db: SQLiteDatabase, today: IsoDate = todayIso()): Promise<number> {
  const [first, days] = await Promise.all([
    db.getFirstAsync<{ first: string | null }>(`SELECT MIN(occurred_on) AS first FROM transactions WHERE deleted_at IS NULL`),
    db.getAllAsync<{ day: string }>(
      `SELECT DISTINCT occurred_on AS day FROM transactions
       WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on <= ? ORDER BY occurred_on DESC LIMIT ?`,
      [today, MAX_DAYS],
    ),
  ]);
  return noSpendStreak(new Set(days.map((d) => d.day)), first?.first ?? null, today);
}
