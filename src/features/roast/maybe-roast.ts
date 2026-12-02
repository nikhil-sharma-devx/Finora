import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';
import { addDays, todayIso, type IsoDate } from '@/domain/dates';
import { getFlavour } from '@/features/ai/flavour';

import { loadRoastSettings, ROAST_KEYS } from './roast-settings';

const FOOD_DELIVERY = /swiggy|zomato|blinkit|zepto|instamart|eatsure|dominos?|pizza hut|mcdonald|kfc|burger king/i;
/** A tease is only fair from the third delivery order of the week. */
export const ROAST_FROM_ORDERS = 3;

/** The Monday of the week (Mon-Sun) that `date` is in. */
export function weekStart(date: IsoDate): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

export function countFoodOrders(notes: readonly string[]): number {
  return notes.filter((note) => FOOD_DELIVERY.test(note)).length;
}

/**
 * A friendly tease to show after saving an expense, or null. Only when roast mode is on, this week has at
 * least three delivery orders, and nothing was teased today (once a day is plenty).
 */
export async function maybeRoast(db: SQLiteDatabase): Promise<string | null> {
  const settings = await loadRoastSettings(db);
  if (!settings.roast) return null;
  const today = todayIso();
  if ((await getSetting(db, ROAST_KEYS.lastRoastDay)) === today) return null;
  const rows = await db.getAllAsync<{ note: string }>(
    `SELECT note FROM transactions WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?`,
    [weekStart(today), today],
  );
  const orders = countFoodOrders(rows.map((r) => r.note));
  if (orders < ROAST_FROM_ORDERS) return null;
  await setSetting(db, ROAST_KEYS.lastRoastDay, today);
  return getFlavour({ kind: 'roast', language: settings.language, facts: { foodOrders: orders } });
}
