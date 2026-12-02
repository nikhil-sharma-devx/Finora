import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { IsoDate } from '@/domain/dates';
import { netBalances, splitTransactions, validateSplit, type LedgerEntry } from '@/domain/splits';

import { emitLocalChange } from './changes';
import { createTransaction, deleteTransaction } from './repository';

const now = () => new Date().toISOString();
const uuid = (prefix: string) => `${prefix}-${Crypto.randomUUID()}`;

// ---------------------------------------------------------------- people

export interface Person {
  id: string;
  name: string;
  /** Positive: they owe you. Negative: you owe them. */
  balanceMinor: number;
}

async function ledger(db: SQLiteDatabase): Promise<LedgerEntry[]> {
  const fromMyBills = await db.getAllAsync<{ personId: string; amount: number }>(
    `SELECT sh.person_id AS personId, sh.amount_minor AS amount FROM split_shares sh
     JOIN splits s ON s.id = sh.split_id AND s.deleted_at IS NULL
     WHERE sh.deleted_at IS NULL AND s.paid_by = 'me'`,
  );
  const fromTheirBills = await db.getAllAsync<{ personId: string; amount: number }>(
    `SELECT paid_by AS personId, my_share_minor AS amount FROM splits WHERE deleted_at IS NULL AND paid_by <> 'me'`,
  );
  const settled = await db.getAllAsync<{ personId: string; amount: number }>(
    `SELECT person_id AS personId, amount_minor AS amount FROM settlements WHERE deleted_at IS NULL`,
  );
  return [
    ...fromMyBills.map((r) => ({ personId: r.personId, deltaMinor: r.amount })),
    ...fromTheirBills.map((r) => ({ personId: r.personId, deltaMinor: -r.amount })),
    // They paid you (+) reduces what they owe; you paid them (−) reduces what you owe.
    ...settled.map((r) => ({ personId: r.personId, deltaMinor: -r.amount })),
  ];
}

export async function listPeople(db: SQLiteDatabase): Promise<Person[]> {
  const [people, entries] = await Promise.all([
    db.getAllAsync<{ id: string; name: string }>(`SELECT id, name FROM people WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE`),
    ledger(db),
  ]);
  const balances = netBalances(entries);
  return people.map((p) => ({ ...p, balanceMinor: balances.get(p.id) ?? 0 }));
}

