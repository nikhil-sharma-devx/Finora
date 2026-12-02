/**
 * Exercises the real sync engine against a real SQLite database (Node's
 * built-in node:sqlite, running the app's actual migrations) and an in-memory
 * fake of the Supabase tables that applies the same rules as the Postgres
 * trigger in supabase/migrations: stale updates are ignored and the server
 * stamps server_updated_at.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateDatabase } from '@/db/migrations';

import { syncNow } from '../sync-engine';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

type Row = Record<string, unknown>;

function makeDb(): SQLiteDatabase {
  const raw = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, params: unknown[] = []) => {
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getAllAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, params: unknown[] = []) => raw.prepare(sql).get(...params) ?? null,
    withTransactionAsync: async (task: () => Promise<void>) => {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return db as unknown as SQLiteDatabase;
}

const TIMESTAMP_COLUMNS = ['created_at', 'updated_at', 'deleted_at', 'server_updated_at', 'wanted_at', 'resolved_at'];
/** Postgres returns timestamptz as "...+00:00", not "...Z". */
const pgFormat = (iso: unknown) => (typeof iso === 'string' ? new Date(iso).toISOString().replace('Z', '+00:00') : iso);

class FakeServer {
  tables: Record<string, Map<string, Row>> = {
    categories: new Map(),
    accounts: new Map(),
    transactions: new Map(),
    budgets: new Map(),
    card_statements: new Map(),
    recurring_rules: new Map(),
    category_rules: new Map(),
    goals: new Map(),
    loans: new Map(),
    templates: new Map(),
    people: new Map(),
    splits: new Map(),
    split_shares: new Map(),
    settlements: new Map(),
    card_emis: new Map(),
    card_settings: new Map(),
    reimbursements: new Map(),
    credit_scores: new Map(),
    cooldown_items: new Map(),
    worth_it_reviews: new Map(),
    journal_entries: new Map(),
    snapshots: new Map(),
    udhar_entries: new Map(),
    udhar_payments: new Map(),
  };
  private tick = 0;
  /** Runs during an upload, to simulate the user editing while a sync is in flight. */
  onUpsert: ((table: string) => Promise<void>) | null = null;

  client(userId: string): SupabaseClient {
    return { from: (table: string) => this.query(table, userId) } as unknown as SupabaseClient;
  }

  private stamp() {
    this.tick += 1;
    return new Date(Date.UTC(2026, 10, 27, 0, 0, 0, this.tick)).toISOString();
  }

  private query(table: string, userId: string) {
    const store = this.tables[table];
    let since = '';
    let from = 0;
    let to = Infinity;
    let columns: string[] = [];
    const builder = {
      upsert: async (rows: Row[]) => {
        await this.onUpsert?.(table);
        for (const row of rows) {
          if (row.user_id !== userId) return { error: { message: 'RLS violation' } };
          const key = `${row.user_id}:${row.id}`;
          const existing = store.get(key);
          if (existing && Date.parse(String(row.updated_at)) < Date.parse(String(existing.updated_at))) continue;
          store.set(key, { ...row, server_updated_at: this.stamp() });
        }
        return { error: null };
      },
      select: (cols: string) => {
        columns = cols.split(',').map((c) => c.trim());
        return builder;
      },
      gte: (_col: string, value: string) => {
        since = value;
        return builder;
      },
      order: () => builder,
      range: (start: number, end: number) => {
        from = start;
        to = end;
        return builder;
      },
      then: (resolve: (r: { data: Row[]; error: null }) => void) => {
        const rows = [...store.values()]
          .filter((r) => r.user_id === userId && Date.parse(String(r.server_updated_at)) >= Date.parse(since))
          .sort((a, b) => String(a.server_updated_at).localeCompare(String(b.server_updated_at)) || String(a.id).localeCompare(String(b.id)))
          .slice(from, to + 1)
          .map((r) => Object.fromEntries(columns.map((c) => [c, TIMESTAMP_COLUMNS.includes(c) ? pgFormat(r[c]) : r[c]])));
        resolve({ data: rows, error: null });
      },
    };
    return builder;
  }
}

const USER = '11111111-1111-1111-1111-111111111111';

async function device(): Promise<SQLiteDatabase> {
  const db = makeDb();
  await migrateDatabase(db);
  return db;
}

async function addTx(db: SQLiteDatabase, id: string, amountMinor: number, updatedAt: string) {
  await db.runAsync(
    `INSERT INTO transactions (id, kind, amount_minor, category_id, note, occurred_on, created_at, updated_at, dirty)
     VALUES (?, 'expense', ?, 'cat_food', '', '2026-11-27', ?, ?, 1)`,
    [id, amountMinor, updatedAt, updatedAt],
  );
}

