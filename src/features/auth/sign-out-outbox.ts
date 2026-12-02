/**
 * The sign-out outbox: changes that had not reached the cloud when the user
 * signed out (usually because the phone was offline).
 *
 * Signing out wipes the app's data so the next person sees nothing. Before
 * that, unsynced rows are moved here, under the account's id, out of the
 * app's sight. They are uploaded to that same account the next time the app
 * is online (see pending-sign-out.ts), using that account's own session, so
 * row-level security guarantees they can only land in it. The server's touch
 * trigger ignores rows older than what it already has, so an outbox can never
 * overwrite a newer edit made on another device.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import { SYNC_TABLES } from '@/sync/sync-engine';

type Row = Record<string, SQLiteBindValue>;

export interface Outbox {
  userId: string;
  createdAt: string;
  /** Unsynced rows per table, in the server's column shape. */
  tables: Record<string, Row[]>;
}

/** Where outboxes live. Swappable for tests. */
export interface OutboxStore {
  read(userId: string): Promise<Outbox | null>;
  write(outbox: Outbox): Promise<void>;
  remove(userId: string): void;
  userIds(): string[];
}

/** Outboxes that could not be delivered for this long are deleted. */
export const OUTBOX_MAX_AGE_DAYS = 30;
const UPLOAD_BATCH = 200;

export function countOutbox(outbox: Outbox | null): number {
  if (!outbox) return 0;
  return Object.values(outbox.tables).reduce((n, rows) => n + rows.length, 0);
}

/**
 * Moves this account's unsynced changes into its outbox. Call right before
 * wiping the database. Returns how many rows were kept.
 */
export async function captureOutbox(db: SQLiteDatabase, userId: string, store: OutboxStore = fileStore): Promise<number> {
  const tables: Record<string, Row[]> = {};
  for (const table of SYNC_TABLES) {
    const rows = await db.getAllAsync<Row>(`SELECT ${table.columns.join(', ')} FROM ${table.name} WHERE dirty = 1`);
    if (rows.length > 0) tables[table.name] = rows;
  }
  const fresh: Outbox = { userId, createdAt: new Date().toISOString(), tables };
  if (countOutbox(fresh) === 0) return 0;
  const merged = mergeOutboxes(await store.read(userId).catch(() => null), fresh);
  await store.write(merged);
  return countOutbox(fresh);
}

/** Combines an older outbox of the same account with a new one; for the same row the newer edit wins. */
export function mergeOutboxes(older: Outbox | null, newer: Outbox): Outbox {
  if (!older) return newer;
  const tables: Record<string, Row[]> = {};
  for (const name of new Set([...Object.keys(older.tables), ...Object.keys(newer.tables)])) {
    const byId = new Map<string, Row>();
    for (const row of [...(older.tables[name] ?? []), ...(newer.tables[name] ?? [])]) {
      const existing = byId.get(String(row.id));
      if (!existing || Date.parse(String(row.updated_at)) >= Date.parse(String(existing.updated_at))) byId.set(String(row.id), row);
    }
    tables[name] = [...byId.values()];
  }
  return { userId: newer.userId, createdAt: older.createdAt, tables };
}

/**
 * Uploads the account's outbox with a client signed in as that account, then
 * deletes it. Throws (keeping the outbox) if anything fails; uploads are
 * idempotent, so a retry after a partial upload is safe.
 * Returns true if there was something to deliver.
 */
export async function deliverOutbox(client: SupabaseClient, userId: string, store: OutboxStore = fileStore): Promise<boolean> {
  const outbox = await store.read(userId);
  if (!outbox) return false;

  // Parents first (the order of SYNC_TABLES), so references resolve.
  for (const table of SYNC_TABLES) {
    // Only the columns synced today: an outbox saved by an older version may hold more.
    const rows = (outbox.tables[table.name] ?? []).map((row) => pick(row, table.columns));
    for (let i = 0; i < rows.length; i += UPLOAD_BATCH) {
      const batch = rows.slice(i, i + UPLOAD_BATCH).map((row) => ({ ...row, user_id: userId }));
      const { error } = await client.from(table.name).upsert(batch, { onConflict: 'user_id,id' });
      if (error) throw new Error(`Upload of ${table.name} failed: ${error.message}`);
    }
  }
  store.remove(userId);
  return true;
}

function pick(row: Row, columns: readonly string[]): Row {
  const out: Row = {};
  for (const column of columns) if (column in row) out[column] = row[column];
  return out;
}

export function hasOutbox(userId: string, store: OutboxStore = fileStore): boolean {
  return store.userIds().includes(userId);
}

/** Deletes outboxes that could not be delivered within OUTBOX_MAX_AGE_DAYS. */
export async function pruneOutboxes(store: OutboxStore = fileStore, now = Date.now()): Promise<void> {
  const maxAgeMs = OUTBOX_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  for (const userId of store.userIds()) {
    const outbox = await store.read(userId).catch(() => null);
    if (!outbox || now - Date.parse(outbox.createdAt) > maxAgeMs) store.remove(userId);
  }
}

// ------------------------------------------------------------------ file store

function outboxRoot(): Directory {
  return new Directory(Paths.document, 'outbox');
}

function outboxFile(userId: string, create = false): File {
  const dir = new Directory(outboxRoot(), userId);
  if (create && !dir.exists) dir.create({ intermediates: true });
  return new File(dir, 'rows.json');
}

/** Outboxes in the app's private storage, which Android does not back up (allowBackup is off). */
export const fileStore: OutboxStore = {
  async read(userId) {
    const file = outboxFile(userId);
    if (!file.exists) return null;
    return JSON.parse(await file.text()) as Outbox;
  },
  async write(outbox) {
    const file = outboxFile(outbox.userId, true);
    file.create({ overwrite: true });
    await file.write(JSON.stringify(outbox));
  },
  remove(userId) {
    const dir = new Directory(outboxRoot(), userId);
    if (dir.exists) dir.delete();
  },
  userIds() {
    const root = outboxRoot();
    if (!root.exists) return [];
    return root.list().filter((entry): entry is Directory => entry instanceof Directory).map((d) => d.name);
  },
};

/** Receipt photos were removed in 1.3.0; deletes any left on the phone by a test build. */
export function deleteLegacyReceiptPhotos(): void {
  try {
    const dir = new Directory(Paths.document, 'receipts');
    if (dir.exists) dir.delete();
  } catch {
    // Nothing to do if it cannot be read.
  }
}
