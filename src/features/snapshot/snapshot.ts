/**
 * "Year 1 of earning": a frozen picture of where the user's money stands today. Take one now, and in five
 * years it shows how far they have come. The data is stored as JSON so it can grow without migrations.
 */
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import { listAccounts } from '@/db/accounts-repository';
import { listLoans } from '@/db/planning-repository';
import { listCategories, listTransactions } from '@/db/repository';
import { netWorth } from '@/domain/accounts';
import { addDays, todayIso, type IsoDate } from '@/domain/dates';
import type { Category, Transaction } from '@/domain/types';

export interface SnapshotData {
  version: 1;
  takenOn: IsoDate;
  /** The earliest entry in the window, so "since I started tracking" is honest. */
  firstEntryOn: IsoDate | null;
  transactionCount: number;
  earnedMinor: number;
  spentMinor: number;
  savingsRatePct: number | null;
  /** Everything owned in bank, cash and wallets, minus cards and loans. */
  netWorthMinor: number;
  assetsMinor: number;
  debtMinor: number;
  topCategories: { name: string; totalMinor: number }[];
}

export interface Snapshot {
  id: string;
  label: string;
  takenOn: IsoDate;
  data: SnapshotData;
}

export const DEFAULT_SNAPSHOT_LABEL = 'Year 1 of earning';
const WINDOW_DAYS = 365;
const TOP = 3;

export function buildSnapshotData(input: {
  today: IsoDate;
  transactions: readonly Transaction[];
  categories: readonly Category[];
  assetsMinor: number;
  debtMinor: number;
}): SnapshotData {
  const from = addDays(input.today, -(WINDOW_DAYS - 1));
  const inWindow = input.transactions.filter((t) => t.occurredOn >= from && t.occurredOn <= input.today);
  const earnedMinor = inWindow.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amountMinor, 0);
  const expenses = inWindow.filter((t) => t.kind === 'expense');
  const spentMinor = expenses.reduce((s, t) => s + t.amountMinor, 0);
  const byCategory = new Map<string, number>();
  for (const t of expenses) if (t.categoryId) byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + t.amountMinor);
  return {
    version: 1,
    takenOn: input.today,
    firstEntryOn: inWindow.reduce<IsoDate | null>((first, t) => (first === null || t.occurredOn < first ? t.occurredOn : first), null),
    transactionCount: inWindow.length,
    earnedMinor,
    spentMinor,
    savingsRatePct: earnedMinor > 0 ? Math.round(((earnedMinor - spentMinor) / earnedMinor) * 100) : null,
    netWorthMinor: input.assetsMinor - input.debtMinor,
    assetsMinor: input.assetsMinor,
    debtMinor: input.debtMinor,
    topCategories: [...byCategory.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP)
      .map(([id, totalMinor]) => ({ name: input.categories.find((c) => c.id === id)?.name ?? 'Other', totalMinor })),
  };
}

/** Reads a stored snapshot; a row from a future version or with broken JSON is skipped rather than crashing the list. */
export function parseSnapshot(row: { id: string; label: string; taken_on: string; data: string }): Snapshot | null {
  try {
    const data = JSON.parse(row.data) as SnapshotData;
    return data.version === 1 ? { id: row.id, label: row.label, takenOn: row.taken_on, data } : null;
  } catch {
    return null;
  }
}

export async function takeSnapshot(db: SQLiteDatabase, label: string): Promise<string> {
  const today = todayIso();
  const [transactions, categories, accounts, loans] = await Promise.all([
    listTransactions(db, { start: addDays(today, -(WINDOW_DAYS - 1)), end: today }),
    listCategories(db, { includeArchived: true }),
    listAccounts(db, today),
    listLoans(db, today),
  ]);
  const worth = netWorth(accounts, loans.reduce((s, l) => s + l.status.outstandingPrincipalMinor, 0));
  const data = buildSnapshotData({
    today,
    transactions,
    categories,
    assetsMinor: worth.assetsMinor,
    debtMinor: worth.cardDebtMinor + worth.loanDebtMinor,
  });
  const id = Crypto.randomUUID();
  const now = new Date().toISOString();
  await db.runAsync(`INSERT INTO snapshots (id, label, taken_on, data, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, 1)`, [
    id,
    label.trim() || DEFAULT_SNAPSHOT_LABEL,
    today,
    JSON.stringify(data),
    now,
    now,
  ]);
  emitLocalChange();
  return id;
}

export async function listSnapshots(db: SQLiteDatabase): Promise<Snapshot[]> {
  const rows = await db.getAllAsync<{ id: string; label: string; taken_on: string; data: string }>(
    `SELECT id, label, taken_on, data FROM snapshots WHERE deleted_at IS NULL ORDER BY taken_on DESC, created_at DESC`,
  );
  return rows.map(parseSnapshot).filter((s): s is Snapshot => s !== null);
}

export async function deleteSnapshot(db: SQLiteDatabase, id: string): Promise<void> {
  const now = new Date().toISOString();
  await db.runAsync(`UPDATE snapshots SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [now, now, id]);
}
