import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting } from '@/db/repository';
import { setPeriodStartDay } from '@/domain/dates';

export const MONTH_START_DAY_KEY = 'month_start_day';

/**
 * Applies the stored "month starts on" day. The app does this at startup (settings context); background
 * work that runs without the app (daily summary, widget) calls this first so its "this month" matches.
 */
export async function loadPeriodStartDay(db: SQLiteDatabase): Promise<void> {
  setPeriodStartDay(Number((await getSetting(db, MONTH_START_DAY_KEY)) ?? 1));
}
