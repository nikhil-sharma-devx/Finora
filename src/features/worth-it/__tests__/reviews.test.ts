import { createTransaction } from '@/db/repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { answerCounts, answerReview, countDueReviews, dueWindow, listDueReviews, listRegrets, regretTotal, setWorthThreshold } from '../reviews';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const base = { kind: 'expense' as const, categoryId: 'cat_food', accountId: null, toAccountId: null, note: '', occurredTime: null };
const TODAY = '2026-12-10';

describe('worth it reviews', () => {
  it('uses a window from 30 days ago to 2 days ago', () => {
    expect(dueWindow(TODAY)).toEqual({ earliest: '2026-11-10', latest: '2026-12-08' });
  });

  it('lists only big-enough expenses that are 2 to 30 days old and unanswered', async () => {
    const db = await makeMigratedDb();
    const due = await createTransaction(db, { ...base, amountMinor: 60000, occurredOn: '2026-12-08', note: 'Shoes' });
    await createTransaction(db, { ...base, amountMinor: 60000, occurredOn: '2026-12-09' }); // too recent
    await createTransaction(db, { ...base, amountMinor: 40000, occurredOn: '2026-12-01' }); // under threshold
    await createTransaction(db, { ...base, amountMinor: 90000, occurredOn: '2026-10-01' }); // too old
    await createTransaction(db, { ...base, kind: 'income', categoryId: 'cat_salary', amountMinor: 900000, occurredOn: '2026-12-01' });
    expect((await listDueReviews(db, TODAY)).map((i) => i.transactionId)).toEqual([due]);
    expect(await countDueReviews(db, TODAY)).toBe(1);
  });

  it('honours a custom threshold', async () => {
    const db = await makeMigratedDb();
    await createTransaction(db, { ...base, amountMinor: 40000, occurredOn: '2026-12-01' });
    expect(await countDueReviews(db, TODAY)).toBe(0);
    await setWorthThreshold(db, 30000);
    expect(await countDueReviews(db, TODAY)).toBe(1);
    await expect(setWorthThreshold(db, 0)).rejects.toThrow();
  });

  it('removes answered spends from the due list, lets the answer change, and totals the regrets', async () => {
    const db = await makeMigratedDb();
    const a = await createTransaction(db, { ...base, amountMinor: 70000, occurredOn: '2026-12-01' });
    const b = await createTransaction(db, { ...base, amountMinor: 80000, occurredOn: '2026-12-02' });
    const c = await createTransaction(db, { ...base, amountMinor: 90000, occurredOn: '2026-12-03' });
    await answerReview(db, a, 'no');
    await answerReview(db, b, 'yes');
    await answerReview(db, c, 'meh');
    expect(await countDueReviews(db, TODAY)).toBe(0);
    expect(regretTotal(await listRegrets(db))).toBe(70000);
    await answerReview(db, c, 'no');
    await answerReview(db, b, 'meh');
    expect(regretTotal(await listRegrets(db))).toBe(160000);
    expect(await answerCounts(db)).toEqual({ yes: 0, meh: 1, no: 2 });
  });
});
