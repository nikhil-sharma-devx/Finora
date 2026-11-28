import type { SQLiteDatabase } from 'expo-sqlite';

import { listAccounts } from '@/db/accounts-repository';
import { listEmis } from '@/db/emi-repository';
import { listRecurring, type RecurringRule } from '@/db/planning-repository';
import { getMonthSummary } from '@/db/repository';
import { currentPeriod, shiftMonth, type IsoDate } from '@/domain/dates';
import { emiProgress, type CardEmi } from '@/domain/emi';
import type { MonthlyPicture } from '@/domain/pay-options';
import { monthlyEquivalentMinor } from '@/domain/recurrence';

export interface MonthlyPictureDetail extends MonthlyPicture {
  rules: RecurringRule[];
  emis: CardEmi[];
  /** Card EMI instalments a month, part of the fixed costs. */
  cardEmisMonthlyMinor: number;
}

/**
 * A month's money in broad strokes: fixed costs (recurring spending such as rent, bills, SIPs and loan EMIs,
 * plus card EMIs still running) and typical income (the recurring salary, or the last three months' average
 * when that is higher). Used by "Can I afford it?" and the salary plan.
 */
export async function loadMonthlyPicture(db: SQLiteDatabase, today: IsoDate): Promise<MonthlyPictureDetail> {
  const [rules, emis, accounts, ...history] = await Promise.all([
    listRecurring(db),
    listEmis(db),
    listAccounts(db, today),
    ...[1, 2, 3].map((i) => getMonthSummary(db, shiftMonth(currentPeriod(), -i))),
  ]);
  const statementDayOf = new Map(accounts.map((a) => [a.id, a.statementDay]));
  const recurringOut = rules
    .filter((r) => r.kind === 'expense' && r.nextDue !== null)
    .reduce((sum, r) => sum + monthlyEquivalentMinor(r.amountMinor, r.frequency), 0);
  const cardEmisMonthlyMinor = emis.reduce((sum, e) => {
    const day = statementDayOf.get(e.accountId);
    if (!day) return sum;
    const p = emiProgress(e, day, today);
    return p.completed ? sum : sum + p.monthlyMinor;
  }, 0);
  const recurringIn = rules
    .filter((r) => r.kind === 'income' && r.nextDue !== null)
    .reduce((sum, r) => sum + monthlyEquivalentMinor(r.amountMinor, r.frequency), 0);
  const withIncome = history.filter((h) => h.incomeMinor > 0);
  const recordedIn = withIncome.length ? Math.round(withIncome.reduce((sum, h) => sum + h.incomeMinor, 0) / withIncome.length) : 0;
  return {
    fixedCostsMinor: recurringOut + cardEmisMonthlyMinor,
    incomeMinor: Math.max(recurringIn, recordedIn),
    rules,
    emis,
    cardEmisMonthlyMinor,
  };
}
