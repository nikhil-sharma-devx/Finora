import type { SQLiteDatabase } from 'expo-sqlite';

import { listAccounts } from '@/db/accounts-repository';
import { listEmis } from '@/db/emi-repository';
import { listRecurring, loanInstalmentAmounts, type RecurringRule } from '@/db/planning-repository';
import { getMonthSummary } from '@/db/repository';
import { addDays, currentPeriod, monthOf, monthRange, periodRange, shiftMonth, type IsoDate, type MonthKey } from '@/domain/dates';
import { emiProgress, emiSchedule, feeForInstalment, type CardEmi } from '@/domain/emi';
import type { MonthlyPicture } from '@/domain/pay-options';
import { monthlyEquivalentMinor, occurrencesBetween } from '@/domain/recurrence';

export interface MonthlyPictureDetail extends MonthlyPicture {
  rules: RecurringRule[];
  emis: CardEmi[];
  /** Card EMI instalments a month, part of the fixed costs. */
  cardEmisMonthlyMinor: number;
}

/** How many months of fixed-cost projection to build ahead of today. */
const PROJECTION_MONTHS = 24;

/**
 * A month's money in broad strokes: fixed costs (recurring spending such as rent, bills, SIPs and loan EMIs,
 * plus card EMIs still running) and typical income (the recurring salary, or the last three months' average
 * when that is higher). Used by "Can I afford it?" and the salary plan.
 */
export async function loadMonthlyPicture(db: SQLiteDatabase, today: IsoDate): Promise<MonthlyPictureDetail> {
  const [rules, amountFor, emis, accounts, ...history] = await Promise.all([
    listRecurring(db),
    loanInstalmentAmounts(db, today),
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

  const expenseRules = rules.filter((r) => r.kind === 'expense' && r.nextDue !== null);
  // What falls due in a calendar month from `fromDay` on: recurring expenses (loan EMIs follow their real schedule,
  // with processing fee and changed instalments) plus card EMI instalments whose statement lands in it, fee included.
  const fixedFrom = (monthKey: MonthKey, fromDay: IsoDate, endDay?: IsoDate): number => {
    const range = { start: monthRange(monthKey).start, end: endDay ?? monthRange(monthKey).end };
    let total = 0;
    for (const rule of expenseRules) {
      for (const date of occurrencesBetween(rule.anchorDate, rule.frequency, fromDay, range.end, rule.endDate, 60)) total += amountFor(rule, date);
    }
    const cutoff = addDays(fromDay, -1);
    for (const emi of emis) {
      const day = statementDayOf.get(emi.accountId);
      if (!day) continue;
      for (const row of emiSchedule(emi, day)) {
        if (row.billDate <= cutoff) continue;
        if (row.billDate > range.end) break;
        total += row.emiMinor + feeForInstalment(emi, row.number);
      }
    }
    return total;
  };
  const fixedByMonth: { monthKey: MonthKey; fixedMinor: number }[] = [];
  for (let k = 0; k < PROJECTION_MONTHS; k++) {
    const monthKey = shiftMonth(monthOf(today), k);
    const start = monthRange(monthKey).start;
    fixedByMonth.push({ monthKey, fixedMinor: fixedFrom(monthKey, k === 0 && today > start ? today : start) });
  }
  // This money month's whole fixed bill, paid part included (for the salary plan). The money month may start after the 1st.
  const period = periodRange(currentPeriod());
  const thisMonthFixedMinor = fixedFrom(monthOf(today), period.start, period.end);

  return {
    fixedCostsMinor: thisMonthFixedMinor || recurringOut + cardEmisMonthlyMinor,
    incomeMinor: Math.max(recurringIn, recordedIn),
    fixedByMonth,
    rules,
    emis,
    cardEmisMonthlyMinor,
  };
}
