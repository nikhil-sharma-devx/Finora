/**
 * Life goals for the first years of earning: presets (bike, phone, laptop, escape fund, higher studies) that
 * become ordinary goals in the existing goals table. Plans here are plain savings: no investment returns are
 * assumed, so a goal saved in a SIP would need less per month than shown.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { saveGoal } from '@/db/planning-repository';
import { getMonthSummary } from '@/db/repository';
import { daysBetween } from '@/domain/credit-card';
import { addDays, currentPeriod, shiftMonth, type IsoDate } from '@/domain/dates';
import type { IconName } from '@/ui/icon';

export type GoalPresetId = 'bike' | 'phone' | 'laptop' | 'escape' | 'study';

export interface GoalPreset {
  id: GoalPresetId;
  label: string;
  /** The goal's default name; the user can change it ("iPhone", "Royal Enfield"). */
  goalName: string;
  hint: string;
  icon: IconName;
  color: string;
}

export const GOAL_PRESETS: readonly GoalPreset[] = [
  { id: 'bike', label: 'Bike', goalName: 'Bike', hint: 'How long until the keys are yours', icon: 'bike', color: '#C2410C' },
  { id: 'phone', label: 'Phone', goalName: 'New phone', hint: 'Count down to the upgrade', icon: 'smartphone', color: '#2563EB' },
  { id: 'laptop', label: 'Laptop', goalName: 'Laptop', hint: 'Work or study machine', icon: 'laptop', color: '#7C3AED' },
  { id: 'escape', label: 'Escape fund', goalName: 'Escape fund', hint: '6 months of expenses, so you can walk away from a bad job without panic', icon: 'shield', color: '#0F766E' },
  { id: 'study', label: 'Higher studies', goalName: 'Higher studies', hint: 'MBA or masters abroad, 15 to 40 lakh', icon: 'graduation-cap', color: '#15803D' },
];

/** 15, 25 and 40 lakh, in paise. */
export const STUDY_TARGETS_MINOR: readonly number[] = [150_000_000, 250_000_000, 400_000_000];
export const STUDY_YEARS = [2, 3, 5] as const;
/** Months of expenses an escape fund should cover. */
export const ESCAPE_MONTHS = 6;
const MAX_MONTHS = 600;

/** Whole months needed to reach the target saving `monthlyMinor` a month; 0 when already there, null when no monthly saving. */
export function monthsToGoal(targetMinor: number, savedMinor: number, monthlyMinor: number): number | null {
  const remaining = targetMinor - savedMinor;
  if (remaining <= 0) return 0;
  if (!(monthlyMinor > 0)) return null;
  return Math.ceil(remaining / monthlyMinor);
}

/** What to save each month to reach the target in `months` months. */
export function monthlyNeeded(targetMinor: number, savedMinor: number, months: number): number {
  const remaining = targetMinor - savedMinor;
  if (remaining <= 0 || months <= 0) return 0;
  return Math.ceil(remaining / months);
}

/** "4 months to iPhone", "1 month to Bike", "Bike: reached". */
export function countdownLabel(goalName: string, months: number | null): string {
  if (months === null) return `Set a monthly saving for ${goalName}`;
  if (months === 0) return `${goalName}: reached`;
  return `${months} ${months === 1 ? 'month' : 'months'} to ${goalName}`;
}

/** Months left until a date, rounded up (0 on or after the date). */
export function monthsUntil(today: IsoDate, targetDate: IsoDate): number {
  const days = daysBetween(today, targetDate);
  return days <= 0 ? 0 : Math.ceil(days / 30.4375);
}

/** The date `months` months from today, counted as 30.4375 days a month, rounded down so `monthsUntil` gives the same months back. */
export function dateAfterMonths(today: IsoDate, months: number): IsoDate {
  return addDays(today, Math.floor(months * 30.4375));
}

/** Average of the months that had spending; null when there is none yet. */
export function averageMonthlyExpense(monthTotalsMinor: readonly number[]): number | null {
  const used = monthTotalsMinor.filter((n) => n > 0);
  if (used.length === 0) return null;
  return Math.round(used.reduce((a, b) => a + b, 0) / used.length);
}

export const escapeFundTarget = (averageExpenseMinor: number): number => ESCAPE_MONTHS * averageExpenseMinor;

/** Average monthly spending over the last three finished money months. */
export async function loadAverageMonthlyExpense(db: SQLiteDatabase): Promise<number | null> {
  const months = [1, 2, 3].map((back) => shiftMonth(currentPeriod(), -back));
  const totals = await Promise.all(months.map(async (m) => (await getMonthSummary(db, m)).expenseMinor));
  return averageMonthlyExpense(totals);
}

/** A study goal: monthly saving to reach the target in `years` years. */
export function studyPlan(targetMinor: number, savedMinor: number, years: number): { months: number; monthlyMinor: number } {
  const months = Math.round(years * 12);
  return { months, monthlyMinor: monthlyNeeded(targetMinor, savedMinor, months) };
}

export interface NewPresetGoal {
  name: string;
  preset: GoalPreset;
  targetMinor: number;
  savedMinor: number;
  /** What the user will put away each month. */
  monthlyMinor: number;
}

/** Creates the goal with a target date worked out from the monthly saving. Returns the goal id. */
export async function createPresetGoal(db: SQLiteDatabase, input: NewPresetGoal, today: IsoDate): Promise<string> {
  if (!Number.isSafeInteger(input.targetMinor) || input.targetMinor <= 0) throw new Error('Enter a target amount.');
  const months = monthsToGoal(input.targetMinor, input.savedMinor, input.monthlyMinor);
  if (months === null) throw new Error('Enter how much you can save each month.');
  if (months > MAX_MONTHS) throw new Error('That would take over 50 years. Raise the monthly saving or lower the target.');
  return saveGoal(db, {
    name: input.name.trim() || input.preset.goalName,
    icon: input.preset.icon,
    color: input.preset.color,
    targetMinor: input.targetMinor,
    targetDate: months === 0 ? null : dateAfterMonths(today, months),
    savedMinor: input.savedMinor,
  });
}
