import type { SQLiteDatabase } from 'expo-sqlite';

import { makeMigratedDb, nodeCryptoMock } from '@/test-utils/sqlite';

import {
  getCardBill,
  getCardBillHistory,
  getCurrentCycle,
  getLatestCardBill,
  listAccounts,
  saveAccount,
  saveCardStatement,
} from '../accounts-repository';
import { archiveCategory, createTransaction, importTransactions, listCategories, saveCategory, searchTransactions } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
void nodeCryptoMock;

const TODAY = '2026-11-27';

async function setup() {
  const db = await makeMigratedDb();
  const bank = await saveAccount(db, {
    name: 'HDFC Savings',
    type: 'bank',
    institution: 'HDFC Bank',
    last4: '1234',
    openingBalanceMinor: 5000000,
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    balanceAsOf: null,
  });
  // Bill on the 15th, due on the 5th of the next month.
  const card = await saveAccount(db, {
    name: 'Amazon Pay ICICI',
    type: 'credit_card',
    institution: 'ICICI Bank',
    last4: '9876',
    openingBalanceMinor: 0,
    creditLimitMinor: 20000000,
    statementDay: 15,
    dueDay: 5,
    balanceAsOf: null,
  });
  return { db, bank, card };
}

const spend = (db: SQLiteDatabase, accountId: string, amountMinor: number, occurredOn: string) =>
  createTransaction(db, { kind: 'expense', amountMinor, categoryId: 'cat_food', accountId, toAccountId: null, note: '', occurredOn });

const pay = (db: SQLiteDatabase, from: string | null, card: string, amountMinor: number, occurredOn: string) =>
  createTransaction(db, { kind: 'transfer', amountMinor, categoryId: null, accountId: from, toAccountId: card, note: '', occurredOn });

