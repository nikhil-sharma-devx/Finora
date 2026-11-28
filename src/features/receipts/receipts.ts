import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { supabase } from '@/lib/supabase';

/**
 * Receipt photos. Each is a JPEG named after its transaction, kept in the
 * app's private storage. When signed in, it is also uploaded to a private
 * cloud folder only that user can read (receipts/{userId}/{file}), and
 * downloaded on demand on the user's other devices.
 */
const BUCKET = 'receipts';
const MAX_WIDTH = 1600;
const QUALITY = 0.7;

function receiptsDir(): Directory {
  const dir = new Directory(Paths.document, 'receipts');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

const localFile = (name: string) => new File(receiptsDir(), name);

/** Shrinks the photo and stores it for the transaction. Replaces any previous receipt. */
export async function attachReceipt(db: SQLiteDatabase, transactionId: string, photoUri: string): Promise<void> {
  const context = ImageManipulator.manipulate(photoUri);
  context.resize({ width: MAX_WIDTH });
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: QUALITY, format: SaveFormat.JPEG });

  const name = `${transactionId}.jpg`;
  const target = localFile(name);
  if (target.exists) target.delete();
  new File(saved.uri).move(target);

  await db.runAsync(`UPDATE transactions SET receipt = ?, receipt_synced = 0, updated_at = ?, dirty = 1 WHERE id = ?`, [
    name,
    new Date().toISOString(),
    transactionId,
  ]);
  emitLocalChange();
}

/** Removes the receipt from the transaction, this phone and (best effort, when signed in) the cloud. */
export async function removeReceipt(db: SQLiteDatabase, transactionId: string, name: string, userId: string | null): Promise<void> {
  const file = localFile(name);
  if (file.exists) file.delete();
  await db.runAsync(`UPDATE transactions SET receipt = NULL, receipt_synced = 0, updated_at = ?, dirty = 1 WHERE id = ?`, [
    new Date().toISOString(),
    transactionId,
  ]);
  emitLocalChange();
  if (userId) await supabase.storage.from(BUCKET).remove([`${userId}/${name}`]).catch(() => {});
}

/**
 * A local file URI for the receipt, downloading it first if it was added on
 * another device. Null if it isn't available (e.g. offline, or signed out).
 */
export async function receiptUri(name: string, userId: string | null): Promise<string | null> {
  const file = localFile(name);
  if (file.exists) return file.uri;
  if (!userId) return null;
  const { data, error } = await supabase.storage.from(BUCKET).download(`${userId}/${name}`);
  if (error || !data) return null;
  file.create({ overwrite: true });
  await file.write(new Uint8Array(await data.arrayBuffer()));
  return file.uri;
}

/** Uploads receipts added on this phone that aren't in the cloud yet. Returns how many were uploaded. */
export async function uploadPendingReceipts(db: SQLiteDatabase, userId: string): Promise<number> {
  const pending = await db.getAllAsync<{ id: string; receipt: string }>(
    `SELECT id, receipt FROM transactions WHERE receipt IS NOT NULL AND receipt_synced = 0 AND deleted_at IS NULL`,
  );
  let uploaded = 0;
  for (const row of pending) {
    const file = localFile(row.receipt);
    if (file.exists) {
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(`${userId}/${row.receipt}`, await file.bytes(), { contentType: 'image/jpeg', upsert: true });
      if (error) throw new Error(`Receipt upload failed: ${error.message}`);
      uploaded++;
    }
    // A receipt without a local file came from another device: it is already in the cloud.
    await db.runAsync(`UPDATE transactions SET receipt_synced = 1 WHERE id = ? AND receipt = ?`, [row.id, row.receipt]);
  }
  return uploaded;
}

/** Deletes every receipt stored on this phone (used when signing out). */
export function clearLocalReceipts(): void {
  const dir = new Directory(Paths.document, 'receipts');
  if (dir.exists) dir.delete();
}
