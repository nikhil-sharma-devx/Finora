import { createTransaction, deleteTransaction, saveBudget } from '@/db/repository';
import { makeMigratedDb, nodeCryptoMock } from '@/test-utils/sqlite';

import { loadDigestFigures } from '../digest-data';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
void nodeCryptoMock;

const expense = (amountMinor: number, occurredOn: string) => ({
  kind: 'expense' as const,
  amountMinor,
  categoryId: 'cat_other_expense',
  accountId: null,
  toAccountId: null,
  note: '',
  occurredOn,
});

describe('daily digest figures', () => {
  it('counts the day’s expenses, the month’s spending and the overall budget', async () => {
    const db = await makeMigratedDb();
    await createTransaction(db, expense(100000, '2026-11-27'));
    await createTransaction(db, expense(24000, '2026-11-27'));
    const removed = await createTransaction(db, expense(99900, '2026-11-27'));
    await deleteTransaction(db, removed);
    await createTransaction(db, expense(500000, '2026-11-03'));
    await createTransaction(db, expense(700000, '2026-10-31')); // last month
    await createTransaction(db, { ...expense(300000, '2026-11-27'), kind: 'income', categoryId: 'cat_other_income' });
    await saveBudget(db, null, 2000000);
    await saveBudget(db, 'cat_other_expense', 50000); // a category budget is not the monthly total

    expect(await loadDigestFigures(db, '2026-11-27')).toEqual({
      spentTodayMinor: 124000,
      expenseCountToday: 2,
      spentThisMonthMinor: 624000,
      monthlyBudgetMinor: 2000000,
    });
  });

  it('reports no budget and zero spending on an empty day', async () => {
    const db = await makeMigratedDb();
    expect(await loadDigestFigures(db, '2026-11-27')).toEqual({
      spentTodayMinor: 0,
      expenseCountToday: 0,
      spentThisMonthMinor: 0,
      monthlyBudgetMinor: null,
    });
  });
});
