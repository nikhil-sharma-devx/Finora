/**
 * A transaction draft: what voice entry (and templates without an amount)
 * hand to the transaction form for the user to check and confirm. Drafts
 * are never saved on their own.
 */
import { isIsoDate } from '@/domain/nl-query';
import type { IsoDate } from '@/domain/dates';
import type { TxKind } from '@/domain/types';

import type { AssistantContext } from '../ask/assistant-context';

export interface TxDraft {
  kind: TxKind;
  /** Null = the user types the amount. */
  amountMinor: number | null;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  note: string;
  occurredOn: IsoDate;
}

export const MAX_DRAFTS = 10;
const MAX_NOTE = 100;
const MAX_AMOUNT_MINOR = 1e13;

/**
 * Re-checks drafts from the server against what is on this phone (the
 * server already validated them; this guards against a stale category list
 * or a changed server). Unknown ids become null; drafts without a usable
 * amount are dropped.
 */
export function sanitizeDrafts(raw: unknown, ctx: Pick<AssistantContext, 'today' | 'categories' | 'accounts'>): TxDraft[] {
  if (!Array.isArray(raw)) return [];
  const categoryKind = new Map(ctx.categories.map((c) => [c.id, c.kind]));
  const accountIds = new Set(ctx.accounts.map((a) => a.id));
  const out: TxDraft[] = [];
  for (const item of raw.slice(0, MAX_DRAFTS)) {
    if (typeof item !== 'object' || item === null) continue;
    const d = item as Record<string, unknown>;
    const kind: TxKind = d.kind === 'income' || d.kind === 'transfer' ? d.kind : 'expense';
    const amount = d.amountMinor;
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_MINOR) continue;
    const accountId = typeof d.accountId === 'string' && accountIds.has(d.accountId) ? d.accountId : null;
    out.push({
      kind,
      amountMinor: amount,
      categoryId: kind !== 'transfer' && typeof d.categoryId === 'string' && categoryKind.get(d.categoryId) === kind ? d.categoryId : null,
      accountId,
      toAccountId:
        kind === 'transfer' && typeof d.toAccountId === 'string' && accountIds.has(d.toAccountId) && d.toAccountId !== accountId ? d.toAccountId : null,
      note: typeof d.note === 'string' ? d.note.trim().slice(0, MAX_NOTE) : '',
      occurredOn: isIsoDate(d.occurredOn) ? d.occurredOn : ctx.today,
    });
  }
  return out;
}

/** Drafts travel to the form as one route param. */
export function encodeDrafts(drafts: readonly TxDraft[]): string {
  return JSON.stringify(drafts.slice(0, MAX_DRAFTS));
}

/** Parses the route param back. Anything malformed is skipped, never trusted. */
export function decodeDrafts(param: string | undefined, today: IsoDate): TxDraft[] {
  if (!param) return [];
  try {
    const raw: unknown = JSON.parse(param);
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_DRAFTS).flatMap((item): TxDraft[] => {
      if (typeof item !== 'object' || item === null) return [];
      const d = item as Record<string, unknown>;
      const kind: TxKind = d.kind === 'income' || d.kind === 'transfer' ? d.kind : 'expense';
      const amount = typeof d.amountMinor === 'number' && Number.isSafeInteger(d.amountMinor) && d.amountMinor > 0 ? d.amountMinor : null;
      const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
      return [
        {
          kind,
          amountMinor: amount,
          categoryId: kind === 'transfer' ? null : str(d.categoryId),
          accountId: str(d.accountId),
          toAccountId: kind === 'transfer' ? str(d.toAccountId) : null,
          note: typeof d.note === 'string' ? d.note.slice(0, MAX_NOTE) : '',
          occurredOn: isIsoDate(d.occurredOn) ? d.occurredOn : today,
        },
      ];
    });
  } catch {
    return [];
  }
}
