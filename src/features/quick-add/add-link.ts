import { suggestCategoryId } from '@/domain/categories';
import type { TxKind } from '@/domain/types';

const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;
const NOTE_MAX = 200;

export interface AddLink {
  kind: TxKind;
  amount?: string;
  note?: string;
  categoryId?: string;
}

/** What `finora://add?amount=500&note=petrol` fills in. Anything malformed is dropped, never guessed. */
export function parseAddLink(params: { amount?: string; note?: string; kind?: string }): AddLink {
  const kind: TxKind = params.kind === 'income' ? 'income' : 'expense';
  const amount = params.amount && AMOUNT.test(params.amount.trim()) ? params.amount.trim() : undefined;
  const note = params.note?.trim().slice(0, NOTE_MAX) || undefined;
  const categoryId = note ? suggestCategoryId(note, kind) : undefined;
  return { kind, amount, note, categoryId: categoryId || undefined };
}
