import { emitLocalChange } from '@/db/changes';
import { loadCategoryRules } from '@/db/planning-repository';
import { learnedCategory } from '@/domain/merchant';
import { makeMigratedDb } from '@/test-utils/sqlite';

import {
  captureMerchantText,
  clearOldCaptures,
  confirmCapture,
  countPendingCaptures,
  getCapture,
  insertCapture,
  listPendingCaptures,
  markCaptureIgnored,
  restoreCapture,
  type NewCapture,
} from '../captures-repository';
import { parseNotification } from '../parse-notification';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const GPAY = 'com.google.android.apps.nbu.paisa.user';
const MESSAGES = 'com.google.android.apps.messaging';
const T0 = new Date('2026-11-28T10:00:00.000Z');
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

function capture(source: string, text: string, postedAt = T0): NewCapture {
  const parsed = parseNotification(text);
  if (!parsed) throw new Error(`Not a payment: ${text}`);
  return { source, text, parsed, postedAt };
}

const gpayChai = capture(GPAY, 'You paid ₹20 to 9876543210@ybl');
const smsChai = capture(MESSAGES, 'Rs.20.00 debited from A/c XX1234 on 28-11-26 to VPA 9876543210@ybl (UPI Ref 412345678901)', minutes(1));

describe('captures repository', () => {
  beforeEach(() => jest.mocked(emitLocalChange).mockClear());

  it('inserts a pending capture and announces the change', async () => {
    const db = await makeMigratedDb();
    const id = await insertCapture(db, smsChai);
    expect(id).toMatch(/^cap-/);
    expect(emitLocalChange).toHaveBeenCalled();
    const [row] = await listPendingCaptures(db);
    expect(row).toMatchObject({
      id,
      source: MESSAGES,
      kind: 'expense',
      amountMinor: 2000,
      upiId: '9876543210@ybl',
      accountHint: '1234',
      status: 'pending',
      transactionId: null,
      postedAt: minutes(1).toISOString(),
    });
  });

  it('ignores the same notification drained twice', async () => {
    const db = await makeMigratedDb();
    expect(await insertCapture(db, gpayChai)).not.toBeNull();
    expect(await insertCapture(db, gpayChai)).toBeNull();
    expect(await countPendingCaptures(db)).toBe(1);
  });

  it('shows a payment once when both the bank SMS and the UPI app report it', async () => {
    const db = await makeMigratedDb();
    await insertCapture(db, gpayChai);
    expect(await insertCapture(db, smsChai)).toBeNull();
    expect(await countPendingCaptures(db)).toBe(1);
  });

  it('keeps the same amount outside the window, in the other direction, or as a different amount', async () => {
    const db = await makeMigratedDb();
    await insertCapture(db, gpayChai);
    expect(await insertCapture(db, capture(MESSAGES, 'Rs.20.00 debited from A/c XX1234 to VPA chai@ybl', minutes(11)))).not.toBeNull();
    expect(await insertCapture(db, capture(MESSAGES, 'Rs.20.00 credited to A/c XX1234 from VPA friend@ybl', minutes(2)))).not.toBeNull();
    expect(await insertCapture(db, capture(MESSAGES, 'Rs.25.00 debited from A/c XX1234 to VPA chai@ybl', minutes(2)))).not.toBeNull();
    expect(await countPendingCaptures(db)).toBe(4);
  });

  it('keeps two payments of the same amount from the same app', async () => {
    const db = await makeMigratedDb();
    await insertCapture(db, gpayChai);
    expect(await insertCapture(db, capture(GPAY, 'You paid ₹20 to Ramesh Auto', minutes(3)))).not.toBeNull();
    expect(await countPendingCaptures(db)).toBe(2);
  });

  it('keeps two bank SMS with different reference numbers', async () => {
    const db = await makeMigratedDb();
    await insertCapture(db, smsChai);
    const other = capture('com.samsung.android.messaging', 'Rs.20.00 debited from A/c XX1234 to VPA tea@ybl (UPI Ref 498765432109)', minutes(2));
    expect(await insertCapture(db, other)).not.toBeNull();
  });

  it('ignores with undo', async () => {
    const db = await makeMigratedDb();
    const id = (await insertCapture(db, gpayChai))!;
    await markCaptureIgnored(db, id);
    expect(await listPendingCaptures(db)).toEqual([]);
    expect((await getCapture(db, id))?.status).toBe('ignored');
    await restoreCapture(db, id);
    expect((await listPendingCaptures(db)).map((c) => c.id)).toEqual([id]);
  });

  it('confirms a capture with its transaction and learns the category for the UPI ID', async () => {
    const db = await makeMigratedDb();
    const id = (await insertCapture(db, smsChai))!;
    await confirmCapture(db, id, 'tx-1', 'cat_food', 'expense');
    expect(await getCapture(db, id)).toMatchObject({ status: 'added', transactionId: 'tx-1' });
    const rules = await loadCategoryRules(db);
    // A later payment to the same person, worded differently, gets the category.
    expect(learnedCategory(rules, 'Paid ₹30 to 9876543210@ybl', 'expense')).toBe('cat_food');
  });

  it('does not learn the fallback "Other" category', async () => {
    const db = await makeMigratedDb();
    const id = (await insertCapture(db, smsChai))!;
    await confirmCapture(db, id, 'tx-1', 'cat_other_expense', 'expense');
    expect((await loadCategoryRules(db)).size).toBe(0);
  });

  it('clears old decided captures but keeps pending ones', async () => {
    const db = await makeMigratedDb();
    const old = new Date('2026-10-01T10:00:00.000Z');
    const ignored = (await insertCapture(db, capture(GPAY, 'You paid ₹50 to a@ybl', old)))!;
    const pending = (await insertCapture(db, capture(GPAY, 'You paid ₹60 to b@ybl', old)))!;
    const recent = (await insertCapture(db, capture(GPAY, 'You paid ₹70 to c@ybl', T0)))!;
    await markCaptureIgnored(db, ignored);
    await markCaptureIgnored(db, recent);
    expect(await clearOldCaptures(db, T0)).toBe(1);
    expect(await getCapture(db, ignored)).toBeNull();
    expect(await getCapture(db, pending)).not.toBeNull();
    expect(await getCapture(db, recent)).not.toBeNull();
  });

  it('builds the merchant text from the payee and UPI ID', () => {
    expect(captureMerchantText({ payee: 'Ramesh', upiId: '98765@ybl', text: '' })).toBe('Ramesh (98765@ybl)');
    expect(captureMerchantText({ payee: null, upiId: '98765@ybl', text: '' })).toBe('98765@ybl');
    expect(captureMerchantText({ payee: 'AMAZON', upiId: null, text: '' })).toBe('AMAZON');
  });
});
