import { createTransaction } from '@/db/repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { computeNoSpendStreak, noSpendStreak } from '../no-spend';
import { STREAK_MILESTONES } from '../streak';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const base = { kind: 'expense' as const, categoryId: 'cat_food', accountId: null, toAccountId: null, note: '', amountMinor: 5000, occurredTime: null };
const TODAY = '2026-12-10';

describe('noSpendStreak (pure)', () => {
  it('counts the days back to the last expense, today included while it has none', () => {
    expect(noSpendStreak(new Set(['2026-12-06']), '2026-12-01', TODAY)).toBe(4); // 7, 8, 9, 10
  });

  it('is 0 once an expense is logged today', () => {
    expect(noSpendStreak(new Set([TODAY]), '2026-12-01', TODAY)).toBe(0);
  });

  it('does not count days before the first transaction, or anything with no transactions', () => {
    expect(noSpendStreak(new Set(), '2026-12-08', TODAY)).toBe(3);
    expect(noSpendStreak(new Set(), null, TODAY)).toBe(0);
    expect(noSpendStreak(new Set(), '2026-12-11', TODAY)).toBe(0);
  });
});

describe('computeNoSpendStreak', () => {
  it('ignores income, transfers and deleted expenses', async () => {
    const db = await makeMigratedDb();
    await createTransaction(db, { ...base, occurredOn: '2026-12-05' });
    await createTransaction(db, { ...base, kind: 'income', categoryId: 'cat_salary', occurredOn: '2026-12-08' });
    expect(await computeNoSpendStreak(db, TODAY)).toBe(5); // 6 .. 10
    const id = await createTransaction(db, { ...base, occurredOn: '2026-12-09' });
    expect(await computeNoSpendStreak(db, TODAY)).toBe(1);
    await db.runAsync(`UPDATE transactions SET deleted_at = ? WHERE id = ?`, ['2026-12-10T00:00:00Z', id]);
    expect(await computeNoSpendStreak(db, TODAY)).toBe(5);
  });

  it('is 0 with no transactions at all', async () => {
    expect(await computeNoSpendStreak(await makeMigratedDb(), TODAY)).toBe(0);
  });
});

describe('logging streak milestones', () => {
  it('are unchanged', () => {
    expect([...STREAK_MILESTONES]).toEqual([3, 7, 14, 30, 60, 100, 180, 365]);
  });
});
