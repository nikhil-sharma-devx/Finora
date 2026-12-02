import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { deleteRecurring, saveRecurring } from '@/db/planning-repository';
import { getSetting, listCategories, setSetting } from '@/db/repository';
import { saveSplit } from '@/db/splits-repository';
import { OTHER_EXPENSE_ID } from '@/domain/categories';
import { todayIso, type MonthKey } from '@/domain/dates';

import { monthSplitInput, parseArrangement, parseUpiMap, reminderRuleInput, validateArrangement, type RentArrangement } from './rent-split';

export const FLATMATES_KEY = 'tool_flatmates';
export const FLATMATE_UPI_KEY = 'tool_flatmate_upi';
const RENT_CATEGORY_ID = 'cat_rent';

export async function loadArrangement(db: SQLiteDatabase): Promise<RentArrangement | null> {
  return parseArrangement(await getSetting(db, FLATMATES_KEY));
}

async function writeArrangement(db: SQLiteDatabase, a: RentArrangement | null): Promise<void> {
  await setSetting(db, FLATMATES_KEY, a ? JSON.stringify(a) : '');
  emitLocalChange();
}

export async function loadUpiMap(db: SQLiteDatabase): Promise<Record<string, string>> {
  return parseUpiMap(await getSetting(db, FLATMATE_UPI_KEY));
}

export async function saveFlatmateUpi(db: SQLiteDatabase, personId: string, vpa: string): Promise<void> {
  const map = await loadUpiMap(db);
  if (vpa.trim() === '') delete map[personId];
  else map[personId] = vpa.trim();
  await setSetting(db, FLATMATE_UPI_KEY, JSON.stringify(map));
  emitLocalChange();
}

/** Rent category if the user still has it, else "Other". */
async function rentCategoryId(db: SQLiteDatabase): Promise<string> {
  const categories = await listCategories(db);
  return categories.some((c) => c.id === RENT_CATEGORY_ID && c.kind === 'expense') ? RENT_CATEGORY_ID : OTHER_EXPENSE_ID;
}

/**
 * Saves the arrangement. When you pay the landlord, a monthly reminder for your share is created (or updated);
 * when a flatmate pays, any earlier reminder is removed so your share is only counted by the split.
 */
export async function setupArrangement(db: SQLiteDatabase, input: RentArrangement, today = todayIso()): Promise<RentArrangement> {
  const problem = validateArrangement(input);
  if (problem) throw new Error(problem);
  let ruleId = input.ruleId;
  if (input.paidBy === 'me' && input.myShareMinor > 0) {
    ruleId = await saveRecurring(db, reminderRuleInput(input, await rentCategoryId(db), today), ruleId ?? undefined);
  } else if (ruleId) {
    await deleteRecurring(db, ruleId);
    ruleId = null;
  }
  const saved = { ...input, ruleId };
  await writeArrangement(db, saved);
  return saved;
}

export class AlreadyLoggedError extends Error {}

/** Logs one month's shared expense through the existing splits, so who-owes-whom updates everywhere. */
export async function logMonth(db: SQLiteDatabase, month: MonthKey, today = todayIso()): Promise<string> {
  const a = await loadArrangement(db);
  if (!a) throw new Error('Set up your shared rent first.');
  if (a.logged[month]) throw new AlreadyLoggedError('This month is already logged.');
  const splitId = await saveSplit(db, monthSplitInput(a, month, await rentCategoryId(db), today));
  await writeArrangement(db, { ...a, logged: { ...a.logged, [month]: splitId } });
  return splitId;
}

/** Stops the arrangement and its reminder. Past splits and balances stay in the history. */
export async function removeArrangement(db: SQLiteDatabase): Promise<void> {
  const a = await loadArrangement(db);
  if (a?.ruleId) await deleteRecurring(db, a.ruleId);
  await writeArrangement(db, null);
}