describe('credit card bills', () => {
  it('computes the bill, payments, balances and the open cycle', async () => {
    const { db, bank, card } = await setup();
    await spend(db, card, 100000, '2026-10-20'); // in the Oct 16 - Nov 15 cycle
    await spend(db, card, 200000, '2026-11-15'); // statement day itself is in the cycle
    await spend(db, card, 50000, '2026-11-16'); // next cycle
    await pay(db, bank, card, 150000, '2026-11-25');

    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;
    const bill = (await getLatestCardBill(db, cardAccount, TODAY))!;
    expect(bill).toMatchObject({
      statementDate: '2026-11-15',
      dueDate: '2026-12-05',
      cycleStart: '2026-10-16',
      computedDueMinor: 300000,
      newChargesMinor: 300000,
      totalDueMinor: 300000,
      paidMinor: 150000,
      confirmed: false,
      status: 'partially_paid',
    });

    expect(await getCurrentCycle(db, cardAccount, TODAY)).toEqual({ start: '2026-11-16', closesOn: '2026-12-15', spentMinor: 50000 });

    const balances = Object.fromEntries((await listAccounts(db, TODAY)).map((a) => [a.id, a.balanceMinor]));
    expect(balances[card]).toBe(-200000); // owes 3,500 - 1,500 paid
    expect(balances[bank]).toBe(5000000 - 150000);
  });

  it('uses the amount confirmed from the bank statement, and is paid once it is covered', async () => {
    const { db, bank, card } = await setup();
    await spend(db, card, 300000, '2026-11-01');
    await saveCardStatement(db, card, '2026-11-15', 312000, 15600); // bank added a fee we did not record

    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;
    let bill = await getCardBill(db, cardAccount, '2026-11-15', TODAY);
    expect(bill).toMatchObject({ totalDueMinor: 312000, minDueMinor: 15600, confirmed: true, status: 'unpaid' });

    await pay(db, bank, card, 312000, '2026-12-01');
    bill = await getCardBill(db, cardAccount, '2026-11-15', '2026-12-02');
    expect(bill.status).toBe('paid');
  });

  it('marks an unpaid bill overdue after its due date, and lists history newest first', async () => {
    const { db, card } = await setup();
    await spend(db, card, 80000, '2026-09-20');
    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;

    const history = await getCardBillHistory(db, cardAccount, TODAY, 3);
    expect(history.map((b) => [b.statementDate, b.dueDate, b.status])).toEqual([
      ['2026-11-15', '2026-12-05', 'unpaid'], // still owed (carried over), not yet past its due date
      ['2026-10-15', '2026-11-05', 'overdue'],
      // No 15 Sep bill: its cycle ended before the first transaction, so Finora knows nothing about it.
    ]);
  });

  it('shows only the current bill for a card just added with what is owed and no transactions', async () => {
    const db = await makeMigratedDb();
    const card = await saveAccount(db, {
      name: 'New card',
      type: 'credit_card',
      institution: 'HDFC Bank',
      last4: '9876',
      openingBalanceMinor: -1200000, // owes 12,000 today
      creditLimitMinor: null,
      statementDay: 15,
      dueDay: 5,
      balanceAsOf: TODAY,
    });
    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;

    const history = await getCardBillHistory(db, cardAccount, TODAY, 6);
    // Regression: this used to add five earlier, made-up bills, each "overdue" with the same 12,000.
    expect(history.map((b) => [b.statementDate, b.totalDueMinor, b.status])).toEqual([['2026-11-15', 1200000, 'unpaid']]);
  });

  it('does not call a bill overdue when its due date had passed before the card was added', async () => {
    const db = await makeMigratedDb();
    // Bill on the 15th, due on the 20th; the card is added on the 28th with 5,000 owed.
    const card = await saveAccount(db, {
      name: 'Late-added card',
      type: 'credit_card',
      institution: '',
      last4: null,
      openingBalanceMinor: -500000,
      creditLimitMinor: null,
      statementDay: 15,
      dueDay: 20,
      balanceAsOf: TODAY,
    });
    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;
    const bill = await getLatestCardBill(db, cardAccount, TODAY);
    expect(bill).toMatchObject({ statementDate: '2026-11-15', dueDate: '2026-11-20', status: 'unpaid' });
  });

  it('includes earlier bills once there is data for them (imported transactions or a confirmed amount)', async () => {
    const { db, card } = await setup();
    await saveCardStatement(db, card, '2026-08-15', 50000, null); // a bill amount the user entered
    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;
    const dates = (await getCardBillHistory(db, cardAccount, TODAY, 6)).map((b) => b.statementDate);
    expect(dates).toEqual(['2026-11-15', '2026-10-15', '2026-09-15', '2026-08-15']);
  });

  it('counts a payment made from an untracked account', async () => {
    const { db, card } = await setup();
    await spend(db, card, 100000, '2026-11-10');
    await pay(db, null, card, 100000, '2026-11-20');
    const cardAccount = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;
    expect((await getLatestCardBill(db, cardAccount, TODAY))?.status).toBe('paid');
    expect(cardAccount.balanceMinor).toBe(0);
  });

  it('rejects invalid accounts and transfers', async () => {
    const { db, bank } = await setup();
    await expect(
      saveAccount(db, { name: 'Card', type: 'credit_card', institution: '', last4: null, openingBalanceMinor: 0, creditLimitMinor: null, statementDay: null, dueDay: 5, balanceAsOf: null }),
    ).rejects.toThrow('bill is generated');
    await expect(
      saveAccount(db, { name: 'X', type: 'bank', institution: '', last4: '12', openingBalanceMinor: 0, creditLimitMinor: null, statementDay: null, dueDay: null, balanceAsOf: null }),
    ).rejects.toThrow('4 numbers');
    await expect(pay(db, bank, bank, 100, TODAY)).rejects.toThrow('two different accounts');
  });
});

