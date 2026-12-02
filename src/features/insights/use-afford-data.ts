import { listBudgets, listCategories, getMonthSummary, type MonthSummary } from '@/db/repository';
import { listGoals, type Goal } from '@/db/planning-repository';
import type { CashEvent } from '@/domain/cash-flow';
import { addDays, currentMonth, monthOf, shiftMonth, todayIso, type IsoDate } from '@/domain/dates';
import type { AccountWithBalance, Budget, Category } from '@/domain/types';
import { useLiveQuery } from '@/lib/use-live-query';

import { loadCashContext, loadProjectedEvents } from './cash-context';

export interface AffordData {
  today: IsoDate;
  month: MonthSummary;
  budgets: Budget[];
  goals: Goal[];
  categories: Category[];
  accounts: AccountWithBalance[];
  liquidBalanceMinor: number | null;
  upcoming: CashEvent[];
  typicalMonthlySpendMinor: number;
}

/** How far past the purchase date upcoming items are looked at (enough to reach the next salary). */
const LOOKAHEAD_DAYS = 70;

/** Everything "Can I afford it?" needs that doesn't depend on the amount typed. */
export function useAffordData(date: IsoDate) {
  const month = monthOf(date);
  return useLiveQuery<AffordData>(
    async (db) => {
      const today = todayIso();
      const from = date > today ? date : today;
      const ctx = await loadCashContext(db, today);
      const [summary, budgets, goals, categories, upcoming, ...history] = await Promise.all([
        getMonthSummary(db, month),
        listBudgets(db),
        listGoals(db),
        listCategories(db),
        loadProjectedEvents(db, ctx, today, addDays(from, LOOKAHEAD_DAYS)),
        ...[1, 2, 3].map((i) => getMonthSummary(db, shiftMonth(currentMonth(), -i))),
      ]);
      const active = history.filter((h) => h.expenseMinor > 0);
      return {
        today,
        month: summary,
        budgets,
        goals,
        categories: categories.filter((c) => c.kind === 'expense'),
        accounts: ctx.accounts,
        liquidBalanceMinor: ctx.liquidBalanceMinor,
        upcoming,
        typicalMonthlySpendMinor: active.length ? Math.round(active.reduce((s, h) => s + h.expenseMinor, 0) / active.length) : summary.expenseMinor,
      };
    },
    [date],
  );
}
