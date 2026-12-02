/**
 * Payday ritual: a short checklist for the day the salary lands. Progress is kept per money period (the
 * month that starts on the salary day), so a new salary starts a fresh checklist.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import { currentPeriod, periodRange, todayIso, type MonthKey } from '@/domain/dates';
import type { FlavourLanguage } from '@/features/ai/flavour';

export type PaydayStepId = 'rent' | 'sip' | 'budget' | 'rest';

export interface PaydayStep {
  id: PaydayStepId;
  title: string;
  detail: string;
  action: string;
  /** Where the button goes; `params` are route params, `tab` means the route is a tab (navigate, not push). */
  route: { pathname: string; params?: Record<string, string>; tab?: boolean };
}

export const PAYDAY_STEPS: readonly PaydayStep[] = [
  { id: 'rent', title: 'Pay rent and fixed bills', detail: 'Rent, EMIs and anything due this month, before they can be spent on something else.', action: 'Record rent', route: { pathname: '/transaction', params: { note: 'Rent' } } },
  { id: 'sip', title: 'Move your SIP and savings', detail: 'Pay yourself first. Money you can no longer see is money you will not spend.', action: 'Record savings', route: { pathname: '/transaction', params: { note: 'SIP' } } },
  { id: 'budget', title: 'Set this month’s budget', detail: 'Decide now, while you feel generous towards future you.', action: 'Open budgets', route: { pathname: '/budgets', tab: true } },
  { id: 'rest', title: 'Leave the rest in your spending account', detail: 'What is left is yours to spend, guilt-free. Keep it in one account so it is easy to track.', action: 'Open accounts', route: { pathname: '/accounts', tab: true } },
];

const STEP_IDS = new Set<string>(PAYDAY_STEPS.map((s) => s.id));

export const paydayKey = (period: MonthKey): string => `tool_payday_${period}`;
export const PAYDAY_LANGUAGE_KEY = 'tool_payday_lang';

/** The saved list of finished steps; unknown ids and repeats are dropped. */
export function parseProgress(raw: string | null): PaydayStepId[] {
  try {
    const value: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(value)) return [];
    return PAYDAY_STEPS.map((s) => s.id).filter((id) => value.includes(id));
  } catch {
    return [];
  }
}

export async function loadPaydayProgress(db: SQLiteDatabase, period: MonthKey = currentPeriod()): Promise<PaydayStepId[]> {
  return parseProgress(await getSetting(db, paydayKey(period)));
}

/** Ticks or unticks a step. Returns the new list of finished steps. */
export async function togglePaydayStep(db: SQLiteDatabase, step: PaydayStepId, period: MonthKey = currentPeriod()): Promise<PaydayStepId[]> {
  if (!STEP_IDS.has(step)) throw new Error('Unknown step.');
  const done = new Set(await loadPaydayProgress(db, period));
  if (done.has(step)) done.delete(step);
  else done.add(step);
  const next = PAYDAY_STEPS.map((s) => s.id).filter((id) => done.has(id));
  await setSetting(db, paydayKey(period), JSON.stringify(next));
  emitLocalChange();
  return next;
}

export function parseLanguage(raw: string | null): FlavourLanguage {
  return raw === 'en' || raw === 'hi' || raw === 'hinglish' ? raw : 'hinglish';
}

/**
 * Whether it is payday: today is the first day of the money period (the salary day set in Settings; the 1st
 * when none is set), or a Salary income was logged today.
 */
export async function isPaydayToday(db: SQLiteDatabase): Promise<boolean> {
  const today = todayIso();
  if (periodRange(currentPeriod()).start === today) return true;
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions WHERE deleted_at IS NULL AND kind = 'income' AND category_id = 'cat_salary' AND occurred_on = ?`,
    [today],
  );
  return (row?.n ?? 0) > 0;
}
