import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_CATEGORIES } from '@/domain/categories';

import { importedTransactionId } from './ids';
import type { Migration } from './migration-types';
import { V15_MIGRATIONS } from './migrations-v15';
import { V16_MIGRATIONS } from './migrations-v16';
import { V17_MIGRATIONS } from './migrations-v17';
import { V18_MIGRATIONS } from './migrations-v18';
import { V19_MIGRATIONS } from './migrations-v19';
import { V20_MIGRATIONS } from './migrations-v20';

export const DATABASE_NAME = 'finora.db';

/**
 * Every synced table has text UUID ids, updated_at and a soft-delete
 * deleted_at column, so Phase 2 cloud sync can merge rows by timestamp.
 */
const BASE_MIGRATIONS: readonly Migration[] = [
  async (db) => {
    await db.execAsync(`
      CREATE TABLE categories (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
        icon TEXT NOT NULL,
        color TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE TABLE transactions (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        category_id TEXT NOT NULL REFERENCES categories (id),
        note TEXT NOT NULL DEFAULT '',
        occurred_on TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
        dedupe_key TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT
      );

      CREATE INDEX ix_transactions_occurred_on ON transactions (occurred_on) WHERE deleted_at IS NULL;
      -- Deliberately includes deleted rows: a statement line the user deleted must not come back on re-import.
      CREATE UNIQUE INDEX ux_transactions_dedupe_key ON transactions (dedupe_key) WHERE dedupe_key IS NOT NULL;

      CREATE TABLE settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `);

    const now = new Date().toISOString();
    for (const [index, c] of DEFAULT_CATEGORIES.entries()) {
      await db.runAsync(
        `INSERT INTO categories (id, name, kind, icon, color, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [c.id, c.name, c.kind, c.icon, c.color, index, now, now],
      );
    }
  },

  // v2: cloud sync bookkeeping and budgets.
  async (db) => {
    await db.execAsync(`
      ALTER TABLE categories ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE transactions ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
      CREATE INDEX ix_categories_dirty ON categories (dirty) WHERE dirty = 1;
      CREATE INDEX ix_transactions_dirty ON transactions (dirty) WHERE dirty = 1;

      -- One budget per category (or category_id NULL for the overall monthly budget).
      CREATE TABLE budgets (
        id TEXT PRIMARY KEY NOT NULL,
        category_id TEXT REFERENCES categories (id),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
    `);

    // Imported rows get ids derived from their statement line, so the same line imported
    // on two devices becomes one row in the cloud instead of a duplicate.
    const imported = await db.getAllAsync<{ id: string; dedupe_key: string }>(
      `SELECT id, dedupe_key FROM transactions WHERE dedupe_key IS NOT NULL`,
    );
    for (const row of imported) {
      await db.runAsync(`UPDATE transactions SET id = ? WHERE id = ?`, [await importedTransactionId(row.dedupe_key), row.id]);
    }
  },

  // v3: accounts (bank, credit card, cash, wallet), transfers, and credit card statements.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('bank', 'credit_card', 'cash', 'wallet')),
        institution TEXT NOT NULL DEFAULT '',
        last4 TEXT,
        opening_balance_minor INTEGER NOT NULL DEFAULT 0,
        credit_limit_minor INTEGER,
        statement_day INTEGER CHECK (statement_day BETWEEN 1 AND 31),
        due_day INTEGER CHECK (due_day BETWEEN 1 AND 31),
        color TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX ix_accounts_dirty ON accounts (dirty) WHERE dirty = 1;

      -- The user's confirmed figures for a card bill (the computed amount is used when absent).
      CREATE TABLE card_statements (
        id TEXT PRIMARY KEY NOT NULL,
        account_id TEXT NOT NULL,
        statement_date TEXT NOT NULL,
        amount_minor INTEGER CHECK (amount_minor >= 0),
        min_due_minor INTEGER CHECK (min_due_minor >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX ix_card_statements_dirty ON card_statements (dirty) WHERE dirty = 1;

      -- Rebuild transactions: transfers have no category, and rows can belong to accounts.
      -- Account ids deliberately have no foreign key, so sync can never be blocked by ordering.
      CREATE TABLE transactions_v3 (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        category_id TEXT REFERENCES categories (id),
        account_id TEXT,
        to_account_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        occurred_on TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import')),
        dedupe_key TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1,
        CHECK (kind = 'transfer' OR category_id IS NOT NULL)
      );
      INSERT INTO transactions_v3 (id, kind, amount_minor, category_id, note, occurred_on, source, dedupe_key, created_at, updated_at, deleted_at, dirty)
        SELECT id, kind, amount_minor, category_id, note, occurred_on, source, dedupe_key, created_at, updated_at, deleted_at, dirty
        FROM transactions;
      DROP TABLE transactions;
      ALTER TABLE transactions_v3 RENAME TO transactions;

      CREATE INDEX ix_transactions_occurred_on ON transactions (occurred_on) WHERE deleted_at IS NULL;
      CREATE UNIQUE INDEX ux_transactions_dedupe_key ON transactions (dedupe_key) WHERE dedupe_key IS NOT NULL;
      CREATE INDEX ix_transactions_dirty ON transactions (dirty) WHERE dirty = 1;
      CREATE INDEX ix_transactions_account ON transactions (account_id) WHERE deleted_at IS NULL;
      CREATE INDEX ix_transactions_to_account ON transactions (to_account_id) WHERE deleted_at IS NULL;
    `);
  },

  // v4: account balances are anchored to the date they were entered, so importing older
  // statement lines no longer counts them twice. Category icons move from emoji to icon names.
  async (db) => {
    await db.execAsync(`
      ALTER TABLE accounts ADD COLUMN balance_as_of TEXT;
      ALTER TABLE accounts ADD COLUMN balance_set_at TEXT;
      UPDATE accounts SET balance_as_of = date(created_at, 'localtime'), balance_set_at = created_at, dirty = 1;
    `);
    for (const c of DEFAULT_CATEGORIES) {
      await db.runAsync(`UPDATE categories SET icon = ?, color = ? WHERE id = ?`, [c.icon, c.color, c.id]);
    }
  },

  // v5: recurring transactions and bill reminders, learned categories, savings goals, loans.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE recurring_rules (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        category_id TEXT,
        account_id TEXT,
        to_account_id TEXT,
        frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'quarterly', 'yearly')),
        anchor_date TEXT NOT NULL,
        end_date TEXT,
        -- Next occurrence not yet recorded or skipped; NULL once the schedule has ended.
        next_due TEXT,
        -- 'auto' adds the transaction on its date; 'remind' asks the user to confirm it.
        mode TEXT NOT NULL CHECK (mode IN ('auto', 'remind')),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1,
        CHECK (kind = 'transfer' OR category_id IS NOT NULL)
      );

      CREATE TABLE category_rules (
        id TEXT PRIMARY KEY NOT NULL,
        merchant_key TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
        category_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE goals (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT NOT NULL,
        color TEXT NOT NULL,
        target_minor INTEGER NOT NULL CHECK (target_minor > 0),
        target_date TEXT,
        saved_minor INTEGER NOT NULL DEFAULT 0 CHECK (saved_minor >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE loans (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        lender TEXT NOT NULL DEFAULT '',
        principal_minor INTEGER NOT NULL CHECK (principal_minor > 0),
        annual_rate_bp INTEGER NOT NULL CHECK (annual_rate_bp >= 0 AND annual_rate_bp <= 10000),
        tenure_months INTEGER NOT NULL CHECK (tenure_months BETWEEN 1 AND 600),
        first_emi_date TEXT NOT NULL,
        account_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
    `);
  },

  // v6: quick-add templates, archived accounts, and needs/wants/savings buckets for categories.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE templates (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
        -- NULL = ask for the amount each time the template is used.
        amount_minor INTEGER CHECK (amount_minor > 0),
        category_id TEXT,
        account_id TEXT,
        to_account_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1,
        CHECK (kind = 'transfer' OR category_id IS NOT NULL)
      );
      CREATE INDEX ix_templates_dirty ON templates (dirty) WHERE dirty = 1;

      -- Archived accounts keep their history and balance but leave pickers and the accounts list.
      ALTER TABLE accounts ADD COLUMN archived_at TEXT;

      -- 50/30/20 bucket. NULL = use the default for the category (see src/domain/buckets.ts).
      ALTER TABLE categories ADD COLUMN bucket TEXT CHECK (bucket IN ('need', 'want', 'savings'));
    `);
  },

  // v7: receipt photos and shared expenses (splits with people, and settlements).
  async (db) => {
    await db.execAsync(`
      -- Receipt photo file name (stored on the phone, and in cloud storage when signed in).
      ALTER TABLE transactions ADD COLUMN receipt TEXT;
      -- Local only, not synced: whether this phone has uploaded the receipt photo.
      ALTER TABLE transactions ADD COLUMN receipt_synced INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE people (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );

      -- A shared bill. Its effect on your money is recorded as ordinary transactions
      -- (your share as an expense, money lent as a transfer), referenced here.
      CREATE TABLE splits (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        occurred_on TEXT NOT NULL,
        total_minor INTEGER NOT NULL CHECK (total_minor > 0),
        my_share_minor INTEGER NOT NULL CHECK (my_share_minor >= 0),
        -- 'me' or a person id
        paid_by TEXT NOT NULL,
        category_id TEXT,
        account_id TEXT,
        expense_tx_id TEXT,
        lent_tx_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE split_shares (
        id TEXT PRIMARY KEY NOT NULL,
        split_id TEXT NOT NULL,
        person_id TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX ix_split_shares_split ON split_shares (split_id);

      -- Money settled with a person: positive = they paid you, negative = you paid them.
      CREATE TABLE settlements (
        id TEXT PRIMARY KEY NOT NULL,
        person_id TEXT NOT NULL,
        amount_minor INTEGER NOT NULL CHECK (amount_minor <> 0),
        occurred_on TEXT NOT NULL,
        account_id TEXT,
        transfer_tx_id TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
    `);
  },

  // v8: credit card EMIs (a purchase, or a running EMI, billed in monthly instalments).
  async (db) => {
    await db.execAsync(`
      CREATE TABLE card_emis (
        id TEXT PRIMARY KEY NOT NULL,
        account_id TEXT NOT NULL,
        name TEXT NOT NULL,
        principal_minor INTEGER NOT NULL CHECK (principal_minor > 0),
        tenure_months INTEGER NOT NULL CHECK (tenure_months BETWEEN 1 AND 60),
        annual_rate_bp INTEGER NOT NULL DEFAULT 0 CHECK (annual_rate_bp BETWEEN 0 AND 10000),
        processing_fee_minor INTEGER NOT NULL DEFAULT 0 CHECK (processing_fee_minor >= 0),
        first_bill_date TEXT NOT NULL,
        start_date TEXT NOT NULL,
        purchase_tx_id TEXT,
        completed_notified INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX ix_card_emis_account ON card_emis (account_id);

      -- Loan instalments the user changed: JSON object of instalment number -> amount (minor units).
      ALTER TABLE loans ADD COLUMN emi_overrides TEXT;
    `);
  },
  // v9: daily recurring items (auto fare, milk, newspaper). SQLite cannot change a CHECK, so the table is rebuilt.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE recurring_rules_v9 (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income', 'transfer')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        category_id TEXT,
        account_id TEXT,
        to_account_id TEXT,
        frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'quarterly', 'yearly')),
        anchor_date TEXT NOT NULL,
        end_date TEXT,
        next_due TEXT,
        mode TEXT NOT NULL CHECK (mode IN ('auto', 'remind')),
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1,
        CHECK (kind = 'transfer' OR category_id IS NOT NULL)
      );
      INSERT INTO recurring_rules_v9 (id, name, kind, amount_minor, category_id, account_id, to_account_id, frequency,
        anchor_date, end_date, next_due, mode, note, created_at, updated_at, deleted_at, dirty)
      SELECT id, name, kind, amount_minor, category_id, account_id, to_account_id, frequency,
        anchor_date, end_date, next_due, mode, note, created_at, updated_at, deleted_at, dirty
      FROM recurring_rules;
      DROP TABLE recurring_rules;
      ALTER TABLE recurring_rules_v9 RENAME TO recurring_rules;
    `);
  },
  // v10: per-card preferences (comfort limit, reward points), and payments captured from bank / UPI
  // notifications waiting for the user to confirm them (phone-only, never synced).
  async (db) => {
    await db.execAsync(`
      CREATE TABLE card_settings (
        -- The card's account id.
        id TEXT PRIMARY KEY NOT NULL,
        -- Share of the limit the user is comfortable using, 1-100; NULL = not set.
        comfort_limit_pct INTEGER CHECK (comfort_limit_pct BETWEEN 1 AND 100),
        -- Reward points balance as on reward_points_as_of; points earned since are estimated from spending.
        reward_points INTEGER CHECK (reward_points >= 0),
        reward_points_as_of TEXT,
        -- Points earned per 100 of spending, times 100 (1.33 points -> 133).
        earn_rate_x100 INTEGER CHECK (earn_rate_x100 BETWEEN 0 AND 100000),
        -- What one point is worth, in minor units times 100 (25 paise -> 2500).
        point_value_x100 INTEGER CHECK (point_value_x100 BETWEEN 0 AND 1000000),
        expiring_points INTEGER CHECK (expiring_points >= 0),
        points_expire_on TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        dirty INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE captures (
        id TEXT PRIMARY KEY NOT NULL,
        -- Android package of the app that posted the notification (e.g. com.google.android.apps.nbu.paisa.user).
        source TEXT NOT NULL,
        text TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        payee TEXT,
        upi_id TEXT,
        -- Last digits of the account or card the message names, to pick the Finora account.
        account_hint TEXT,
        posted_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'added', 'ignored')),
        transaction_id TEXT,
        -- Same payment reported twice (bank SMS app + UPI app): same amount and direction within minutes.
        fingerprint TEXT NOT NULL
      );
      CREATE INDEX ix_captures_status ON captures (status, posted_at);
    `);
  },

  // v11: processing fee mode on card EMIs ('first' = charged with the first instalment, 'spread' = split evenly
  // across every instalment) and processing fees on loans (so the loan plan can show its real cost).
  async (db) => {
    await db.execAsync(`
      ALTER TABLE card_emis ADD COLUMN processing_fee_mode TEXT NOT NULL DEFAULT 'first'
        CHECK (processing_fee_mode IN ('first', 'spread'));
      ALTER TABLE loans ADD COLUMN processing_fee_minor INTEGER NOT NULL DEFAULT 0
        CHECK (processing_fee_minor >= 0);
      ALTER TABLE loans ADD COLUMN processing_fee_mode TEXT NOT NULL DEFAULT 'first'
        CHECK (processing_fee_mode IN ('first', 'spread'));
    `);
  },
  // v12: the time of day a transaction happened ("HH:MM", IST). Optional: older rows and imports have none,
  // and every date query keeps using occurred_on alone.
  async (db) => {
    await db.execAsync(`ALTER TABLE transactions ADD COLUMN occurred_time TEXT;`);
  },
];

/** Base schema first, then each app version's own migrations in a fixed order (user_version is a position in this list). */
const MIGRATIONS: readonly Migration[] = [...BASE_MIGRATIONS, ...V15_MIGRATIONS, ...V16_MIGRATIONS, ...V17_MIGRATIONS, ...V18_MIGRATIONS, ...V19_MIGRATIONS, ...V20_MIGRATIONS];

export async function migrateDatabase(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`);
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;

  for (let version = current; version < MIGRATIONS.length; version++) {
    await db.withTransactionAsync(async () => {
      await MIGRATIONS[version](db);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
  }
}
