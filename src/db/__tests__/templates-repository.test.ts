import { makeMigratedDb } from '@/test-utils/sqlite';

import { emitLocalChange } from '../changes';
import { countPendingChanges, getTransaction, wipeLocalData } from '../repository';
import {
  deleteTemplate,
  getTemplate,
  listTemplates,
  logTemplate,
  moveTemplate,
  restoreTemplate,
  saveTemplate,
  type TemplateInput,
} from '../templates-repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('../changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const chai: TemplateInput = {
  name: 'Chai',
  kind: 'expense',
  amountMinor: 2000,
  categoryId: 'cat_food',
  accountId: null,
  toAccountId: null,
  note: '',
};

describe('templates repository', () => {
  beforeEach(() => jest.mocked(emitLocalChange).mockClear());

  it('creates templates in order, marks them dirty and announces the change', async () => {
    const db = await makeMigratedDb();
    const pendingBefore = await countPendingChanges(db);
    const a = await saveTemplate(db, chai);
    const b = await saveTemplate(db, { ...chai, name: 'Metro', amountMinor: 4000, categoryId: 'cat_transport' });
    expect(a).toMatch(/^tpl-/);
    expect((await listTemplates(db)).map((t) => [t.id, t.name, t.sortOrder])).toEqual([
      [a, 'Chai', 0],
      [b, 'Metro', 1],
    ]);
    const row = await db.getFirstAsync<{ dirty: number; created_at: string; updated_at: string }>(
      `SELECT dirty, created_at, updated_at FROM templates WHERE id = ?`,
      [a],
    );
    expect(row?.dirty).toBe(1);
    expect(row?.created_at).toBeTruthy();
    expect(emitLocalChange).toHaveBeenCalledTimes(2);
    expect((await countPendingChanges(db)) - pendingBefore).toBe(2);
  });

  it('allows an empty amount (ask each time) and validates everything else', async () => {
    const db = await makeMigratedDb();
    const id = await saveTemplate(db, { ...chai, name: 'Groceries run', amountMinor: null });
    expect((await getTemplate(db, id))?.amountMinor).toBeNull();
    await expect(saveTemplate(db, { ...chai, name: '  ' })).rejects.toThrow('name');
    await expect(saveTemplate(db, { ...chai, amountMinor: 0 })).rejects.toThrow('greater than zero');
    await expect(saveTemplate(db, { ...chai, categoryId: null })).rejects.toThrow('category');
    await expect(saveTemplate(db, { ...chai, kind: 'transfer', categoryId: null })).rejects.toThrow('account');
    await saveTemplate(db, chai);
    await expect(saveTemplate(db, { ...chai, name: 'CHAI' })).rejects.toThrow('already have');
  });

  it('updates in place and clears the category of a transfer', async () => {
    const db = await makeMigratedDb();
    await db.runAsync(
      `INSERT INTO accounts (id, name, type, institution, opening_balance_minor, color, created_at, updated_at) VALUES ('a1', 'HDFC', 'bank', '', 0, '#000', 'x', 'x'), ('a2', 'Cash', 'cash', '', 0, '#000', 'x', 'x')`,
    );
    const id = await saveTemplate(db, chai);
    await db.runAsync(`UPDATE templates SET dirty = 0 WHERE id = ?`, [id]);
    await saveTemplate(db, { ...chai, name: 'ATM', kind: 'transfer', accountId: 'a1', toAccountId: 'a2', categoryId: 'cat_food' }, id);
    const saved = await getTemplate(db, id);
    expect(saved).toMatchObject({ name: 'ATM', kind: 'transfer', categoryId: null, accountId: 'a1', toAccountId: 'a2' });
    expect((await db.getFirstAsync<{ dirty: number }>(`SELECT dirty FROM templates WHERE id = ?`, [id]))?.dirty).toBe(1);
  });

  it('soft deletes and restores', async () => {
    const db = await makeMigratedDb();
    const id = await saveTemplate(db, chai);
    await deleteTemplate(db, id);
    expect(await listTemplates(db)).toEqual([]);
    expect((await db.getFirstAsync<{ deleted_at: string | null }>(`SELECT deleted_at FROM templates WHERE id = ?`, [id]))?.deleted_at).toBeTruthy();
    // The name is free again while deleted.
    await saveTemplate(db, chai);
    await restoreTemplate(db, id);
    expect(await listTemplates(db)).toHaveLength(2);
  });

  it('reorders', async () => {
    const db = await makeMigratedDb();
    const a = await saveTemplate(db, chai);
    const b = await saveTemplate(db, { ...chai, name: 'Metro' });
    const c = await saveTemplate(db, { ...chai, name: 'Paper' });
    await moveTemplate(db, c, -1);
    expect((await listTemplates(db)).map((t) => t.id)).toEqual([a, c, b]);
    await moveTemplate(db, a, -1); // already first: no-op
    expect((await listTemplates(db)).map((t) => t.id)).toEqual([a, c, b]);
  });

  it('logs a transaction from a template, using the name when there is no note', async () => {
    const db = await makeMigratedDb();
    const id = await saveTemplate(db, { ...chai, accountId: 'gone' });
    const template = (await getTemplate(db, id))!;
    const txId = await logTemplate(db, template, { occurredOn: '2026-11-28' });
    expect(await getTransaction(db, txId)).toMatchObject({
      kind: 'expense',
      amountMinor: 2000,
      categoryId: 'cat_food',
      accountId: null, // the account no longer exists
      note: 'Chai',
      occurredOn: '2026-11-28',
    });
  });

  it('needs an amount to log, and a category that still exists', async () => {
    const db = await makeMigratedDb();
    const open = (await getTemplate(db, await saveTemplate(db, { ...chai, amountMinor: null })))!;
    await expect(logTemplate(db, open, { occurredOn: '2026-11-28' })).rejects.toThrow('no amount');
    expect(await logTemplate(db, open, { occurredOn: '2026-11-28', amountMinor: 1500 })).toBeTruthy();

    await db.runAsync(`UPDATE categories SET deleted_at = 'x' WHERE id = 'cat_food'`);
    await expect(logTemplate(db, open, { occurredOn: '2026-11-28', amountMinor: 1500 })).rejects.toThrow('category');
  });

  it('is removed when local data is wiped', async () => {
    const db = await makeMigratedDb();
    await saveTemplate(db, chai);
    await wipeLocalData(db);
    expect(await listTemplates(db)).toEqual([]);
  });
});
