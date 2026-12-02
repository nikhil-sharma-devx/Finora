import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';

/**
 * Backup format: every row (including soft-deleted ones, so deletions are
 * preserved) of every data table. Tables are discovered from the database, so
 * tables added later are included automatically. App settings and sync
 * bookkeeping are not included.
 */
export interface BackupFile {
  app: 'finora';
  format: 1;
  /** Local database version the backup was made with. */
  schemaVersion: number;
  exportedAt: string;
  tables: Record<string, Record<string, SQLiteBindValue>[]>;
}

/** Data tables: those with an id, an updated_at and a dirty flag (the synced ones). */
async function dataTables(db: SQLiteDatabase): Promise<Map<string, string[]>> {
  const tables = await db.getAllAsync<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'settings' ORDER BY name`,
  );
  const result = new Map<string, string[]>();
  for (const { name } of tables) {
    const columns = (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${JSON.stringify(name)})`)).map((c) => c.name);
    if (columns.includes('id') && columns.includes('updated_at') && columns.includes('dirty')) result.set(name, columns);
  }
  return result;
}

/** Parents before children, so restored rows never reference something not yet restored. */
const RESTORE_ORDER = ['categories', 'accounts'];
const ordered = (names: Iterable<string>) =>
  [...names].sort((a, b) => {
    const ia = RESTORE_ORDER.indexOf(a);
    const ib = RESTORE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });

export async function createBackup(db: SQLiteDatabase): Promise<BackupFile> {
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const tables: BackupFile['tables'] = {};
  for (const [name, columns] of await dataTables(db)) {
    const exported = columns.filter((c) => c !== 'dirty');
    tables[name] = await db.getAllAsync<Record<string, SQLiteBindValue>>(`SELECT ${exported.join(', ')} FROM ${name}`);
  }
  return { app: 'finora', format: 1, schemaVersion: version?.user_version ?? 0, exportedAt: new Date().toISOString(), tables };
}

export function summarise(backup: BackupFile): { transactions: number; accounts: number; total: number } {
  const live = (rows: BackupFile['tables'][string] | undefined) => (rows ?? []).filter((r) => r.deleted_at == null).length;
  return {
    transactions: live(backup.tables.transactions),
    accounts: live(backup.tables.accounts),
    total: Object.values(backup.tables).reduce((n, rows) => n + rows.length, 0),
  };
}

export class InvalidBackupError extends Error {
  constructor(message = 'This file is not a Finora backup.') {
    super(message);
    this.name = 'InvalidBackupError';
  }
}

export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new InvalidBackupError();
  }
  const b = data as Partial<BackupFile>;
  if (b?.app !== 'finora' || typeof b.tables !== 'object' || b.tables === null) throw new InvalidBackupError();
  if (b.format !== 1) throw new InvalidBackupError('This backup was made by a newer version of Finora. Update the app first.');
  return b as BackupFile;
}

export interface RestoreResult {
  /** Rows added or replaced by a newer version from the backup. */
  restored: number;
  /** Rows skipped because this phone already has the same or a newer version. */
  unchanged: number;
  /** Rows that could not be restored (e.g. a duplicate statement line under a different id). */
  skipped: number;
}

/**
 * Merges a backup into this phone's data. For each row the most recent edit
 * wins (by updated_at), so restoring never overwrites newer changes, and
 * restoring the same backup twice changes nothing. Restored rows are marked
 * for upload, so a signed-in user's cloud copy is updated too. Columns this
 * version of the app doesn't know are ignored.
 */
export async function restoreBackup(db: SQLiteDatabase, backup: BackupFile): Promise<RestoreResult> {
  const local = await dataTables(db);
  const result: RestoreResult = { restored: 0, unchanged: 0, skipped: 0 };

  await db.withTransactionAsync(async () => {
    for (const table of ordered(Object.keys(backup.tables))) {
      const columns = local.get(table);
      if (!columns) continue; // a table this version of the app doesn't have
      for (const row of backup.tables[table]) {
        const cols = columns.filter((c) => c !== 'dirty' && c in row);
        if (!cols.includes('id') || !cols.includes('updated_at')) {
          result.skipped++;
          continue;
        }
        const existing = await db.getFirstAsync<{ updated_at: string }>(`SELECT updated_at FROM ${table} WHERE id = ?`, [row.id as string]);
        if (existing && Date.parse(existing.updated_at) >= Date.parse(String(row.updated_at))) {
          result.unchanged++;
          continue;
        }
        try {
          await db.runAsync(
            `INSERT INTO ${table} (${cols.join(', ')}, dirty) VALUES (${cols.map(() => '?').join(', ')}, 1)
             ON CONFLICT (id) DO UPDATE SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`).join(', ')}, dirty = 1`,
            cols.map((c) => row[c] ?? null),
          );
          result.restored++;
        } catch {
          result.skipped++;
        }
      }
    }
  });
  if (result.restored > 0) emitLocalChange();
  return result;
}
