import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { IsoDate } from '@/domain/dates';
import { accountEffect, remainingMinor, type UdharDirection, type UdharEntryLike } from '@/domain/udhar';

import { emitLocalChange } from './changes';
import { createTransaction, deleteTransaction } from './repository';

const now = () => new Date().toISOString();
const uuid = (prefix: string) => `${prefix}-${Crypto.randomUUID()}`;

export interface UdharPayment {
  id: string;
  amountMinor: number;
  occurredOn: IsoDate;
  accountId: string | null;
  note: string;
}

export interface UdharEntry extends UdharEntryLike {
  occurredOn: IsoDate;
  accountId: string | null;
  note: string;
  payments: UdharPayment[];
}

/**
 * The balance effect of one step as a transfer with a single account: money leaves or enters the chosen account but is
 * neither income nor spending. No account (cash not tracked) records nothing.
 */
async function moveMoney(
  db: SQLiteDatabase,
  input: { direction: UdharDirection; step: 'start' | 'repay'; amountMinor: number; accountId: string | null; occurredOn: IsoDate; person: string },
): Promise<string | null> {
  if (!input.accountId) return null;
  const out = accountEffect(input.direction, input.step) === 'out';
  const note =
    input.step === 'start'
      ? input.direction === 'lent'
        ? `Udhar given to ${input.person}`
        : `Udhar taken from ${input.person}`
      : input.direction === 'lent'
        ? `${input.person} paid back udhar`
        : `Udhar returned to ${input.person}`;
  return createTransaction(db, {
    kind: 'transfer',
    amountMinor: input.amountMinor,
    categoryId: null,
    accountId: out ? input.accountId : null,
    toAccountId: out ? null : input.accountId,
    note,
    occurredOn: input.occurredOn,
  });
}

export async function listUdhar(db: SQLiteDatabase): Promise<UdharEntry[]> {
  const [entries, payments] = await Promise.all([
    db.getAllAsync<{ id: string; person_name: string; direction: UdharDirection; amount_minor: number; occurred_on: string; account_id: string | null; note: string }>(
      `SELECT id, person_name, direction, amount_minor, occurred_on, account_id, note FROM udhar_entries
       WHERE deleted_at IS NULL ORDER BY occurred_on DESC, created_at DESC`,
    ),
    db.getAllAsync<{ id: string; entry_id: string; amount_minor: number; occurred_on: string; account_id: string | null; note: string }>(
      `SELECT id, entry_id, amount_minor, occurred_on, account_id, note FROM udhar_payments
       WHERE deleted_at IS NULL ORDER BY occurred_on, created_at`,
    ),
  ]);
  const byEntry = new Map<string, UdharPayment[]>();
  for (const p of payments) {
    const list = byEntry.get(p.entry_id) ?? [];
    list.push({ id: p.id, amountMinor: p.amount_minor, occurredOn: p.occurred_on, accountId: p.account_id, note: p.note });
    byEntry.set(p.entry_id, list);
  }
  return entries.map((e) => ({
    id: e.id,
    personName: e.person_name,
    direction: e.direction,
    amountMinor: e.amount_minor,
    occurredOn: e.occurred_on,
    accountId: e.account_id,
    note: e.note,
    payments: byEntry.get(e.id) ?? [],
  }));
}

export async function addUdhar(
  db: SQLiteDatabase,
  input: { personName: string; direction: UdharDirection; amountMinor: number; occurredOn: IsoDate; accountId: string | null; note?: string },
): Promise<void> {
  const person = input.personName.trim().replace(/\s+/g, ' ');
  if (!person) throw new Error('Enter who it is with.');
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Enter an amount.');
  await db.withTransactionAsync(async () => {
    const txId = await moveMoney(db, { direction: input.direction, step: 'start', amountMinor: input.amountMinor, accountId: input.accountId, occurredOn: input.occurredOn, person });
    const t = now();
    await db.runAsync(
      `INSERT INTO udhar_entries (id, person_name, direction, amount_minor, occurred_on, account_id, tx_id, note, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [uuid('udhar'), person, input.direction, input.amountMinor, input.occurredOn, input.accountId, txId, input.note?.trim() ?? '', t, t],
    );
  });
  emitLocalChange();
}

/** A part (or all) of it paid back, through any account, not necessarily the one it started in. */
export async function addUdharPayment(
  db: SQLiteDatabase,
  input: { entryId: string; amountMinor: number; occurredOn: IsoDate; accountId: string | null; note?: string },
): Promise<void> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new Error('Enter an amount.');
  const entry = (await listUdhar(db)).find((e) => e.id === input.entryId);
  if (!entry) throw new Error('That udhar entry no longer exists.');
  if (input.amountMinor > remainingMinor(entry)) throw new Error('That is more than what is left.');
  if (input.occurredOn < entry.occurredOn) throw new Error('A repayment cannot be dated before the udhar itself.');
  await db.withTransactionAsync(async () => {
    const txId = await moveMoney(db, { direction: entry.direction, step: 'repay', amountMinor: input.amountMinor, accountId: input.accountId, occurredOn: input.occurredOn, person: entry.personName });
    const t = now();
    await db.runAsync(
      `INSERT INTO udhar_payments (id, entry_id, amount_minor, occurred_on, account_id, tx_id, note, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [uuid('udhar-pay'), entry.id, input.amountMinor, input.occurredOn, input.accountId, txId, input.note?.trim() ?? '', t, t],
    );
  });
  emitLocalChange();
}

export async function deleteUdharPayment(db: SQLiteDatabase, id: string): Promise<void> {
  const row = await db.getFirstAsync<{ tx_id: string | null }>(`SELECT tx_id FROM udhar_payments WHERE id = ?`, [id]);
  await db.withTransactionAsync(async () => {
    if (row?.tx_id) await deleteTransaction(db, row.tx_id);
    const t = now();
    await db.runAsync(`UPDATE udhar_payments SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  });
  emitLocalChange();
}

/** Removes the entry, its payments and the balance changes they made. */
export async function deleteUdhar(db: SQLiteDatabase, id: string): Promise<void> {
  const entry = await db.getFirstAsync<{ tx_id: string | null }>(`SELECT tx_id FROM udhar_entries WHERE id = ?`, [id]);
  const payments = await db.getAllAsync<{ id: string; tx_id: string | null }>(`SELECT id, tx_id FROM udhar_payments WHERE entry_id = ? AND deleted_at IS NULL`, [id]);
  await db.withTransactionAsync(async () => {
    const t = now();
    for (const p of payments) {
      if (p.tx_id) await deleteTransaction(db, p.tx_id);
      await db.runAsync(`UPDATE udhar_payments SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, p.id]);
    }
    if (entry?.tx_id) await deleteTransaction(db, entry.tx_id);
    await db.runAsync(`UPDATE udhar_entries SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  });
  emitLocalChange();
}

/** Names already used, most recent first, to suggest while typing. */
export async function udharNames(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ person_name: string }>(
    `SELECT person_name FROM udhar_entries WHERE deleted_at IS NULL GROUP BY LOWER(person_name) ORDER BY MAX(created_at) DESC LIMIT 12`,
  );
  return rows.map((r) => r.person_name);
}
