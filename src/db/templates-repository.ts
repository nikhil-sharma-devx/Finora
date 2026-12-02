/**
 * Quick-add templates ("Chai ₹20", "Metro ₹40"). A template with an amount
 * logs a transaction in one tap; one without an amount opens the prefilled
 * form. Templates sync like every other table: dirty = 1 on each write and
 * soft delete, so the deletion reaches other devices.
 */
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { IsoDate } from '@/domain/dates';
import type { TxKind } from '@/domain/types';

import { emitLocalChange } from './changes';
import { createTransaction, validateTransaction } from './repository';

const now = () => new Date().toISOString();

export const TEMPLATE_NAME_MAX = 40;

export interface Template {
  id: string;
  name: string;
  kind: TxKind;
  /** Null = ask for the amount each time. */
  amountMinor: number | null;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  note: string;
  sortOrder: number;
}

export type TemplateInput = Omit<Template, 'id' | 'sortOrder'>;

interface TemplateRow {
  id: string;
  name: string;
  kind: TxKind;
  amount_minor: number | null;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  note: string;
  sort_order: number;
}

const toTemplate = (r: TemplateRow): Template => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  amountMinor: r.amount_minor,
  categoryId: r.category_id,
  accountId: r.account_id,
  toAccountId: r.to_account_id,
  note: r.note,
  sortOrder: r.sort_order,
});

const COLUMNS = 'id, name, kind, amount_minor, category_id, account_id, to_account_id, note, sort_order';

export async function listTemplates(db: SQLiteDatabase): Promise<Template[]> {
  const rows = await db.getAllAsync<TemplateRow>(
    `SELECT ${COLUMNS} FROM templates WHERE deleted_at IS NULL ORDER BY sort_order, created_at, name`,
  );
  return rows.map(toTemplate);
}

export async function getTemplate(db: SQLiteDatabase, id: string): Promise<Template | null> {
  const row = await db.getFirstAsync<TemplateRow>(`SELECT ${COLUMNS} FROM templates WHERE id = ? AND deleted_at IS NULL`, [id]);
  return row ? toTemplate(row) : null;
}

export function validateTemplate(input: TemplateInput): void {
  const name = input.name.trim();
  if (name === '') throw new Error('Give the template a name, e.g. "Chai".');
  if (name.length > TEMPLATE_NAME_MAX) throw new Error(`Keep the name under ${TEMPLATE_NAME_MAX} characters.`);
  if (input.amountMinor !== null && (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)) {
    throw new Error('The amount must be greater than zero, or left empty to ask each time.');
  }
  // Same rules as a transaction; the amount is checked above because it may be empty.
  validateTransaction({ ...input, amountMinor: input.amountMinor ?? 1, occurredOn: '2000-01-01' });
}

/** Creates a template, or updates it when `id` is given. Returns the id. */
export async function saveTemplate(db: SQLiteDatabase, input: TemplateInput, id?: string): Promise<string> {
  validateTemplate(input);
  const name = input.name.trim();
  const clash = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM templates WHERE deleted_at IS NULL AND lower(name) = lower(?) AND id IS NOT ?`,
    [name, id ?? null],
  );
  if (clash) throw new Error(`You already have a template called "${name}".`);

  const t = now();
  const values = [
    name,
    input.kind,
    input.amountMinor,
    input.kind === 'transfer' ? null : input.categoryId,
    input.accountId,
    input.kind === 'transfer' ? input.toAccountId : null,
    input.note.trim(),
  ];
  if (id) {
    const result = await db.runAsync(
      `UPDATE templates SET name = ?, kind = ?, amount_minor = ?, category_id = ?, account_id = ?, to_account_id = ?, note = ?,
         deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...values, t, id],
    );
    if (result.changes === 0) throw new Error('This template no longer exists.');
  } else {
    id = `tpl-${Crypto.randomUUID()}`;
    const order = await db.getFirstAsync<{ n: number }>(`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM templates WHERE deleted_at IS NULL`);
    await db.runAsync(
      `INSERT INTO templates (id, name, kind, amount_minor, category_id, account_id, to_account_id, note, sort_order, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, ...values, order?.n ?? 0, t, t],
    );
  }
  emitLocalChange();
  return id;
}

/** Soft delete, so the deletion syncs to other devices. */
export async function deleteTemplate(db: SQLiteDatabase, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE templates SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  emitLocalChange();
}

/** Undoes a delete. */
export async function restoreTemplate(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE templates SET deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`, [now(), id]);
  emitLocalChange();
}

/** Moves a template one place up (-1) or down (+1), renumbering the list so the order is stable on every device. */
export async function moveTemplate(db: SQLiteDatabase, id: string, delta: -1 | 1): Promise<void> {
  const list = await listTemplates(db);
  const from = list.findIndex((x) => x.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  const t = now();
  await db.withTransactionAsync(async () => {
    for (const [index, template] of list.entries()) {
      if (template.sortOrder === index) continue;
      await db.runAsync(`UPDATE templates SET sort_order = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [index, t, template.id]);
    }
  });
  emitLocalChange();
}

/**
 * Records a transaction from a template. Accounts and categories that were
 * deleted since the template was made are dropped (an expense falls back to
 * no account; a missing category is an error the user must fix).
 */
export async function logTemplate(
  db: SQLiteDatabase,
  template: Template,
  options: { occurredOn: IsoDate; amountMinor?: number },
): Promise<string> {
  const amountMinor = options.amountMinor ?? template.amountMinor;
  if (amountMinor === null) throw new Error(`"${template.name}" has no amount. Enter one in the form.`);
  const live = async (table: 'accounts' | 'categories', id: string | null) =>
    id ? Boolean(await db.getFirstAsync(`SELECT 1 FROM ${table} WHERE id = ? AND deleted_at IS NULL`, [id])) : false;

  const accountId = (await live('accounts', template.accountId)) ? template.accountId : null;
  const toAccountId = (await live('accounts', template.toAccountId)) ? template.toAccountId : null;
  if (template.kind !== 'transfer' && !(await live('categories', template.categoryId))) {
    throw new Error(`The category of "${template.name}" was removed. Edit the template to choose another one.`);
  }
  return createTransaction(db, {
    kind: template.kind,
    amountMinor,
    categoryId: template.kind === 'transfer' ? null : template.categoryId,
    accountId,
    toAccountId: template.kind === 'transfer' ? toAccountId : null,
    note: template.note || template.name,
    occurredOn: options.occurredOn,
  });
}
