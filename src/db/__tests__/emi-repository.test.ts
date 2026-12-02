import type { SQLiteDatabase } from 'expo-sqlite';

import { firstBillDateFor, runningEmiBalanceMinor } from '@/domain/emi';
import { makeMigratedDb, nodeCryptoMock } from '@/test-utils/sqlite';

import { getCardBill, listAccounts, saveAccount } from '../accounts-repository';
import { deleteEmi, listEmis, processDueEmis, saveEmi } from '../emi-repository';
import { createTransaction, deleteTransaction, restoreTransaction } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
void nodeCryptoMock;

// Card: statement on the 15th, due on the 5th of the next month.
async function setup() {
  const db = await makeMigratedDb();
  const card = await saveAccount(db, {
    name: 'HDFC Card',
    type: 'credit_card',
    institution: 'HDFC Bank',
    last4: '1111',
    openingBalanceMinor: 0,
    creditLimitMinor: null,
    statementDay: 15,
    dueDay: 5,
    balanceAsOf: '2026-11-01',
  });
  return { db, card };
}

const spend = (db: SQLiteDatabase, accountId: string, amountMinor: number, occurredOn: string, note = '') =>
  createTransaction(db, { kind: 'expense', amountMinor, categoryId: 'cat_shopping', accountId, toAccountId: null, note, occurredOn });
const pay = (db: SQLiteDatabase, card: string, amountMinor: number, occurredOn: string) =>
  createTransaction(db, { kind: 'transfer', amountMinor, categoryId: null, accountId: null, toAccountId: card, note: '', occurredOn });
const cardOf = async (db: SQLiteDatabase, id: string, asOf: string) => (await listAccounts(db, asOf)).find((a) => a.id === id)!;

