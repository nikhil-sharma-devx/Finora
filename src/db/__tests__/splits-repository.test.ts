import { makeMigratedDb } from '@/test-utils/sqlite';

import { listAccounts, saveAccount } from '../accounts-repository';
import { getMonthSummary } from '../repository';
import { deletePerson, deleteSplit, listPeople, personActivity, recordSettlement, saveSplit, savePerson } from '../splits-repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

const TODAY = '2026-11-28';

async function setup() {
  const db = await makeMigratedDb();
  const bank = await saveAccount(db, {
    name: 'HDFC', type: 'bank', institution: '', last4: null, openingBalanceMinor: 1000000,
    creditLimitMinor: null, statementDay: null, dueDay: null, balanceAsOf: '2026-11-01',
  });
  const rahul = await savePerson(db, 'Rahul');
  const priya = await savePerson(db, 'Priya');
  return { db, bank, rahul, priya };
}

const balanceOf = async (db: Awaited<ReturnType<typeof makeMigratedDb>>, id: string) =>
  (await listAccounts(db, TODAY)).find((a) => a.id === id)!.balanceMinor;

describe('splits', () => {
  it('counts only your share as spending, lends the rest, and tracks who owes what', async () => {
    const { db, bank, rahul, priya } = await setup();
    await saveSplit(db, {
      title: 'Dinner', occurredOn: '2026-11-20', totalMinor: 120000, myShareMinor: 40000, paidBy: 'me',
      categoryId: 'cat_food', accountId: bank, shares: new Map([[rahul, 40000], [priya, 40000]]),
    });

    expect((await getMonthSummary(db, '2026-11')).expenseMinor).toBe(40000); // not 1,200
    expect(await balanceOf(db, bank)).toBe(1000000 - 120000); // the full bill left the bank
    expect(Object.fromEntries((await listPeople(db)).map((p) => [p.name, p.balanceMinor]))).toEqual({ Priya: 40000, Rahul: 40000 });
  });

  it('records your share of a bill a friend paid, without touching your accounts', async () => {
    const { db, bank, rahul } = await setup();
    await saveSplit(db, {
      title: 'Cab', occurredOn: '2026-11-21', totalMinor: 60000, myShareMinor: 30000, paidBy: rahul,
      categoryId: 'cat_transport', accountId: null, shares: new Map([[rahul, 30000]]),
    });
    expect((await getMonthSummary(db, '2026-11')).expenseMinor).toBe(30000);
    expect(await balanceOf(db, bank)).toBe(1000000);
    expect((await listPeople(db)).find((p) => p.id === rahul)?.balanceMinor).toBe(-30000);
  });

  it('settles up with transfers that are never income or spending', async () => {
    const { db, bank, rahul, priya } = await setup();
    await saveSplit(db, {
      title: 'Dinner', occurredOn: '2026-11-20', totalMinor: 120000, myShareMinor: 40000, paidBy: 'me',
      categoryId: 'cat_food', accountId: bank, shares: new Map([[rahul, 40000], [priya, 40000]]),
    });
    await recordSettlement(db, { personId: rahul, amountMinor: 40000, occurredOn: '2026-11-22', accountId: bank });

    const summary = await getMonthSummary(db, '2026-11');
    expect(summary).toMatchObject({ expenseMinor: 40000, incomeMinor: 0 });
    expect(await balanceOf(db, bank)).toBe(1000000 - 120000 + 40000);
    expect((await listPeople(db)).find((p) => p.id === rahul)?.balanceMinor).toBe(0);
    expect((await personActivity(db, rahul)).map((a) => [a.type, a.deltaMinor])).toEqual([
      ['settlement', -40000],
      ['split', 40000],
    ]);
    await expect(deletePerson(db, priya)).rejects.toThrow('Settle up');
    await deletePerson(db, rahul);
    expect((await listPeople(db)).map((p) => p.name)).toEqual(['Priya']);
  });

  it('replaces its transactions when edited, and removes them when deleted', async () => {
    const { db, bank, rahul } = await setup();
    const id = await saveSplit(db, {
      title: 'Movie', occurredOn: '2026-11-20', totalMinor: 80000, myShareMinor: 40000, paidBy: 'me',
      categoryId: 'cat_entertainment', accountId: bank, shares: new Map([[rahul, 40000]]),
    });
    await saveSplit(
      db,
      {
        title: 'Movie', occurredOn: '2026-11-20', totalMinor: 90000, myShareMinor: 30000, paidBy: 'me',
        categoryId: 'cat_entertainment', accountId: bank, shares: new Map([[rahul, 60000]]),
      },
      id,
    );
    expect((await getMonthSummary(db, '2026-11')).expenseMinor).toBe(30000);
    expect(await balanceOf(db, bank)).toBe(1000000 - 90000);
    expect((await listPeople(db)).find((p) => p.id === rahul)?.balanceMinor).toBe(60000);

    await deleteSplit(db, id);
    expect((await getMonthSummary(db, '2026-11')).expenseMinor).toBe(0);
    expect(await balanceOf(db, bank)).toBe(1000000);
    expect((await listPeople(db)).find((p) => p.id === rahul)?.balanceMinor).toBe(0);
  });

  it('rejects shares that do not add up', async () => {
    const { db, bank, rahul } = await setup();
    await expect(
      saveSplit(db, {
        title: 'X', occurredOn: TODAY, totalMinor: 100, myShareMinor: 10, paidBy: 'me', categoryId: 'cat_food', accountId: bank,
        shares: new Map([[rahul, 10]]),
      }),
    ).rejects.toThrow('add up');
  });
});
