import { listAccounts } from '@/db/accounts-repository';
import { listCategories, listTransactions } from '@/db/repository';
import { isCreditCard } from '@/domain/accounts';
import { buildCashFlowMonth, transactionEvents, type CashFlowMonth } from '@/domain/cash-flow';
import { addDays, monthRange, todayIso, type MonthKey } from '@/domain/dates';
import type { Category } from '@/domain/types';
import { useLiveQuery } from '@/lib/use-live-query';

import { loadCashContext, loadProjectedEvents, transactionLabel } from './cash-context';

export interface CashFlowData {
  flow: CashFlowMonth;
  categories: Map<string, Category>;
  /** False when no bank, cash or wallet account exists: the balance line is then net flow from zero. */
  hasLiquidAccounts: boolean;
  today: string;
}

export function useCashFlow(month: MonthKey) {
  return useLiveQuery<CashFlowData>(
    async (db) => {
      const today = todayIso();
      const { start, end } = monthRange(month);
      const [ctx, transactions, categoryList] = await Promise.all([
        loadCashContext(db, today),
        listTransactions(db, { start, end }),
        listCategories(db, { includeArchived: true }),
      ]);
      const categories = new Map(categoryList.map((c) => [c.id, c]));

      // Opening balance: the accounts as they stood the day before the month started...
      let opening = 0;
      if (ctx.hasLiquidAccounts) {
        const before = await listAccounts(db, addDays(start, -1));
        opening = before.filter((a) => !isCreditCard(a)).reduce((s, a) => s + a.balanceMinor, 0);
      }
      // ...plus, for a future month, what is expected to happen between now and then.
      if (start > today) {
        const gap = await loadProjectedEvents(db, ctx, today, addDays(start, -1), { projectCardCycles: true });
        opening += gap.reduce((s, e) => s + (e.direction === 'in' ? e.amountMinor : -e.amountMinor), 0);
      }

      const actual = transactionEvents(transactions, ctx.isLiquid, transactionLabel(categories));
      const projected = end >= today ? await loadProjectedEvents(db, ctx, start > today ? start : today, end, { projectCardCycles: true }) : [];
      const flow = buildCashFlowMonth({ month, today, openingBalanceMinor: opening, events: [...actual, ...projected] });
      return { flow, categories, hasLiquidAccounts: ctx.hasLiquidAccounts, today };
    },
    [month],
  );
}
