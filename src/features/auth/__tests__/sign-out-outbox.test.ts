import type { SupabaseClient } from '@supabase/supabase-js';

import { makeMigratedDb } from '@/test-utils/sqlite';

import { captureOutbox, countOutbox, deliverOutbox, mergeOutboxes, pruneOutboxes, type Outbox, type OutboxStore } from '../sign-out-outbox';

jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));
jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));

function memoryStore() {
  const boxes = new Map<string, Outbox>();
  const store: OutboxStore = {
    read: async (userId) => structuredClone(boxes.get(userId) ?? null),
    write: async (outbox) => void boxes.set(outbox.userId, structuredClone(outbox)),
    remove: (userId) => void boxes.delete(userId),
    userIds: () => [...boxes.keys()],
  };
  return { store, boxes };
}

/** A fake Supabase client that records uploads; "failOn" makes a table's upload fail. */
function fakeClient(failOn?: string) {
  const upserts: { table: string; rows: Record<string, unknown>[] }[] = [];
  const client = {
    from: (table: string) => ({
      upsert: async (rows: Record<string, unknown>[]) => {
        if (table === failOn) return { error: { message: 'Network request failed' } };
        upserts.push({ table, rows });
        return { error: null };
      },
    }),
  } as unknown as SupabaseClient;
  return { client, upserts };
}

const now = '2026-11-28T10:00:00.000Z';

async function addExpense(db: Awaited<ReturnType<typeof makeMigratedDb>>, id: string, dirty = 1) {
  await db.runAsync(
    `INSERT INTO transactions (id, kind, amount_minor, category_id, note, occurred_on, source, created_at, updated_at, dirty)
     VALUES (?, 'expense', 5000, 'cat_food', 'chai', '2026-11-28', 'manual', ?, ?, ?)`,
    [id, now, now, dirty],
  );
}

describe('sign-out outbox', () => {
  it('keeps only unsynced rows, under the account id', async () => {
    const db = await makeMigratedDb();
    await db.runAsync(`UPDATE categories SET dirty = 0`);
    await addExpense(db, 'tx-synced', 0);
    await addExpense(db, 'tx-offline');
    const { store, boxes } = memoryStore();

    expect(await captureOutbox(db, 'user-a', store)).toBe(1);
    const box = boxes.get('user-a')!;
    expect(Object.keys(box.tables)).toEqual(['transactions']);
    expect(box.tables.transactions.map((r) => r.id)).toEqual(['tx-offline']);
  });

  it('keeps nothing when everything is synced', async () => {
    const db = await makeMigratedDb();
    await db.runAsync(`UPDATE categories SET dirty = 0`);
    await addExpense(db, 'tx', 0);
    const { store, boxes } = memoryStore();
    expect(await captureOutbox(db, 'user-a', store)).toBe(0);
    expect(boxes.size).toBe(0);
  });

  it('uploads to the same account, parents first, then deletes the outbox', async () => {
    const { store, boxes } = memoryStore();
    await store.write({
      userId: 'user-a',
      createdAt: now,
      tables: { transactions: [{ id: 'tx', updated_at: now }], categories: [{ id: 'cat', updated_at: now }] },
    });
    const { client, upserts } = fakeClient();

    expect(await deliverOutbox(client, 'user-a', store)).toBe(true);
    expect(upserts.map((u) => u.table)).toEqual(['categories', 'transactions']);
    expect(upserts.flatMap((u) => u.rows).every((r) => r.user_id === 'user-a')).toBe(true);
    expect(boxes.size).toBe(0);
  });

  it('uploads only the columns synced today', async () => {
    const { store } = memoryStore();
    await store.write({ userId: 'u', createdAt: now, tables: { transactions: [{ id: 'tx', updated_at: now, receipt: 'old.jpg' }] } });
    const { client, upserts } = fakeClient();
    await deliverOutbox(client, 'u', store);
    expect(upserts[0].rows[0]).not.toHaveProperty('receipt');
  });

  it('keeps the outbox when the upload fails, for a retry', async () => {
    const { store, boxes } = memoryStore();
    await store.write({ userId: 'user-a', createdAt: now, tables: { transactions: [{ id: 'tx', updated_at: now }] } });
    await expect(deliverOutbox(fakeClient('transactions').client, 'user-a', store)).rejects.toThrow('Network');
    expect(boxes.has('user-a')).toBe(true);
  });

  it('merges a second offline sign-out of the same account; the newer edit wins', () => {
    const older: Outbox = {
      userId: 'u',
      createdAt: '2026-11-01T00:00:00.000Z',
      tables: { transactions: [{ id: 'a', note: 'old', updated_at: '2026-11-01T00:00:00.000Z' }, { id: 'b', updated_at: now }] },
    };
    const newer: Outbox = { userId: 'u', createdAt: now, tables: { transactions: [{ id: 'a', note: 'new', updated_at: now }] } };
    const merged = mergeOutboxes(older, newer);
    expect(merged.tables.transactions).toEqual([{ id: 'a', note: 'new', updated_at: now }, { id: 'b', updated_at: now }]);
    expect(merged.createdAt).toBe(older.createdAt); // age counts from the first sign-out
    expect(countOutbox(merged)).toBe(2);
  });

  it('deletes outboxes that could not be delivered within 30 days', async () => {
    const { store, boxes } = memoryStore();
    await store.write({ userId: 'old', createdAt: '2026-10-01T00:00:00.000Z', tables: { goals: [{ id: 'g' }] } });
    await store.write({ userId: 'recent', createdAt: '2026-11-20T00:00:00.000Z', tables: { goals: [{ id: 'g' }] } });
    await pruneOutboxes(store, Date.parse(now));
    expect([...boxes.keys()]).toEqual(['recent']);
  });
});
