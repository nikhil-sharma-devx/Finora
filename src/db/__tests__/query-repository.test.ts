import { DEFAULT_CATEGORIES } from '@/domain/categories';
import { EMPTY_FILTER, parseLocalQuery, type QueryFilter } from '@/domain/nl-query';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { runQuery } from '../query-repository';
import { createTransaction } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

const f = (over: Partial<QueryFilter>): QueryFilter => ({ ...EMPTY_FILTER, ...over });

async function seed() {
  const db = await makeMigratedDb();
  await db.runAsync(
    `INSERT INTO accounts (id, name, type, institution, opening_balance_minor, color, created_at, updated_at)
     VALUES ('hdfc', 'HDFC', 'bank', '', 0, '#000', 'x', 'x'), ('cash', 'Cash', 'cash', '', 0, '#000', 'x', 'x')`,
  );
  const add = (kind: 'expense' | 'income' | 'transfer', amountMinor: number, categoryId: string | null, occurredOn: string, note = '', accountId: string | null = 'hdfc', toAccountId: string | null = null) =>
    createTransaction(db, { kind, amountMinor, categoryId, accountId, toAccountId, note, occurredOn });
  await add('expense', 25000, 'cat_food', '2026-10-05', 'Swiggy dinner');
  await add('expense', 12000, 'cat_food', '2026-10-20', 'Lunch', 'cash');
  await add('expense', 90000, 'cat_shopping', '2026-10-21', 'Amazon 50% sale');
  await add('expense', 4000, 'cat_transport', '2026-11-02', 'Metro', 'cash');
  await add('expense', 30000, 'cat_food', '2026-11-10', 'swiggy party');
  await add('income', 8500000, 'cat_salary', '2026-10-31', 'Salary');
  await add('transfer', 500000, null, '2026-11-01', 'ATM', 'hdfc', 'cash');
  const deleted = await add('expense', 99999, 'cat_food', '2026-10-06', 'deleted');
  await db.runAsync(`UPDATE transactions SET deleted_at = 'x' WHERE id = ?`, [deleted]);
  return db;
}

describe('runQuery', () => {
  it('sums a category over a date range, ignoring deleted rows', async () => {
    const db = await seed();
    const r = await runQuery(db, f({ kind: 'expense', categoryIds: ['cat_food'], dateFrom: '2026-10-01', dateTo: '2026-10-31', aggregate: 'sum' }));
    expect(r).toMatchObject({ count: 2, totalMinor: 37000, expenseMinor: 37000, incomeMinor: 0, avgMinor: 18500, maxMinor: 25000, truncated: false });
    expect(r.rows.map((x) => x.note)).toEqual(['Lunch', 'Swiggy dinner']);
  });

  it('lists the biggest first for "top"', async () => {
    const db = await seed();
    const r = await runQuery(db, f({ kind: 'expense', aggregate: 'top' }));
    expect(r.rows.map((x) => x.amountMinor)).toEqual([90000, 30000, 25000, 12000, 4000]);
  });

  it('matches text in the note or category name literally', async () => {
    const db = await seed();
    expect((await runQuery(db, f({ text: 'swiggy' }))).count).toBe(2);
    expect((await runQuery(db, f({ text: '50%' }))).rows.map((x) => x.note)).toEqual(['Amazon 50% sale']);
    expect((await runQuery(db, f({ text: '%' }))).count).toBe(1);
    expect((await runQuery(db, f({ text: 'dining' }))).count).toBe(3); // "Food & Dining"
  });

  it('filters by amount and by account on either side of a transfer', async () => {
    const db = await seed();
    expect((await runQuery(db, f({ minMinor: 25000, maxMinor: 90000 }))).count).toBe(3);
    const cash = await runQuery(db, f({ accountIds: ['cash'] }));
    expect(cash.rows.map((x) => x.note).sort()).toEqual(['ATM', 'Lunch', 'Metro']);
  });

  it('groups by category, month and account', async () => {
    const db = await seed();
    const byCategory = await runQuery(db, f({ kind: 'expense', aggregate: 'sum', groupBy: 'category' }));
    expect(byCategory.groups).toEqual([
      { key: 'cat_shopping', totalMinor: 90000, count: 1 },
      { key: 'cat_food', totalMinor: 67000, count: 3 },
      { key: 'cat_transport', totalMinor: 4000, count: 1 },
    ]);
    const byMonth = await runQuery(db, f({ kind: 'expense', aggregate: 'sum', groupBy: 'month' }));
    expect(byMonth.groups.map((g) => [g.key, g.totalMinor])).toEqual([
      ['2026-10', 127000],
      ['2026-11', 34000],
    ]);
    const byAccount = await runQuery(db, f({ kind: 'expense', groupBy: 'account', aggregate: 'sum' }));
    expect(byAccount.groups.map((g) => g.key)).toEqual(['hdfc', 'cash']);
  });

  it('separates spending and income when no kind is given', async () => {
    const db = await seed();
    const r = await runQuery(db, f({ dateFrom: '2026-10-01', dateTo: '2026-10-31' }));
    expect(r).toMatchObject({ count: 4, expenseMinor: 127000, incomeMinor: 8500000 });
  });

  it('runs what the offline parser produces', async () => {
    const db = await seed();
    const ctx = { today: '2026-11-28', categories: DEFAULT_CATEGORIES, accounts: [{ id: 'cash', name: 'Cash' }] };
    const { filter } = parseLocalQuery('how much did I spend on food last month', ctx);
    expect((await runQuery(db, filter)).totalMinor).toBe(37000);
    const swiggy = parseLocalQuery('spent at swiggy this month', ctx).filter;
    expect((await runQuery(db, swiggy)).rows.map((x) => x.note)).toEqual(['swiggy party']);
  });
});