export async function savePerson(db: SQLiteDatabase, name: string, id?: string): Promise<string> {
  const trimmed = name.trim();
  if (trimmed === '') throw new Error('Enter a name.');
  const t = now();
  if (id) {
    await db.runAsync(`UPDATE people SET name = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [trimmed, t, id]);
  } else {
    id = uuid('person');
    await db.runAsync(`INSERT INTO people (id, name, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, 1)`, [id, trimmed, t, t]);
  }
  emitLocalChange();
  return id;
}

export async function deletePerson(db: SQLiteDatabase, id: string): Promise<void> {
  const person = (await listPeople(db)).find((p) => p.id === id);
  if (person && person.balanceMinor !== 0) throw new Error(`Settle up with ${person.name} before removing them.`);
  const t = now();
  await db.runAsync(`UPDATE people SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  emitLocalChange();
}

// ---------------------------------------------------------------- splits

export interface SplitRecord {
  id: string;
  title: string;
  occurredOn: IsoDate;
  totalMinor: number;
  myShareMinor: number;
  paidBy: string;
  categoryId: string | null;
  accountId: string | null;
  shares: Map<string, number>;
  expenseTxId: string | null;
  lentTxId: string | null;
}

export type SplitSaveInput = Omit<SplitRecord, 'id' | 'expenseTxId' | 'lentTxId'>;

export async function getSplit(db: SQLiteDatabase, id: string): Promise<SplitRecord | null> {
  const row = await db.getFirstAsync<{
    id: string;
    title: string;
    occurred_on: string;
    total_minor: number;
    my_share_minor: number;
    paid_by: string;
    category_id: string | null;
    account_id: string | null;
    expense_tx_id: string | null;
    lent_tx_id: string | null;
  }>(`SELECT * FROM splits WHERE id = ? AND deleted_at IS NULL`, [id]);
  if (!row) return null;
  const shares = await db.getAllAsync<{ person_id: string; amount_minor: number }>(
    `SELECT person_id, amount_minor FROM split_shares WHERE split_id = ? AND deleted_at IS NULL`,
    [id],
  );
  return {
    id: row.id,
    title: row.title,
    occurredOn: row.occurred_on,
    totalMinor: row.total_minor,
    myShareMinor: row.my_share_minor,
    paidBy: row.paid_by,
    categoryId: row.category_id,
    accountId: row.account_id,
    expenseTxId: row.expense_tx_id,
    lentTxId: row.lent_tx_id,
    shares: new Map(shares.map((s) => [s.person_id, s.amount_minor])),
  };
}

async function removeSplitParts(db: SQLiteDatabase, split: SplitRecord) {
  if (split.expenseTxId) await deleteTransaction(db, split.expenseTxId);
  if (split.lentTxId) await deleteTransaction(db, split.lentTxId);
  const t = now();
  await db.runAsync(`UPDATE split_shares SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE split_id = ? AND deleted_at IS NULL`, [t, t, split.id]);
}

/**
 * Saves a shared bill and records its effect on your money: your share as an
 * expense, and (when you paid) everyone else's share as a transfer out of the
 * account you paid from. Editing replaces those transactions.
 */
export async function saveSplit(db: SQLiteDatabase, input: SplitSaveInput, id?: string): Promise<string> {
  const problem = validateSplit(input);
  if (problem) throw new Error(problem);
  if (input.title.trim() === '') throw new Error('What was it for? Add a short description.');
  if (input.myShareMinor > 0 && !input.categoryId) throw new Error('Choose a category for your share.');

  const people = new Map((await listPeople(db)).map((p) => [p.id, p.name]));
  const others = [...input.shares.keys()].filter((p) => p !== input.paidBy).map((p) => people.get(p) ?? 'someone');
  const { expenseMinor, lentMinor } = splitTransactions(input);
  const paidFrom = input.paidBy === 'me' ? input.accountId : null;
  const title = input.title.trim();

  let splitId = id;
  await db.withTransactionAsync(async () => {
    if (id) {
      const existing = await getSplit(db, id);
      if (existing) await removeSplitParts(db, existing);
    }
    const expenseTxId =
      expenseMinor > 0
        ? await createTransaction(db, {
            kind: 'expense',
            amountMinor: expenseMinor,
            categoryId: input.categoryId,
            accountId: paidFrom,
            toAccountId: null,
            note: input.paidBy === 'me' ? `${title} (your share)` : `${title} (paid by ${people.get(input.paidBy) ?? 'a friend'})`,
            occurredOn: input.occurredOn,
          })
        : null;
    const lentTxId =
      lentMinor > 0 && paidFrom
        ? await createTransaction(db, {
            kind: 'transfer',
            amountMinor: lentMinor,
            categoryId: null,
            accountId: paidFrom,
            toAccountId: null,
            note: `${title}: paid for ${others.join(', ')}`,
            occurredOn: input.occurredOn,
          })
        : null;

    const t = now();
    const values = [title, input.occurredOn, input.totalMinor, input.myShareMinor, input.paidBy, input.categoryId, input.accountId, expenseTxId, lentTxId];
    if (id) {
      await db.runAsync(
        `UPDATE splits SET title = ?, occurred_on = ?, total_minor = ?, my_share_minor = ?, paid_by = ?, category_id = ?, account_id = ?,
           expense_tx_id = ?, lent_tx_id = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
        [...values, t, id],
      );
    } else {
      splitId = uuid('split');
      await db.runAsync(
        `INSERT INTO splits (id, title, occurred_on, total_minor, my_share_minor, paid_by, category_id, account_id, expense_tx_id, lent_tx_id,
           created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [splitId, ...values, t, t],
      );
    }
    for (const [personId, amount] of input.shares) {
      await db.runAsync(
        `INSERT INTO split_shares (id, split_id, person_id, amount_minor, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [uuid('share'), splitId!, personId, amount, t, t],
      );
    }
  });
  emitLocalChange();
  return splitId!;
}

export async function deleteSplit(db: SQLiteDatabase, id: string): Promise<void> {
  const split = await getSplit(db, id);
  if (!split) return;
  await db.withTransactionAsync(async () => {
    await removeSplitParts(db, split);
    const t = now();
    await db.runAsync(`UPDATE splits SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  });
  emitLocalChange();
}

// ---------------------------------------------------------------- settlements and history

/**
 * Records money settled with someone. Positive: they paid you (into
 * `accountId`, if given). Negative: you paid them (from `accountId`, if given).
 * The money movement is a transfer, so it never counts as income or spending.
 */
export async function recordSettlement(
  db: SQLiteDatabase,
  input: { personId: string; amountMinor: number; occurredOn: IsoDate; accountId: string | null; note?: string },
): Promise<void> {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor === 0) throw new Error('Enter an amount.');
  const name = (await listPeople(db)).find((p) => p.id === input.personId)?.name ?? 'a friend';
  const theyPaid = input.amountMinor > 0;
  await db.withTransactionAsync(async () => {
    const transferTxId = input.accountId
      ? await createTransaction(db, {
          kind: 'transfer',
          amountMinor: Math.abs(input.amountMinor),
          categoryId: null,
          accountId: theyPaid ? null : input.accountId,
          toAccountId: theyPaid ? input.accountId : null,
          note: input.note?.trim() || (theyPaid ? `${name} paid you back` : `You paid ${name}`),
          occurredOn: input.occurredOn,
        })
      : null;
    const t = now();
    await db.runAsync(
      `INSERT INTO settlements (id, person_id, amount_minor, occurred_on, account_id, transfer_tx_id, note, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [uuid('settle'), input.personId, input.amountMinor, input.occurredOn, input.accountId, transferTxId, input.note?.trim() ?? '', t, t],
    );
  });
  emitLocalChange();
}

export async function deleteSettlement(db: SQLiteDatabase, id: string): Promise<void> {
  const row = await db.getFirstAsync<{ transfer_tx_id: string | null }>(`SELECT transfer_tx_id FROM settlements WHERE id = ?`, [id]);
  if (row?.transfer_tx_id) await deleteTransaction(db, row.transfer_tx_id);
  const t = now();
  await db.runAsync(`UPDATE settlements SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  emitLocalChange();
}

export interface PersonActivity {
  id: string;
  type: 'split' | 'settlement';
  title: string;
  occurredOn: IsoDate;
  /** Effect on what they owe you: positive = they owe you more. */
  deltaMinor: number;
}

export async function personActivity(db: SQLiteDatabase, personId: string): Promise<PersonActivity[]> {
  const mine = await db.getAllAsync<{ id: string; title: string; occurred_on: string; amount: number }>(
    `SELECT s.id, s.title, s.occurred_on, sh.amount_minor AS amount FROM splits s
     JOIN split_shares sh ON sh.split_id = s.id AND sh.deleted_at IS NULL
     WHERE s.deleted_at IS NULL AND s.paid_by = 'me' AND sh.person_id = ?`,
    [personId],
  );
  const theirs = await db.getAllAsync<{ id: string; title: string; occurred_on: string; amount: number }>(
    `SELECT id, title, occurred_on, my_share_minor AS amount FROM splits WHERE deleted_at IS NULL AND paid_by = ?`,
    [personId],
  );
  const settled = await db.getAllAsync<{ id: string; occurred_on: string; amount: number; note: string }>(
    `SELECT id, occurred_on, amount_minor AS amount, note FROM settlements WHERE deleted_at IS NULL AND person_id = ?`,
    [personId],
  );
  return [
    ...mine.map((r) => ({ id: r.id, type: 'split' as const, title: r.title, occurredOn: r.occurred_on, deltaMinor: r.amount })),
    ...theirs.map((r) => ({ id: r.id, type: 'split' as const, title: `${r.title} (they paid)`, occurredOn: r.occurred_on, deltaMinor: -r.amount })),
    ...settled.map((r) => ({
      id: r.id,
      type: 'settlement' as const,
      title: `${r.amount > 0 ? 'They paid you' : 'You paid them'}${r.note ? ` · ${r.note}` : ''}`,
      occurredOn: r.occurred_on,
      deltaMinor: -r.amount,
    })),
  ].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));
}
