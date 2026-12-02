import type { Category, Transaction } from '@/domain/types';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { buildSnapshotData, deleteSnapshot, listSnapshots, parseSnapshot } from '../snapshot';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

const categories: Category[] = [
  { id: 'cat_food', name: 'Food', kind: 'expense', icon: 'utensils', color: '#000' },
  { id: 'cat_fuel', name: 'Fuel', kind: 'expense', icon: 'fuel', color: '#000' },
];
let n = 0;
const tx = (kind: Transaction['kind'], amountMinor: number, occurredOn: string, categoryId: string | null = 'cat_food'): Transaction => ({
  id: `t${n++}`, kind, amountMinor, categoryId, accountId: null, toAccountId: null, note: '', occurredOn, occurredTime: null,
  source: 'manual', dedupeKey: null, createdAt: '', updatedAt: '',
});

describe('buildSnapshotData', () => {
  it('summarises the last 365 days and ignores older entries', () => {
    const data = buildSnapshotData({
      today: '2026-12-01',
      categories,
      assetsMinor: 80_000_00,
      debtMinor: 30_000_00,
      transactions: [
        tx('income', 60_000_00, '2026-11-01', null),
        tx('expense', 10_000_00, '2026-11-02', 'cat_food'),
        tx('expense', 5_000_00, '2026-11-03', 'cat_fuel'),
        tx('expense', 99_999_00, '2025-01-01', 'cat_food'), // outside the window
      ],
    });
    expect(data.transactionCount).toBe(3);
    expect(data.earnedMinor).toBe(60_000_00);
    expect(data.spentMinor).toBe(15_000_00);
    expect(data.savingsRatePct).toBe(75);
    expect(data.netWorthMinor).toBe(50_000_00);
    expect(data.firstEntryOn).toBe('2026-11-01');
    expect(data.topCategories).toEqual([
      { name: 'Food', totalMinor: 10_000_00 },
      { name: 'Fuel', totalMinor: 5_000_00 },
    ]);
  });

  it('copes with an empty history', () => {
    const data = buildSnapshotData({ today: '2026-12-01', categories, transactions: [], assetsMinor: 0, debtMinor: 0 });
    expect(data.savingsRatePct).toBeNull();
    expect(data.firstEntryOn).toBeNull();
    expect(data.topCategories).toEqual([]);
  });
});

describe('snapshot storage', () => {
  it('skips rows it cannot read', () => {
    expect(parseSnapshot({ id: 'a', label: 'x', taken_on: '2026-12-01', data: 'not json' })).toBeNull();
    expect(parseSnapshot({ id: 'a', label: 'x', taken_on: '2026-12-01', data: JSON.stringify({ version: 2 }) })).toBeNull();
  });

  it('stores, lists and deletes snapshots in the migrated database', async () => {
    const db = await makeMigratedDb();
    const data = buildSnapshotData({ today: '2026-12-01', categories, transactions: [], assetsMinor: 5, debtMinor: 2 });
    await db.runAsync(`INSERT INTO snapshots (id, label, taken_on, data, created_at, updated_at, dirty) VALUES ('s1', 'Year 1', '2026-12-01', ?, 'x', 'x', 1)`, [JSON.stringify(data)]);
    expect((await listSnapshots(db)).map((s) => [s.id, s.label, s.data.netWorthMinor])).toEqual([['s1', 'Year 1', 3]]);
    await deleteSnapshot(db, 's1');
    expect(await listSnapshots(db)).toEqual([]);
  });
});
