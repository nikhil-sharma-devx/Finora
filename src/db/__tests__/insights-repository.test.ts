import { makeMigratedDb } from '@/test-utils/sqlite';

import {
  getAllMonthTotals,
  getCategoryBucket,
  getCategoryBuckets,
  getCategoryTotals,
  getIncomeTotal,
  getMonthlyCategorySpend,
  listDataYears,
  setCategoryBucket,
} from '../insights-repository';
import { createTransaction } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

const expense = (amountMinor: number, occurredOn: string, categoryId = 'cat_food') => ({
  kind: 'expense' as const,
  amountMinor,
  categoryId,
  accountId: null,
  toAccountId: null,
  note: '',
  occurredOn,
});

describe('insights repository', () => {
  it('stores a category bucket, marks it for sync, and clears it back to the default', async () => {
    const db = await makeMigratedDb();
    await db.runAsync(`UPDATE categories SET dirty = 0`);
    await setCategoryBucket(db, 'cat_food', 'need');
    expect(await getCategoryBucket(db, 'cat_food')).toBe('need');
    expect([...(await getCategoryBuckets(db)).entries()]).toEqual([['cat_food', 'need']]);
    expect(await db.getFirstAsync(`SELECT dirty FROM categories WHERE id = 'cat_food'`)).toEqual({ dirty: 1 });
    await setCategoryBucket(db, 'cat_food', null);
    expect(await getCategoryBucket(db, 'cat_food')).toBeNull();
    await expect(setCategoryBucket(db, 'cat_food', 'luxury' as never)).rejects.toThrow();
  });

  it('lists years with data and fills month gaps across years', async () => {
    const db = await makeMigratedDb();
    await createTransaction(db, expense(1000, '2024-11-05'));
    await createTransaction(db, expense(2000, '2025-01-20', 'cat_rent'));
    await createTransaction(db, { ...expense(5000, '2025-01-01'), kind: 'income', categoryId: 'cat_salary' });

    expect(await listDataYears(db)).toEqual([2025, 2024]);
    const months = await getAllMonthTotals(db);
    expect(months.map((m) => m.month)).toEqual(['2024-11', '2024-12', '2025-01']);
    expect(months[2]).toEqual({ month: '2025-01', incomeMinor: 5000, expenseMinor: 2000 });

    expect(await getCategoryTotals(db)).toEqual([
      { categoryId: 'cat_rent', totalMinor: 2000, count: 1 },
      { categoryId: 'cat_food', totalMinor: 1000, count: 1 },
    ]);
    expect(await getCategoryTotals(db, { start: '2024-01-01', end: '2024-12-31' })).toHaveLength(1);
    expect(await getIncomeTotal(db)).toBe(5000);
    expect(await getIncomeTotal(db, { start: '2024-01-01', end: '2024-12-31' })).toBe(0);

    const byMonth = await getMonthlyCategorySpend(db, '2024-11', '2025-01');
    expect(byMonth.get('2024-11')).toEqual([{ categoryId: 'cat_food', totalMinor: 1000 }]);
    expect(byMonth.get('2024-12')).toBeUndefined();
  });

  it('returns nothing for an empty database', async () => {
    const db = await makeMigratedDb();
    expect(await listDataYears(db)).toEqual([]);
    expect(await getAllMonthTotals(db)).toEqual([]);
  });
});
