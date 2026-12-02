/**
 * Everything that happens right after a NEW transaction is saved, the same on every path (the full form,
 * quick cash, repeat last): the haptic, the streak milestone, and the roast. One place, so the paths cannot
 * drift apart.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import type { CurrencyCode } from '@/domain/money';
import type { TxKind } from '@/domain/types';
import { checkBudgetAlerts } from '@/features/budgets/budget-alerts';
import { maybeRoast } from '@/features/roast/maybe-roast';
import { celebrateIfMilestone } from '@/features/streak/streak';
import { checkFoodCapNudge } from '@/features/weekly-caps/cap-alerts';

import { getBigSpendThresholdMinor, notifyAmountSaved } from './big-spend';

export interface AfterSave {
  /** A streak milestone this save unlocked (7, 30, ...), or null. */
  milestone: number | null;
  /** A friendly tease to show instead of the plain confirmation, or null. */
  roast: string | null;
}

/** Never throws: feedback is a nicety and must not turn a saved transaction into an error. */
export async function afterSave(db: SQLiteDatabase, saved: { amountMinor: number; kind: TxKind; currency: CurrencyCode }): Promise<AfterSave> {
  const result: AfterSave = { milestone: null, roast: null };
  try {
    notifyAmountSaved(saved.amountMinor, await getBigSpendThresholdMinor(db));
    result.milestone = await celebrateIfMilestone(db);
    if (saved.kind === 'expense') {
      await checkBudgetAlerts(db, saved.currency);
      await checkFoodCapNudge(db, saved.currency);
      result.roast = await maybeRoast(db);
    }
  } catch (e) {
    console.warn('Post-save feedback failed', e);
  }
  return result;
}

/** The toast text for a save: the roast if there is one, else the confirmation, with the streak milestone appended. */
export function saveMessage(confirmation: string, after: AfterSave): string {
  const base = after.roast ?? confirmation;
  return after.milestone ? `${base} · ${after.milestone}-day streak!` : base;
}
