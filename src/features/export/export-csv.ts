import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SQLiteDatabase } from 'expo-sqlite';

import { listAccounts } from '@/db/accounts-repository';
import { listAllTransactions, listCategories } from '@/db/repository';
import { accountLabel } from '@/domain/accounts';
import { todayIso } from '@/domain/dates';
import { minorToPlain, type CurrencyCode } from '@/domain/money';
import { toCsv } from '@/import/csv';
import { withAppLockPaused } from '@/features/lock/lock-pause';

/** Stops spreadsheet apps from running text such as "=HYPERLINK(...)" as a formula. */
function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Writes every transaction to a CSV file and opens the share sheet. Returns the number of rows exported. */
export async function exportTransactionsCsv(db: SQLiteDatabase, currency: CurrencyCode): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device.');
  }

  const [transactions, categories, accounts] = await Promise.all([
    listAllTransactions(db),
    listCategories(db),
    listAccounts(db, '9999-12-31'),
  ]);
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));
  const accountNames = new Map(accounts.map((a) => [a.id, accountLabel(a)]));
  const accountName = (id: string | null) => (id ? (accountNames.get(id) ?? 'Deleted account') : '');
  const TYPE_LABEL = { expense: 'Expense', income: 'Income', transfer: 'Transfer' } as const;

  const csv = toCsv([
    ['Date', 'Type', 'Amount', 'Currency', 'Category', 'Account', 'To account', 'Note', 'Source'],
    ...transactions.map((t) => [
      t.occurredOn,
      TYPE_LABEL[t.kind],
      minorToPlain(t.amountMinor),
      currency,
      safeText(t.categoryId ? (categoryNames.get(t.categoryId) ?? '') : ''),
      safeText(accountName(t.accountId)),
      safeText(t.kind === 'transfer' ? accountName(t.toAccountId) : ''),
      safeText(t.note),
      t.source,
    ]),
  ]);

  const file = new File(Paths.cache, `finora-export-${todayIso()}.csv`);
  file.create({ overwrite: true });
  // The BOM makes Excel open the file as UTF-8, so ₹ and non-English notes display correctly.
  await file.write(`﻿${csv}`);

  await withAppLockPaused(() => Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Export Finora data' }));
  return transactions.length;
}
