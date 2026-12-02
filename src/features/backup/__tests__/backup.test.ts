import { createTransaction, deleteTransaction, listAllTransactions } from '@/db/repository';
import { listAccounts, saveAccount } from '@/db/accounts-repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { createBackup, InvalidBackupError, parseBackup, restoreBackup, summarise } from '../backup';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

async function seeded() {
  const db = await makeMigratedDb();
  const bank = await saveAccount(db, {
    name: 'HDFC', type: 'bank', institution: '', last4: null, openingBalanceMinor: 5000000,
    creditLimitMinor: null, statementDay: null, dueDay: null, balanceAsOf: '2026-11-01',
  });
  const keep = await createTransaction(db, { kind: 'expense', amountMinor: 45000, categoryId: 'cat_food', accountId: bank, toAccountId: null, note: 'Swiggy', occurredOn: '2026-11-20' });
  const gone = await createTransaction(db, { kind: 'expense', amountMinor: 999, categoryId: 'cat_food', accountId: bank, toAccountId: null, note: 'deleted', occurredOn: '2026-11-21' });
  await deleteTransaction(db, gone);
  return { db, bank, keep, gone };
}

describe('backup and restore', () => {
  it('round-trips everything into a fresh phone, including deletions, and marks it for upload', async () => {
    const { db, bank } = await seeded();
    const backup = parseBackup(JSON.stringify(await createBackup(db)));
    expect(summarise(backup)).toMatchObject({ transactions: 1, accounts: 1 });

    const fresh = await makeMigratedDb();
    const result = await restoreBackup(fresh, backup);
    expect(result.skipped).toBe(0);
    expect(result.restored).toBeGreaterThanOrEqual(3);

    expect((await listAllTransactions(fresh)).map((t) => t.note)).toEqual(['Swiggy']); // the deleted one stays deleted
    expect((await listAccounts(fresh, '2026-11-28')).find((a) => a.id === bank)?.balanceMinor).toBe(5000000 - 45000);
    const dirty = await fresh.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE dirty = 1`);
    expect(dirty?.n).toBe(2);
  });

  it('never overwrites newer changes, and restoring twice changes nothing', async () => {
    const { db, keep } = await seeded();
    const backup = await createBackup(db);
    // A newer edit made after the backup.
    await db.runAsync(`UPDATE transactions SET note = 'edited later', updated_at = ? WHERE id = ?`, ['2099-01-01T00:00:00.000Z', keep]);

    const first = await restoreBackup(db, backup);
    expect(first.restored).toBe(0);
    expect((await listAllTransactions(db)).find((t) => t.id === keep)?.note).toBe('edited later');
    expect((await restoreBackup(db, backup)).restored).toBe(0);
  });

  it('rejects files that are not Finora backups', () => {
    expect(() => parseBackup('not json')).toThrow(InvalidBackupError);
    expect(() => parseBackup('{"app":"other","tables":{}}')).toThrow(InvalidBackupError);
    expect(() => parseBackup('{"app":"finora","format":2,"tables":{}}')).toThrow('newer version');
  });

  it('ignores tables and columns this version does not know', async () => {
    const fresh = await makeMigratedDb();
    const result = await restoreBackup(fresh, {
      app: 'finora',
      format: 1,
      schemaVersion: 99,
      exportedAt: '',
      tables: {
        some_future_table: [{ id: 'x', updated_at: '2026-01-01T00:00:00.000Z' }],
        goals: [{ id: 'g1', name: 'Trip', icon: 'plane', color: '#000', target_minor: 100, target_date: null, saved_minor: 0, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null, future_column: 'ignored' }],
      },
    });
    expect(result).toEqual({ restored: 1, unchanged: 0, skipped: 0 });
  });
});
