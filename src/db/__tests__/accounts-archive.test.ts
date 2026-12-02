import { netWorth } from '@/domain/accounts';
import { makeMigratedDb, nodeCryptoMock } from '@/test-utils/sqlite';

import { activeAccounts, archiveAccount, getAccount, isArchived, listAccounts, saveAccount, unarchiveAccount } from '../accounts-repository';
import { createTransaction } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
void nodeCryptoMock;

const TODAY = '2026-11-27';

const bankInput = (name: string, openingBalanceMinor: number) => ({
  name,
  type: 'bank' as const,
  institution: '',
  last4: null,
  openingBalanceMinor,
  creditLimitMinor: null,
  statementDay: null,
  dueDay: null,
  balanceAsOf: null,
});

async function setup() {
  const db = await makeMigratedDb();
  const salary = await saveAccount(db, bankInput('Salary account', 1000000));
  const old = await saveAccount(db, bankInput('Old savings', 250000));
  const card = await saveAccount(db, {
    name: 'Closed card',
    type: 'credit_card',
    institution: 'ICICI Bank',
    last4: '1111',
    openingBalanceMinor: 0,
    creditLimitMinor: 10000000,
    statementDay: 15,
    dueDay: 5,
    balanceAsOf: null,
  });
  return { db, salary, old, card };
}

const ids = (accounts: { id: string }[]) => accounts.map((a) => a.id);

describe('archiving accounts', () => {
  it('hides archived accounts from active lists and brings them back on unarchive', async () => {
    const { db, salary, old, card } = await setup();
    await archiveAccount(db, old);

    expect(ids(await listAccounts(db, TODAY, { archived: 'exclude' }))).toEqual([salary, card]);
    expect(ids(await listAccounts(db, TODAY, { archived: 'only' }))).toEqual([old]);
    // The default keeps archived accounts for lookups, sorted last so "first account" defaults skip them.
    const all = await listAccounts(db, TODAY);
    expect(ids(all)).toEqual([salary, card, old]);
    expect(ids(activeAccounts(all))).toEqual([salary, card]);
    expect(isArchived(all[2])).toBe(true);
    expect(all[2].archivedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    await unarchiveAccount(db, old);
    expect(ids(await listAccounts(db, TODAY, { archived: 'exclude' }))).toEqual([salary, old, card]);
    expect((await getAccount(db, old, TODAY))?.archivedAt).toBeNull();
  });

  it('keeps balances, history lookups and net worth for archived accounts', async () => {
    const { db, salary, old } = await setup();
    await createTransaction(db, { kind: 'expense', amountMinor: 50000, categoryId: 'cat_other_expense', accountId: old, toAccountId: null, note: '', occurredOn: '2026-11-01' });
    await createTransaction(db, { kind: 'transfer', amountMinor: 100000, categoryId: null, accountId: old, toAccountId: salary, note: '', occurredOn: '2026-11-02' });
    const before = netWorth(await listAccounts(db, TODAY));

    await archiveAccount(db, old);

    const archived = await getAccount(db, old, TODAY);
    expect(archived).not.toBeNull();
    expect(archived!.balanceMinor).toBe(100000); // 2,500 - 500 - 1,000
    // The money still exists, so net worth is unchanged.
    expect(netWorth(await listAccounts(db, TODAY))).toEqual(before);
  });

  it('marks the change for sync, and archiving twice keeps the first date', async () => {
    const { db, old } = await setup();
    await db.runAsync(`UPDATE accounts SET dirty = 0`);
    await archiveAccount(db, old);
    const first = await db.getFirstAsync<{ archived_at: string; dirty: number }>(`SELECT archived_at, dirty FROM accounts WHERE id = ?`, [old]);
    expect(first?.dirty).toBe(1);
    expect(first?.archived_at).toBeTruthy();

    await archiveAccount(db, old);
    const second = await db.getFirstAsync<{ archived_at: string }>(`SELECT archived_at FROM accounts WHERE id = ?`, [old]);
    expect(second?.archived_at).toBe(first?.archived_at);
  });

  it('never lists deleted accounts', async () => {
    const { db, old } = await setup();
    await archiveAccount(db, old);
    await db.runAsync(`UPDATE accounts SET deleted_at = ? WHERE id = ?`, [new Date().toISOString(), old]);
    expect(ids(await listAccounts(db, TODAY, { archived: 'only' }))).toEqual([]);
    expect(await getAccount(db, old, TODAY)).toBeNull();
  });
});
