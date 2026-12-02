import type { SQLiteDatabase } from 'expo-sqlite';

import { getLatestCardBill, listAccounts } from '@/db/accounts-repository';
import { listRecurring, loanInstalmentAmounts, upcomingOccurrences } from '@/db/planning-repository';
import { isCreditCard } from '@/domain/accounts';
import { getPeriodStartDay, todayIso } from '@/domain/dates';

import { inHand, lastDayBeforeSalary, nextSalaryDate, type InHand } from './in-hand';

/** The countdown from the database, or null when there is no bank, cash or wallet account to count money in. */
export async function loadInHand(db: SQLiteDatabase): Promise<InHand | null> {
  const today = todayIso();
  const startDay = getPeriodStartDay();
  const accounts = await listAccounts(db, today, { archived: 'exclude' });
  const liquid = accounts.filter((a) => !isCreditCard(a));
  if (liquid.length === 0) return null;

  const until = lastDayBeforeSalary(nextSalaryDate(today, startDay));
  const [rules, amountFor] = await Promise.all([listRecurring(db), loanInstalmentAmounts(db, today)]);
  const upcomingSpendMinor = upcomingOccurrences(
    // Expenses and transfers such as SIPs: the same commitments the Plan page and Home count as fixed costs.
    rules.filter((r) => r.kind !== 'income'),
    today,
    until,
    amountFor,
  ).reduce((sum, item) => sum + item.amountMinor, 0);

  const bills = await Promise.all(accounts.filter(isCreditCard).map((card) => getLatestCardBill(db, card, today)));
  const cardDuesMinor = bills
    .filter((b) => b !== null && ['unpaid', 'partially_paid', 'overdue'].includes(b.status) && b.dueDate <= until)
    .reduce((sum, b) => sum + Math.max((b?.totalDueMinor ?? 0) - (b?.paidMinor ?? 0), 0), 0);

  return inHand({
    liquidMinor: liquid.reduce((sum, a) => sum + a.balanceMinor, 0),
    upcomingSpendMinor,
    cardDuesMinor,
    today,
    startDay,
  });
}
