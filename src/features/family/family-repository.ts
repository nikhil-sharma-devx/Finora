import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { listGoals, saveGoal, type Goal } from '@/db/planning-repository';
import { createTransaction, getSetting, listCategories, saveCategory, setSetting } from '@/db/repository';
import type { IsoDate } from '@/domain/dates';

import { fyRange, parseFamilyGoalIds, withGoalId, yearToDate, type FamilyGoalRole } from './family-logic';

export const SENT_HOME_NAME = 'Sent home';
export const FAMILY_GOALS_KEY = 'tool_family_goals';

/** The "Sent home" category's id if it exists (read-only). */
export async function findSentHomeCategoryId(db: SQLiteDatabase): Promise<string | null> {
  return (await listCategories(db)).find((c) => c.kind === 'expense' && c.name.trim().toLowerCase() === SENT_HOME_NAME.toLowerCase())?.id ?? null;
}

/** The "Sent home" expense category, created the first time it is needed. Safe to call any number of times. */
export async function ensureSentHomeCategory(db: SQLiteDatabase): Promise<string> {
  const existing = await findSentHomeCategoryId(db);
  if (existing) return existing;
  try {
    return await saveCategory(db, { name: SENT_HOME_NAME, kind: 'expense', icon: 'heart', color: '#F43F5E' });
  } catch (e) {
    // Another call created it a moment ago.
    const raced = await findSentHomeCategoryId(db);
    if (raced) return raced;
    throw e;
  }
}

export interface SentHomeTotals {
  ytdMinor: number;
  fyMinor: number;
  fyLabel: string;
  count: number;
}

async function sumBetween(db: SQLiteDatabase, categoryId: string, start: IsoDate, end: IsoDate): Promise<{ total: number; count: number }> {
  const row = await db.getFirstAsync<{ total: number | null; n: number }>(
    `SELECT SUM(amount_minor) AS total, COUNT(*) AS n FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND category_id = ? AND occurred_on BETWEEN ? AND ?`,
    [categoryId, start, end],
  );
  return { total: row?.total ?? 0, count: row?.n ?? 0 };
}

/** What you sent home this calendar year and this financial year (only "Sent home" expenses; transfers are not counted). */
export async function sentHomeTotals(db: SQLiteDatabase, today: IsoDate): Promise<SentHomeTotals> {
  const categoryId = await findSentHomeCategoryId(db);
  const fy = fyRange(today);
  if (!categoryId) return { ytdMinor: 0, fyMinor: 0, fyLabel: fy.label, count: 0 };
  const year = yearToDate(today);
  const [ytd, fyTotal] = await Promise.all([sumBetween(db, categoryId, year.start, year.end), sumBetween(db, categoryId, fy.start, today)]);
  return { ytdMinor: ytd.total, fyMinor: fyTotal.total, fyLabel: fy.label, count: ytd.count };
}

export interface SentHomeEntry {
  id: string;
  amountMinor: number;
  note: string;
  occurredOn: IsoDate;
}

export async function recentSentHome(db: SQLiteDatabase, limit = 5): Promise<SentHomeEntry[]> {
  const categoryId = await findSentHomeCategoryId(db);
  if (!categoryId) return [];
  const rows = await db.getAllAsync<{ id: string; amount_minor: number; note: string; occurred_on: string }>(
    `SELECT id, amount_minor, note, occurred_on FROM transactions
     WHERE deleted_at IS NULL AND kind = 'expense' AND category_id = ?
     ORDER BY occurred_on DESC, COALESCE(occurred_time, '') DESC, created_at DESC LIMIT ?`,
    [categoryId, limit],
  );
  return rows.map((r) => ({ id: r.id, amountMinor: r.amount_minor, note: r.note, occurredOn: r.occurred_on }));
}

/** One-tap "Sent home": an expense in the Sent home category, stamped with the current IST time. */
export async function addSentHome(db: SQLiteDatabase, input: { amountMinor: number; accountId: string | null; note: string; occurredOn: IsoDate }): Promise<string> {
  const categoryId = await ensureSentHomeCategory(db);
  return createTransaction(db, {
    kind: 'expense',
    amountMinor: input.amountMinor,
    categoryId,
    accountId: input.accountId,
    toAccountId: null,
    note: input.note.trim(),
    occurredOn: input.occurredOn,
  });
}

export interface FamilyGoals {
  hometown: Goal[];
  parents: Goal[];
}

/** The goals created from this tool, kept apart from the ones made in the Goals tab. */
export async function loadFamilyGoals(db: SQLiteDatabase): Promise<FamilyGoals> {
  const [ids, goals] = await Promise.all([getSetting(db, FAMILY_GOALS_KEY).then(parseFamilyGoalIds), listGoals(db)]);
  return {
    hometown: goals.filter((g) => ids.hometown.includes(g.id)),
    parents: goals.filter((g) => ids.parents.includes(g.id)),
  };
}

export async function createFamilyGoal(db: SQLiteDatabase, role: FamilyGoalRole, input: Omit<Goal, 'id'>): Promise<string> {
  const id = await saveGoal(db, input);
  const ids = withGoalId(parseFamilyGoalIds(await getSetting(db, FAMILY_GOALS_KEY)), role, id);
  await setSetting(db, FAMILY_GOALS_KEY, JSON.stringify(ids));
  emitLocalChange();
  return id;
}
