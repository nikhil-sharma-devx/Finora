import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';

/**
 * Two-way sync between the on-device SQLite database and Supabase.
 *
 * - Every local write sets dirty = 1. Push uploads dirty rows, then clears the
 *   flag only if the row was not edited again while the upload was in flight.
 * - Pull downloads rows whose server_updated_at (a server clock, immune to
 *   wrong phone clocks) is newer than the last pull.
 * - Conflicts are last-write-wins on updated_at, enforced on both sides: the
 *   server ignores stale updates, and a pull never overwrites a newer local edit.
 * - Deletes are soft (deleted_at), so they sync like any other edit.
 */

interface TableSpec {
  name:
    | 'categories'
    | 'accounts'
    | 'transactions'
    | 'budgets'
    | 'card_statements'
    | 'recurring_rules'
    | 'category_rules'
    | 'goals'
    | 'loans'
    | 'templates'
    | 'people'
    | 'splits'
    | 'split_shares'
    | 'settlements'
    | 'card_emis'
    | 'card_settings'
    | 'reimbursements'
    | 'credit_scores'
    | 'cooldown_items'
    | 'worth_it_reviews'
    | 'journal_entries'
    | 'snapshots';
  columns: readonly string[];
  timestamps: readonly string[];
  /** A column that is unique on the phone (e.g. one answer per transaction). A pulled row with another id but the same value replaces the local twin. */
  uniqueKey?: string;
}