async function editTx(db: SQLiteDatabase, id: string, amountMinor: number, updatedAt: string) {
  await db.runAsync(`UPDATE transactions SET amount_minor = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [amountMinor, updatedAt, id]);
}

const getTx = (db: SQLiteDatabase, id: string) =>
  db.getFirstAsync<{ amount_minor: number; dirty: number; deleted_at: string | null; updated_at: string }>(
    `SELECT amount_minor, dirty, deleted_at, updated_at FROM transactions WHERE id = ?`,
    [id],
  );

describe('syncNow', () => {
  it('uploads local data (including default categories) and clears the dirty flags', async () => {
    const server = new FakeServer();
    const phone = await device();
    await addTx(phone, 'tx1', 45000, '2026-11-27T10:00:00.000Z');

    await syncNow(phone, server.client(USER), USER);

    expect(server.tables.transactions.get(`${USER}:tx1`)).toMatchObject({ amount_minor: 45000, user_id: USER });
    expect(server.tables.categories.size).toBeGreaterThan(10);
    expect((await getTx(phone, 'tx1'))?.dirty).toBe(0);
  });

  it('brings a second phone up to date and propagates edits and deletes both ways', async () => {
    const server = new FakeServer();
    const [a, b] = [await device(), await device()];
    await addTx(a, 'tx1', 45000, '2026-11-27T10:00:00.000Z');
    await syncNow(a, server.client(USER), USER);

    await syncNow(b, server.client(USER), USER);
    expect((await getTx(b, 'tx1'))?.amount_minor).toBe(45000);
    // Timestamps from Postgres are stored back in the app's own format.
    expect((await getTx(b, 'tx1'))?.updated_at).toBe('2026-11-27T10:00:00.000Z');

    await editTx(b, 'tx1', 50000, '2026-11-27T11:00:00.000Z');
    await syncNow(b, server.client(USER), USER);
    await syncNow(a, server.client(USER), USER);
    expect((await getTx(a, 'tx1'))?.amount_minor).toBe(50000);

    await a.runAsync(`UPDATE transactions SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = 'tx1'`, [
      '2026-11-27T12:00:00.000Z',
      '2026-11-27T12:00:00.000Z',
    ]);
    await syncNow(a, server.client(USER), USER);
    await syncNow(b, server.client(USER), USER);
    expect((await getTx(b, 'tx1'))?.deleted_at).toBe('2026-11-27T12:00:00.000Z');
  });

  it('resolves a conflict by keeping the most recent edit, whichever phone syncs first', async () => {
    const server = new FakeServer();
    const [a, b] = [await device(), await device()];
    await addTx(a, 'tx1', 100, '2026-11-27T10:00:00.000Z');
    await syncNow(a, server.client(USER), USER);
    await syncNow(b, server.client(USER), USER);

    // Both edit offline; A's edit is newer, but B syncs first.
    await editTx(a, 'tx1', 300, '2026-11-27T12:00:00.000Z');
    await editTx(b, 'tx1', 200, '2026-11-27T11:00:00.000Z');
    await syncNow(b, server.client(USER), USER);
    await syncNow(a, server.client(USER), USER);
    await syncNow(b, server.client(USER), USER);

    expect((await getTx(a, 'tx1'))?.amount_minor).toBe(300);
    expect((await getTx(b, 'tx1'))?.amount_minor).toBe(300);
    expect(server.tables.transactions.get(`${USER}:tx1`)?.amount_minor).toBe(300);
  });

  it('keeps a row dirty when it is edited while its upload is in flight', async () => {
    const server = new FakeServer();
    const phone = await device();
    await addTx(phone, 'tx1', 100, '2026-11-27T10:00:00.000Z');

    server.onUpsert = async (table) => {
      if (table !== 'transactions') return;
      server.onUpsert = null;
      await editTx(phone, 'tx1', 999, '2026-11-27T10:00:05.000Z');
    };
    await syncNow(phone, server.client(USER), USER);

    const row = await getTx(phone, 'tx1');
    expect(row).toMatchObject({ amount_minor: 999, dirty: 1 });
    await syncNow(phone, server.client(USER), USER);
    expect(server.tables.transactions.get(`${USER}:tx1`)?.amount_minor).toBe(999);
  });

  it('syncs accounts, transfers and confirmed card bills to another phone', async () => {
    const server = new FakeServer();
    const [a, b] = [await device(), await device()];
    const t = '2026-11-27T10:00:00.000Z';
    await a.runAsync(
      `INSERT INTO accounts (id, name, type, institution, last4, opening_balance_minor, credit_limit_minor, statement_day, due_day, color, created_at, updated_at)
       VALUES ('card1', 'ICICI', 'credit_card', 'ICICI Bank', '9876', 0, 20000000, 15, 5, '#7C3AED', ?, ?),
              ('bank1', 'HDFC', 'bank', 'HDFC Bank', NULL, 5000000, NULL, NULL, NULL, '#0F766E', ?, ?)`,
      [t, t, t, t],
    );
    await a.runAsync(
      `INSERT INTO transactions (id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on, created_at, updated_at)
       VALUES ('pay1', 'transfer', 150000, NULL, 'bank1', 'card1', 'Card bill', '2026-11-25', ?, ?)`,
      [t, t],
    );
    await a.runAsync(
      `INSERT INTO card_statements (id, account_id, statement_date, amount_minor, min_due_minor, created_at, updated_at)
       VALUES ('stmt-card1-2026-11-15', 'card1', '2026-11-15', 312000, 15600, ?, ?)`,
      [t, t],
    );

    await syncNow(a, server.client(USER), USER);
    await syncNow(b, server.client(USER), USER);

    expect(await b.getFirstAsync(`SELECT statement_day, due_day, last4 FROM accounts WHERE id = 'card1'`)).toEqual({
      statement_day: 15,
      due_day: 5,
      last4: '9876',
    });
    expect(await b.getFirstAsync(`SELECT kind, category_id, account_id, to_account_id FROM transactions WHERE id = 'pay1'`)).toEqual({
      kind: 'transfer',
      category_id: null,
      account_id: 'bank1',
      to_account_id: 'card1',
    });
    expect(await b.getFirstAsync(`SELECT amount_minor, min_due_minor FROM card_statements`)).toEqual({
      amount_minor: 312000,
      min_due_minor: 15600,
    });
  });

  it('reports whether a sync brought in changes', async () => {
    const server = new FakeServer();
    const [a, b] = [await device(), await device()];
    await syncNow(a, server.client(USER), USER);
    await syncNow(b, server.client(USER), USER);

    await addTx(a, 'tx1', 100, '2026-11-27T10:00:00.000Z');
    await syncNow(a, server.client(USER), USER);
    expect((await syncNow(b, server.client(USER), USER)).pulledChanges).toBe(true);
  });
});