describe('credit card EMIs', () => {
  it("the user's example: owes 5,000 of which 3,000 is a 10-month EMI — the next bill asks for 2,300", async () => {
    const { db, card } = await setup();
    await spend(db, card, 200000, '2026-11-20'); // regular spending 2,000
    const phone = await spend(db, card, 300000, '2026-11-22', 'Phone'); // 3,000 purchase, converted to EMI
    await saveEmi(db, {
      accountId: card,
      name: 'Phone',
      principalMinor: 300000,
      tenureMonths: 10,
      annualRateBp: 0,
      processingFeeMinor: 0,
      processingFeeMode: 'first',
      firstBillDate: firstBillDateFor('2026-11-22', 15),
      startDate: '2026-11-22',
      purchaseTxId: phone,
    });

    const c = await cardOf(db, card, '2026-12-16');
    expect(c.balanceMinor).toBe(-500000); // the card owes the full 5,000
    const dec = await getCardBill(db, c, '2026-12-15', '2026-12-16');
    expect(dec.totalDueMinor).toBe(230000); // 2,000 + first instalment of 300

    // Paid in full by the due date: 2,700 is still owed, all of it future EMI instalments.
    await pay(db, card, 230000, '2027-01-02');
    const afterPay = await cardOf(db, card, '2027-01-03');
    expect(afterPay.balanceMinor).toBe(-270000);
    expect((await getCardBill(db, afterPay, '2026-12-15', '2027-01-03')).status).toBe('paid');

    // Next month, with 500 of new spending: 500 + the second instalment of 300; 2,400 still in EMIs.
    await spend(db, card, 50000, '2026-12-28');
    const jan = await getCardBill(db, await cardOf(db, card, '2027-01-16'), '2027-01-15', '2027-01-16');
    expect(jan.totalDueMinor).toBe(80000);
  });

  it('an EMI already running when the card was added: uses up the limit, each instalment joins its bill', async () => {
    const db = await makeMigratedDb();
    const card = await saveAccount(db, {
      name: 'SBI Card', type: 'credit_card', institution: '', last4: null,
      openingBalanceMinor: -200000, // owes 2,000 of regular spending; the running EMI is entered separately
      creditLimitMinor: 2000000, statementDay: 15, dueDay: 5, balanceAsOf: '2026-11-28',
    });
    await saveEmi(db, {
      accountId: card, name: 'Laptop', principalMinor: 295000, tenureMonths: 5, annualRateBp: 0,
      processingFeeMinor: 0, processingFeeMode: 'first', firstBillDate: '2026-12-15', startDate: '2026-11-28', purchaseTxId: null,
    });
    const emis = await listEmis(db, card);
    // Before the first instalment: 2,000 + the whole 2,950 still to be billed use up the limit.
    const now = await cardOf(db, card, '2026-11-29');
    expect(-now.balanceMinor + runningEmiBalanceMinor(emis, 15, '2026-11-29')).toBe(495000);

    // The December statement bills the first 590, recorded as a card charge.
    expect((await processDueEmis(db, '2026-12-16', () => 15)).chargesAdded).toBe(1);
    const c = await cardOf(db, card, '2026-12-16');
    expect(c.balanceMinor).toBe(-259000);
    expect(runningEmiBalanceMinor(emis, 15, '2026-12-16')).toBe(236000);
    const dec = await getCardBill(db, c, '2026-12-15', '2026-12-16');
    expect(dec.totalDueMinor).toBe(259000); // 2,000 + 590
    const [row] = await db.getAllAsync<{ note: string; amount_minor: number }>(
      `SELECT note, amount_minor FROM transactions WHERE dedupe_key LIKE 'emi-principal:%'`,
    );
    expect(row).toEqual({ note: 'Laptop EMI (1/5)', amount_minor: 59000 });
  });

  it('records interest and the processing fee on the statements that bill them, once', async () => {
    const { db, card } = await setup();
    const tv = await spend(db, card, 1200000, '2026-11-20', 'TV');
    await saveEmi(db, {
      accountId: card, name: 'TV', principalMinor: 1200000, tenureMonths: 12, annualRateBp: 1500,
      processingFeeMinor: 19900, processingFeeMode: 'first', firstBillDate: '2026-12-15', startDate: '2026-11-20', purchaseTxId: tv,
    });
    const dayOf = () => 15;
    const first = await processDueEmis(db, '2027-01-20', dayOf);
    expect(first.chargesAdded).toBe(3); // fee + interest for Dec and Jan
    expect((await processDueEmis(db, '2027-01-20', dayOf)).chargesAdded).toBe(0); // idempotent
    const rows = await db.getAllAsync<{ note: string; amount_minor: number; occurred_on: string; category_id: string }>(
      `SELECT note, amount_minor, occurred_on, category_id FROM transactions WHERE dedupe_key LIKE 'emi-%' ORDER BY occurred_on, note`,
    );
    expect(rows).toEqual([
      { note: 'TV EMI interest (1/12)', amount_minor: 15000, occurred_on: '2026-12-15', category_id: 'cat_emi' },
      { note: 'TV EMI processing fee', amount_minor: 19900, occurred_on: '2026-12-15', category_id: 'cat_emi' },
      { note: expect.stringMatching(/TV EMI interest \(2\/12\)/), amount_minor: expect.any(Number), occurred_on: '2027-01-15', category_id: 'cat_emi' },
    ]);
    // December's bill: first instalment (principal + interest) and the fee.
    const dec = await getCardBill(db, await cardOf(db, card, '2026-12-16'), '2026-12-15', '2026-12-16');
    expect(dec.totalDueMinor).toBe(108310 + 19900);
  });

  it('reports a finished EMI once, and it stops affecting bills', async () => {
    const { db, card } = await setup();
    const p = await spend(db, card, 90000, '2026-11-20', 'Earbuds');
    await saveEmi(db, {
      accountId: card, name: 'Earbuds', principalMinor: 90000, tenureMonths: 3, annualRateBp: 0,
      processingFeeMinor: 0, processingFeeMode: 'first', firstBillDate: '2026-12-15', startDate: '2026-11-20', purchaseTxId: p,
    });
    expect((await processDueEmis(db, '2027-01-20', () => 15)).completed).toHaveLength(0);
    const done = await processDueEmis(db, '2027-02-15', () => 15);
    expect(done.completed.map((e) => e.name)).toEqual(['Earbuds']);
    expect((await processDueEmis(db, '2027-03-01', () => 15)).completed).toHaveLength(0); // only once

    await pay(db, card, 90000, '2027-03-01'); // all three instalments paid
    const later = await getCardBill(db, await cardOf(db, card, '2027-03-16'), '2027-03-15', '2027-03-16');
    expect(later.totalDueMinor).toBe(0);
  });

  it('follows its purchase: deleting the purchase drops the EMI, undo brings it back', async () => {
    const { db, card } = await setup();
    const p = await spend(db, card, 300000, '2026-11-20', 'Phone');
    const id = await saveEmi(db, {
      accountId: card, name: 'Phone', principalMinor: 300000, tenureMonths: 10, annualRateBp: 0,
      processingFeeMinor: 0, processingFeeMode: 'first', firstBillDate: '2026-12-15', startDate: '2026-11-20', purchaseTxId: p,
    });
    await deleteTransaction(db, p);
    expect(await listEmis(db, card)).toHaveLength(0);
    await restoreTransaction(db, p);
    expect((await listEmis(db, card)).map((e) => e.id)).toEqual([id]);
    await deleteEmi(db, id);
    expect(await listEmis(db, card)).toHaveLength(0);
  });

  it('rejects invalid EMIs with a message', async () => {
    const { db, card } = await setup();
    await expect(
      saveEmi(db, {
        accountId: card, name: '', principalMinor: 100, tenureMonths: 3, annualRateBp: 0,
        processingFeeMinor: 0, processingFeeMode: 'first', firstBillDate: '2026-12-15', startDate: '2026-11-20', purchaseTxId: null,
      }),
    ).rejects.toThrow(/name/);
  });
});