// Parents first: categories and accounts before the rows that reference them.
const TABLES: readonly TableSpec[] = [
  {
    name: 'categories',
    columns: ['id', 'name', 'kind', 'icon', 'color', 'sort_order', 'bucket', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'accounts',
    columns: [
      'id',
      'name',
      'type',
      'institution',
      'last4',
      'opening_balance_minor',
      'credit_limit_minor',
      'statement_day',
      'due_day',
      'balance_as_of',
      'balance_set_at',
      'color',
      'sort_order',
      'archived_at',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at', 'balance_set_at', 'archived_at'],
  },
  {
    name: 'transactions',
    columns: [
      'id',
      'kind',
      'amount_minor',
      'category_id',
      'account_id',
      'to_account_id',
      'note',
      'occurred_on',
      'occurred_time',
      'source',
      'dedupe_key',
      'created_at',
      'updated_at',
      'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'budgets',
    columns: ['id', 'category_id', 'amount_minor', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'card_statements',
    columns: ['id', 'account_id', 'statement_date', 'amount_minor', 'min_due_minor', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'recurring_rules',
    columns: [
      'id', 'name', 'kind', 'amount_minor', 'category_id', 'account_id', 'to_account_id', 'frequency', 'anchor_date', 'end_date',
      'next_due', 'mode', 'note', 'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'category_rules',
    columns: ['id', 'merchant_key', 'kind', 'category_id', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'goals',
    columns: ['id', 'name', 'icon', 'color', 'target_minor', 'target_date', 'saved_minor', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'loans',
    columns: [
      'id', 'name', 'lender', 'principal_minor', 'annual_rate_bp', 'tenure_months', 'first_emi_date', 'account_id', 'emi_overrides',
      'processing_fee_minor', 'processing_fee_mode', 'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'templates',
    columns: [
      'id', 'name', 'kind', 'amount_minor', 'category_id', 'account_id', 'to_account_id', 'note', 'sort_order',
      'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'people',
    columns: ['id', 'name', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'splits',
    columns: [
      'id', 'title', 'occurred_on', 'total_minor', 'my_share_minor', 'paid_by', 'category_id', 'account_id', 'expense_tx_id',
      'lent_tx_id', 'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'split_shares',
    columns: ['id', 'split_id', 'person_id', 'amount_minor', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'settlements',
    columns: ['id', 'person_id', 'amount_minor', 'occurred_on', 'account_id', 'transfer_tx_id', 'note', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'card_emis',
    columns: [
      'id', 'account_id', 'name', 'principal_minor', 'tenure_months', 'annual_rate_bp', 'processing_fee_minor', 'processing_fee_mode', 'first_bill_date',
      'start_date', 'purchase_tx_id', 'completed_notified', 'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'card_settings',
    columns: [
      'id', 'comfort_limit_pct', 'reward_points', 'reward_points_as_of', 'earn_rate_x100', 'point_value_x100', 'expiring_points',
      'points_expire_on', 'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'reimbursements',
    columns: [
      'id', 'title', 'amount_minor', 'claimed_on', 'status', 'received_on', 'tx_id', 'note', 'created_at', 'updated_at', 'deleted_at',
    ],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'credit_scores',
    columns: ['id', 'score', 'recorded_on', 'reason', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'cooldown_items',
    columns: [
      'id', 'name', 'amount_minor', 'note', 'wanted_at', 'status', 'resolved_at', 'notification_id', 'created_at', 'updated_at',
      'deleted_at',
    ],
    timestamps: ['wanted_at', 'resolved_at', 'created_at', 'updated_at', 'deleted_at'],
  },
  {
    name: 'worth_it_reviews',
    columns: ['id', 'transaction_id', 'answer', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
    uniqueKey: 'transaction_id',
  },
  {
    name: 'journal_entries',
    columns: ['id', 'week_start', 'spent_on', 'feeling', 'mood', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
    uniqueKey: 'week_start',
  },
  {
    name: 'snapshots',
    columns: ['id', 'label', 'taken_on', 'data', 'created_at', 'updated_at', 'deleted_at'],
    timestamps: ['created_at', 'updated_at', 'deleted_at'],
  },
];

/** The synced tables, parents first, with the columns that travel to the server. */
export const SYNC_TABLES: readonly { name: string; columns: readonly string[] }[] = TABLES;

const PUSH_BATCH = 200;
const PULL_PAGE = 1000;

type Row = Record<string, SQLiteBindValue>;

/** Postgres returns "2026-11-27T10:00:00.123+00:00"; store the same instant as the app's ISO format. */
function normalizeTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const ms = Date.parse(String(value));
  return Number.isNaN(ms) ? String(value) : new Date(ms).toISOString();
}

async function pushTable(db: SQLiteDatabase, supabase: SupabaseClient, userId: string, table: TableSpec) {
  const columnList = table.columns.join(', ');
  for (;;) {
    const rows = await db.getAllAsync<Row>(
      `SELECT ${columnList} FROM ${table.name} WHERE dirty = 1 ORDER BY updated_at LIMIT ${PUSH_BATCH}`,
    );
    if (rows.length === 0) return;

    const { error } = await supabase
      .from(table.name)
      .upsert(rows.map((row) => ({ ...row, user_id: userId })), { onConflict: 'user_id,id' });
    if (error) throw new Error(`Upload of ${table.name} failed: ${error.message}`);

    await db.withTransactionAsync(async () => {
      for (const row of rows) {
        await db.runAsync(`UPDATE ${table.name} SET dirty = 0 WHERE id = ? AND updated_at = ?`, [
          row.id,
          row.updated_at,
        ]);
      }
    });
    if (rows.length < PUSH_BATCH) return;
  }
}

/** Returns how many rows were written locally. */
async function pullTable(db: SQLiteDatabase, supabase: SupabaseClient, table: TableSpec): Promise<number> {
  const cursorKey = `sync_pulled_at:${table.name}`;
  const since = (await getSetting(db, cursorKey)) ?? '1970-01-01T00:00:00Z';
  const columnList = table.columns.join(', ');
  const placeholders = table.columns.map(() => '?').join(', ');
  const updates = table.columns
    .filter((c) => c !== 'id')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');

  let cursor = since;
  let applied = 0;
  for (let offset = 0; ; offset += PULL_PAGE) {
    // gte + idempotent merge: rows sharing the cursor timestamp are re-read rather than missed.
    const { data, error } = await supabase
      .from(table.name)
      .select(`${columnList}, server_updated_at`)
      .gte('server_updated_at', since)
      .order('server_updated_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PULL_PAGE - 1);
    if (error) throw new Error(`Download of ${table.name} failed: ${error.message}`);
    const remoteRows = (data ?? []) as unknown as Record<string, unknown>[];

    await db.withTransactionAsync(async () => {
      for (const remote of remoteRows) {
        const local = await db.getFirstAsync<{ dirty: number; updated_at: string }>(
          `SELECT dirty, updated_at FROM ${table.name} WHERE id = ?`,
          [remote.id as string],
        );
        const remoteUpdated = Date.parse(String(remote.updated_at));
        if (local?.dirty === 1 && Date.parse(local.updated_at) > remoteUpdated) continue; // our newer edit wins

        // The same business key under another id (written on two phones): keep the newer of the two, never fail the sync.
        if (table.uniqueKey && remote[table.uniqueKey] !== undefined && remote[table.uniqueKey] !== null) {
          const twin = await db.getFirstAsync<{ id: string; updated_at: string }>(
            `SELECT id, updated_at FROM ${table.name} WHERE ${table.uniqueKey} = ? AND id != ?`,
            [remote[table.uniqueKey] as SQLiteBindValue, remote.id as string],
          );
          if (twin) {
            if (Date.parse(twin.updated_at) > remoteUpdated) continue;
            await db.runAsync(`DELETE FROM ${table.name} WHERE id = ?`, [twin.id]);
          }
        }

        const values = table.columns.map((column) => {
          const value = remote[column];
          if (table.timestamps.includes(column)) return normalizeTimestamp(value);
          return (value ?? null) as SQLiteBindValue;
        });
        await db.runAsync(
          `INSERT INTO ${table.name} (${columnList}, dirty) VALUES (${placeholders}, 0)
           ON CONFLICT (id) DO UPDATE SET ${updates}, dirty = 0`,
          values,
        );
        applied++;
      }
    });

    const last = remoteRows.at(-1);
    if (last) cursor = String(last.server_updated_at);
    if (remoteRows.length < PULL_PAGE) break;
  }

  if (cursor !== since) await setSetting(db, cursorKey, cursor);
  return applied;
}

/** Runs one full push-then-pull cycle. Throws on network or permission errors. */
export async function syncNow(db: SQLiteDatabase, supabase: SupabaseClient, userId: string): Promise<{ pulledChanges: boolean }> {
  for (const table of TABLES) await pushTable(db, supabase, userId, table);

  let applied = 0;
  for (const table of TABLES) applied += await pullTable(db, supabase, table);

  await setSetting(db, 'sync_last_synced_at', new Date().toISOString());
  return { pulledChanges: applied > 0 };
}
