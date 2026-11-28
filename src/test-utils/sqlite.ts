/**
 * Test-only: an expo-sqlite-compatible database backed by Node's built-in
 * node:sqlite, so repository and sync code can run against real SQLite and
 * the app's real migrations in Jest.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateDatabase } from '@/db/migrations';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

export function makeDb(): SQLiteDatabase {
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

export async function makeMigratedDb(): Promise<SQLiteDatabase> {
  const db = makeDb();
  await migrateDatabase(db);
  return db;
}

/** expo-crypto replacement backed by Node's crypto module. */
export function nodeCryptoMock() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const crypto = require('crypto');
  return {
    randomUUID: () => crypto.randomUUID(),
    digestStringAsync: async (_algorithm: string, data: string) => crypto.createHash('sha256').update(data).digest('hex'),
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  };
}
