import type { Migration } from './migration-types';

/**
 * Schema changes for app version 1.9. Append only: a migration that has shipped must never be edited,
 * because devices that already ran it will not run it again. Tables here are local to the phone.
 */
export const V19_MIGRATIONS: readonly Migration[] = [
  // Year 1 snapshots: a frozen picture of the user's money on one day, kept as JSON so the shape can grow.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE snapshots (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        taken_on TEXT NOT NULL,
        data TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
    `);
  },
];

/** Tables created above (names only). They are cleared by "delete my data"; give each `id`, `updated_at`, `dirty` and `deleted_at` columns so backups include them. */
export const V19_TABLES: readonly string[] = ['snapshots'];
