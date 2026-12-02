import { listBudgets, listCategories, getMonthSummary, type MonthSummary } from '@/db/repository';
import { listCardSettings } from '@/db/card-settings-repository';
import { listGoals, type Goal } from '@/db/planning-repository';
import { isCreditCard, outstandingMinor } from '@/domain/accounts';
import { comfortPct } from '@/domain/card-rewards';
import { runningEmiBalanceMinor } from '@/domain/emi';
import type { CardForOption, MonthlyPicture } from '@/domain/pay-options';
import type { CashEvent } from '@/domain/cash-flow';
import { addDays, currentPeriod, periodOf, shiftMonth, todayIso, type IsoDate } from '@/domain/dates';
import type { AccountWithBalance, Budget, Category } from '@/domain/types';
import { useLiveQuery } from '@/lib/use-live-query';

import { loadCashContext, loadProjectedEvents } from './cash-context';
import { loadMonthlyPicture } from './monthly-picture';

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
  /** Credit cards as payment options: owed (incl. running EMIs) and the user's comfort limit. */
  cards: CardForOption[];
  monthly: MonthlyPicture;
}

/** How far past the purchase date upcoming items are looked at (enough to reach the next salary). */
const LOOKAHEAD_DAYS = 70;

/** Everything "Can I afford it?" needs that doesn't depend on the amount typed. */
export function useAffordData(date: IsoDate) {
  const month = periodOf(date);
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
        ...[1, 2, 3].map((i) => getMonthSummary(db, shiftMonth(currentPeriod(), -i))),
      ]);
      const active = history.filter((h) => h.expenseMinor > 0);
      const [monthly, cardSettings] = await Promise.all([loadMonthlyPicture(db, today), listCardSettings(db)]);
      const emis = monthly.emis;
      const cards: CardForOption[] = ctx.accounts.filter(isCreditCard).map((a) => ({
        id: a.id,
        name: a.name,
        owedMinor:
          outstandingMinor(a) + (a.statementDay ? runningEmiBalanceMinor(emis.filter((e) => e.accountId === a.id), a.statementDay, today) : 0),
        creditLimitMinor: a.creditLimitMinor,
        comfortPct: comfortPct(cardSettings.get(a.id)),
        statementDay: a.statementDay,
        dueDay: a.dueDay,
      }));
      return {
        today,
        month: summary,
        budgets,
        goals,
        categories: categories.filter((c) => c.kind === 'expense'),
        accounts: ctx.accounts,
        liquidBalanceMinor: ctx.liquidBalanceMinor,
        upcoming,
        cards,
        monthly: {
          // Next month's full bill (fee-bearing first EMIs, changed instalments and all), not an average or this month's remainder.
          fixedCostsMinor: monthly.fixedByMonth?.[1]?.fixedMinor ?? monthly.fixedCostsMinor,
          incomeMinor: monthly.incomeMinor,
          fixedByMonth: monthly.fixedByMonth,
        },
        typicalMonthlySpendMinor: active.length ? Math.round(active.reduce((s, h) => s + h.expenseMinor, 0) / active.length) : summary.expenseMinor,
      };
    },
    [date],
  );
}
