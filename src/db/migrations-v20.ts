import type { Migration } from './migration-types';

/**
 * Schema changes for app version 1.11. Append only: a migration that has shipped must never be edited,
 * because devices that already ran it will not run it again.
 */
export const V20_MIGRATIONS: readonly Migration[] = [
  // Udhar ledger: money lent to or borrowed from someone, and each part-payment back. Both carry the account the money
  // moved through (NULL = cash that is not tracked), so a loan taken into UPI can be returned from cash.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE udhar_entries (
        id TEXT PRIMARY KEY NOT NULL,
        person_name TEXT NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('lent', 'borrowed')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        occurred_on TEXT NOT NULL,
        account_id TEXT,
        tx_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX ix_udhar_entries_person ON udhar_entries (person_name);

      CREATE TABLE udhar_payments (
        id TEXT PRIMARY KEY NOT NULL,
        entry_id TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        occurred_on TEXT NOT NULL,
        account_id TEXT,
        tx_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX ix_udhar_payments_entry ON udhar_payments (entry_id);
    `);
  },
];

/** Tables created above (names only), cleared by "delete my data". */
export const V20_TABLES: readonly string[] = ['udhar_entries', 'udhar_payments'];
