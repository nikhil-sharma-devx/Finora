import { getLatestCardBill, listAccounts, type CardBill } from '@/db/accounts-repository';
import { getCategoryBuckets } from '@/db/insights-repository';
import { listLoans, listRecurring, loanInstalmentAmounts, upcomingOccurrences, type UpcomingItem } from '@/db/planning-repository';
import { getMonthSummary, listCategories, listTransactions, type MonthSummary } from '@/db/repository';
import { isCreditCard } from '@/domain/accounts';
import { bucketSplit, type BucketSplit } from '@/domain/buckets';
import { daysBetween } from '@/domain/credit-card';
import { addDays, currentPeriod, periodRange, shiftMonth, todayIso, type MonthKey } from '@/domain/dates';
import { buildInsights, countNoSpendDays, monthEndForecast, type Insight } from '@/domain/insights';
import type { AccountWithBalance, Category, Transaction } from '@/domain/types';
import { useLiveQuery } from '@/lib/use-live-query';

export interface HomeData {
  summary: MonthSummary;
  previous: MonthSummary;
  recent: Transaction[];
  categories: Map<string, Category>;
  accounts: AccountWithBalance[];
  accountsById: Map<string, AccountWithBalance>;
  loanDebtMinor: number;
  /** Unpaid credit card bills, soonest due first. */
  billsToPay: { card: AccountWithBalance; bill: CardBill }[];
  /** Reminders due in the next week (and overdue ones). Current month only. */
  upcoming: UpcomingItem[];
  insights: Insight[];
  /** Expected cash in bank, cash and wallets at the end of the month, or null when it can't be estimated. */
  forecastMinor: number | null;
  /** This month's needs / wants / savings split, for the 50/30/20 card. */
  buckets: BucketSplit;
}

const RECENT = 6;
const HISTORY_MONTHS = 3;

export function useHomeData(month: MonthKey) {
  return useLiveQuery<HomeData>(
    async (db) => {
      const today = todayIso();
      const isCurrent = month === currentPeriod();
      const [loans, summary, monthTx, categories, accounts, rules, bucketOverrides, ...history] = await Promise.all([
        listLoans(db, today),
        getMonthSummary(db, month),
        listTransactions(db, periodRange(month)),
        listCategories(db, { includeArchived: true }),
        listAccounts(db, today),
        listRecurring(db),
        getCategoryBuckets(db),
        ...Array.from({ length: HISTORY_MONTHS }, (_, i) => getMonthSummary(db, shiftMonth(month, -(i + 1)))),
      ]);
      const cards = accounts.filter(isCreditCard);
      const bills = await Promise.all(cards.map(async (card) => ({ card, bill: await getLatestCardBill(db, card, today) })));
      const billsToPay = bills
        .filter((b): b is { card: AccountWithBalance; bill: CardBill } => b.bill !== null && ['unpaid', 'partially_paid', 'overdue'].includes(b.bill.status))
        .sort((a, b) => a.bill.dueDate.localeCompare(b.bill.dueDate));

      const { start, end } = periodRange(month);
      // Days into the money month (it may start after the 1st) and how many it has.
      const dayOfMonth = daysBetween(start, isCurrent ? today : end) + 1;
      const insights = buildInsights({
        thisMonth: summary.byCategory,
        previousMonths: history.map((h) => h.byCategory),
        spentMinor: summary.expenseMinor,
        previousTotalsMinor: history.map((h) => h.expenseMinor),
        dayOfMonth,
        daysInMonth: daysBetween(start, end) + 1,
        noSpendDays: countNoSpendDays(monthTx.filter((t) => t.kind === 'expense').map((t) => t.occurredOn), start, isCurrent ? today : end),
      });

      // Loan reminders follow any instalment amounts the user changed.
      const amountFor = await loanInstalmentAmounts(db, today);
      let forecastMinor: number | null = null;
      if (isCurrent && accounts.some((a) => !isCreditCard(a))) {
        const remaining = upcomingOccurrences(rules, today, end, amountFor).filter(
          // Reminders due today or overdue have not left the balance yet.
          (u) => u.date > today || (u.rule.mode === 'remind' && (u.overdue || u.date === today)),
        );
        forecastMinor = monthEndForecast({
          liquidMinor: accounts.filter((a) => !isCreditCard(a)).reduce((s, a) => s + a.balanceMinor, 0),
          upcomingIncomeMinor: remaining.filter((u) => u.rule.kind === 'income').reduce((s, u) => s + u.amountMinor, 0),
          upcomingSpendMinor: remaining.filter((u) => u.rule.kind === 'expense').reduce((s, u) => s + u.amountMinor, 0),
          cardDuesMinor: billsToPay.filter((b) => b.bill.dueDate <= end).reduce((s, b) => s + Math.max(b.bill.totalDueMinor - b.bill.paidMinor, 0), 0),
        });
      }

      return {
        summary,
        previous: history[0],
        recent: monthTx.slice(0, RECENT),
        categories: new Map(categories.map((c) => [c.id, c])),
        accounts,
        accountsById: new Map(accounts.map((a) => [a.id, a])),
        loanDebtMinor: loans.reduce((s, l) => s + l.status.outstandingPrincipalMinor, 0),
        billsToPay,
        // A daily item shows once (its next day), not seven times.
        upcoming: isCurrent
          ? upcomingOccurrences(rules.filter((r) => r.mode === 'remind'), today, addDays(today, 7), amountFor).filter(
              (item, i, all) => item.rule.frequency !== 'daily' || all.findIndex((other) => other.rule.id === item.rule.id) === i,
            )
          : [],
        insights: isCurrent ? insights : insights.filter((i) => i.kind !== 'pace'),
        forecastMinor,
        buckets: bucketSplit(summary.byCategory, summary.incomeMinor, bucketOverrides),
      };
    },
    [month],
  );
}
