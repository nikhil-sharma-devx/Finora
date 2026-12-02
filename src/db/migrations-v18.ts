import type { Migration } from './migration-types';

/**
 * Schema changes for app version 1.8. Append only: a migration that has shipped must never be edited,
 * because devices that already ran it will not run it again. Tables here are local to the phone.
 */
export const V18_MIGRATIONS: readonly Migration[] = [
  // Behaviour tools: "think it over" purchases, "was it worth it?" answers and the weekly journal.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE cooldown_items (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        note TEXT NOT NULL DEFAULT '',
        wanted_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'bought', 'skipped')),
        resolved_at TEXT,
        notification_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE worth_it_reviews (
        id TEXT PRIMARY KEY NOT NULL,
        transaction_id TEXT NOT NULL,
        answer TEXT NOT NULL CHECK (answer IN ('yes', 'meh', 'no')),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE UNIQUE INDEX worth_it_reviews_tx_idx ON worth_it_reviews (transaction_id);
      CREATE TABLE journal_entries (
        id TEXT PRIMARY KEY NOT NULL,
        week_start TEXT NOT NULL,
        spent_on TEXT NOT NULL DEFAULT '',
        feeling TEXT NOT NULL DEFAULT '',
        mood TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE UNIQUE INDEX journal_entries_week_idx ON journal_entries (week_start);
    `);
  },
];

/** Tables created above (names only). They are cleared by "delete my data"; give each `id`, `updated_at`, `dirty` and `deleted_at` columns so backups include them. */
export const V18_TABLES: readonly string[] = ['cooldown_items', 'worth_it_reviews', 'journal_entries'];