describe('balances entered on a date (no double counting)', () => {
  const pause = () => new Promise((r) => setTimeout(r, 5));
  const bankInput = (balanceAsOf: string, openingBalanceMinor = 5000000) => ({
    name: 'HDFC',
    type: 'bank' as const,
    institution: '',
    last4: null,
    openingBalanceMinor,
    creditLimitMinor: null,
    statementDay: null,
    dueDay: null,
    balanceAsOf,
  });
  const imported = (db: SQLiteDatabase, accountId: string, kind: 'expense' | 'income', amountMinor: number, occurredOn: string, key: string) =>
    importTransactions(db, [
      { kind, amountMinor, categoryId: kind === 'expense' ? 'cat_food' : 'cat_salary', accountId, toAccountId: null, note: '', occurredOn, dedupeKey: key },
    ]);
  const balance = async (db: SQLiteDatabase, id: string, on = TODAY) => (await listAccounts(db, on)).find((a) => a.id === id)!.balanceMinor;

  it("keeps the entered balance when last month's statement is imported", async () => {
    const db = await makeMigratedDb();
    const bank = await saveAccount(db, bankInput(TODAY));
    await imported(db, bank, 'income', 8500000, '2026-11-01', 'k1');
    await imported(db, bank, 'expense', 6000000, '2026-11-10', 'k2');
    expect(await balance(db, bank)).toBe(5000000);
    // ...and works backwards for earlier dates: before the salary and spending it was 50,000 - 85,000 + 60,000.
    expect(await balance(db, bank, '2026-10-31')).toBe(2500000);
  });

  it('counts transactions dated after the balance date, and ones added by hand later that day', async () => {
    const db = await makeMigratedDb();
    const bank = await saveAccount(db, bankInput('2026-11-20'));
    await pause();
    await spend(db, bank, 50000, '2026-11-20'); // added by hand after entering the balance
    await imported(db, bank, 'expense', 70000, '2026-11-20', 'same-day-import'); // already in the bank's balance
    await spend(db, bank, 100000, '2026-11-25');
    expect(await balance(db, bank)).toBe(5000000 - 50000 - 100000);
  });

  it('works out a card bill from before the card was added, from the outstanding entered today', async () => {
    const db = await makeMigratedDb();
    const card = await saveAccount(db, {
      name: 'ICICI', type: 'credit_card', institution: '', last4: null,
      openingBalanceMinor: -1200000, creditLimitMinor: null, statementDay: 15, dueDay: 5, balanceAsOf: TODAY,
    });
    await imported(db, card, 'expense', 1000000, '2026-11-05', 'c1'); // in the cycle ending Nov 15
    await imported(db, card, 'expense', 200000, '2026-11-20', 'c2'); // after the statement
    const account = (await listAccounts(db, TODAY)).find((a) => a.id === card)!;
    expect(account.balanceMinor).toBe(-1200000); // not 22,000
    const bill = (await getLatestCardBill(db, account, TODAY))!;
    expect(bill.computedDueMinor).toBe(1000000); // 12,000 now minus the 2,000 spent after the statement
  });

  it('re-anchors when the balance is edited', async () => {
    const db = await makeMigratedDb();
    const bank = await saveAccount(db, bankInput('2026-11-01', 1000000));
    await spend(db, bank, 100000, '2026-11-10');
    expect(await balance(db, bank)).toBe(900000);
    await saveAccount(db, bankInput(TODAY, 2000000), bank); // user types today's real balance
    expect(await balance(db, bank)).toBe(2000000);
  });
});

describe('categories and search', () => {
  it('creates, renames and archives categories, keeping archived ones for lookups', async () => {
    const db = await makeMigratedDb();
    const id = await saveCategory(db, { name: 'Pets', kind: 'expense', icon: 'paw-print', color: '#F97316' });
    await expect(saveCategory(db, { name: ' pets ', kind: 'expense', icon: 'gift', color: '#000' })).rejects.toThrow('already have');
    await saveCategory(db, { name: 'Pet care', kind: 'expense', icon: 'paw-print', color: '#F97316' }, id);
    await archiveCategory(db, id);
    expect((await listCategories(db)).some((c) => c.id === id)).toBe(false);
    expect((await listCategories(db, { includeArchived: true })).find((c) => c.id === id)?.name).toBe('Pet care');
  });

  it('finds transactions by note or category name, treating % and _ literally', async () => {
    const db = await makeMigratedDb();
    const add = (note: string, categoryId: string, kind: 'expense' | 'income' = 'expense') =>
      createTransaction(db, { kind, amountMinor: 100, categoryId, accountId: null, toAccountId: null, note, occurredOn: TODAY });
    await add('Swiggy dinner', 'cat_food');
    await add('Uber to office', 'cat_transport');
    await add('Paid 50% advance', 'cat_rent');
    await add('Salary', 'cat_salary', 'income');

    expect((await searchTransactions(db, { text: 'swig' })).map((t) => t.note)).toEqual(['Swiggy dinner']);
    expect((await searchTransactions(db, { text: 'food' })).map((t) => t.note)).toEqual(['Swiggy dinner']); // category name
    expect((await searchTransactions(db, { text: '50%' })).map((t) => t.note)).toEqual(['Paid 50% advance']);
    expect((await searchTransactions(db, { text: '%' })).length).toBe(1);
    expect((await searchTransactions(db, { kind: 'income' })).map((t) => t.note)).toEqual(['Salary']);
    expect((await searchTransactions(db, { categoryId: 'cat_transport' })).length).toBe(1);
  });
});
