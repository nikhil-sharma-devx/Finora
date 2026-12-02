import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import type { IsoDate } from '@/domain/dates';

import { dedupeKeywords, parseFoodCap, weekRange, type FoodCap } from './food-cap';

export const FOOD_CAP_KEY = 'tool_food_cap';

export async function loadFoodCap(db: SQLiteDatabase): Promise<FoodCap | null> {
  return parseFoodCap(await getSetting(db, FOOD_CAP_KEY));
}

export async function saveFoodCap(db: SQLiteDatabase, cap: FoodCap): Promise<void> {
  if (!Number.isSafeInteger(cap.capMinor) || cap.capMinor <= 0) throw new Error('Enter a weekly limit greater than zero.');
  const keywords = dedupeKeywords(cap.keywords);
  if (keywords.length === 0) throw new Error('Add at least one app or word to look for, e.g. Swiggy.');
  await setSetting(db, FOOD_CAP_KEY, JSON.stringify({ capMinor: cap.capMinor, keywords }));
  emitLocalChange();
}

export async function clearFoodCap(db: SQLiteDatabase): Promise<void> {
  await setSetting(db, FOOD_CAP_KEY, '');
  emitLocalChange();
}

export interface FoodOrder {
  id: string;
  note: string;
  amountMinor: number;
  occurredOn: IsoDate;
  occurredTime: string | null;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Expenses in a date range whose note contains one of the keywords (SQLite LIKE ignores case for ASCII). */
export async function foodOrdersBetween(db: SQLiteDatabase, start: IsoDate, end: IsoDate, keywords: readonly string[]): Promise<FoodOrder[]> {
  if (keywords.length === 0) return [];
  const rows = await db.getAllAsync<{ id: string; note: string; amount_minor: number; occurred_on: string; occurred_time: string | null }>(
    `SELECT id, note, amount_minor, occurred_on, occurred_time FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on BETWEEN ? AND ?
       AND (${keywords.map(() => `note LIKE ? ESCAPE '\\'`).join(' OR ')})
     ORDER BY occurred_on DESC, COALESCE(occurred_time, '') DESC, created_at DESC`,
    [start, end, ...keywords.map((k) => `%${escapeLike(k)}%`)],
  );
  return rows.map((r) => ({ id: r.id, note: r.note, amountMinor: r.amount_minor, occurredOn: r.occurred_on, occurredTime: r.occurred_time }));
}

export interface WeekStatus {
  cap: FoodCap;
  start: IsoDate;
  end: IsoDate;
  spentMinor: number;
  orders: FoodOrder[];
  /** spent / cap; 1 means the cap is reached. */
  ratio: number;
}

/** This week's food delivery spending against the cap, or null when no cap is set. */
export async function weekStatus(db: SQLiteDatabase, today: IsoDate): Promise<WeekStatus | null> {
  const cap = await loadFoodCap(db);
  if (!cap) return null;
  const { start, end } = weekRange(today);
  const orders = await foodOrdersBetween(db, start, end, cap.keywords);
  const spentMinor = orders.reduce((s, o) => s + o.amountMinor, 0);
  return { cap, start, end, spentMinor, orders, ratio: spentMinor / cap.capMinor };
}
