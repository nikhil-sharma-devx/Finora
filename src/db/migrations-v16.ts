import type { Migration } from './migration-types';

/**
 * Schema changes for app version 1.6. Append only: a migration that has shipped must never be edited,
 * because devices that already ran it will not run it again. Tables here are local to the phone.
 */
export const V16_MIGRATIONS: readonly Migration[] = [
  // CIBIL / credit score readings the user types in, to see the trend.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE credit_scores (
        id TEXT PRIMARY KEY NOT NULL,
        score INTEGER NOT NULL CHECK (score BETWEEN 300 AND 900),
        recorded_on TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX credit_scores_date_idx ON credit_scores (recorded_on);
    `);
  },
];

/** Tables created above (names only). They are cleared by "delete my data"; give each `id`, `updated_at`, `dirty` and `deleted_at` columns so backups include them. */
export const V16_TABLES: readonly string[] = ['credit_scores'];
