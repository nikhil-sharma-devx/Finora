import type { Migration } from './migration-types';

/**
 * Schema changes for app version 1.5. Append only: a migration that has shipped must never be edited,
 * because devices that already ran it will not run it again. Tables here are local to the phone.
 */
export const V15_MIGRATIONS: readonly Migration[] = [
  // Office reimbursement claims (cab, meals, WFH setup) that are still waiting to be paid back.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE reimbursements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        claimed_on TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'received')),
        received_on TEXT,
        tx_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX reimbursements_status_idx ON reimbursements (status, claimed_on);
    `);
  },
];

/** Tables created above (names only). They are cleared by "delete my data"; give each `id`, `updated_at`, `dirty` and `deleted_at` columns so backups include them. */
export const V15_TABLES: readonly string[] = ['reimbursements'];
