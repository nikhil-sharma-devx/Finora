import { accountTypeInfo } from '@/domain/accounts';
import type { IsoDate } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import type { Account, Category } from '@/domain/types';

/** Must match the limits in supabase/functions/assistant. */
const MAX_CATEGORIES = 200;
const MAX_ACCOUNTS = 50;
const MAX_NAME = 60;

/**
 * What the assistant needs to map words to the user's own categories and
 * accounts: names, kinds and ids only. Never balances, card digits or
 * transactions.
 */
export interface AssistantContext {
  today: IsoDate;
  currency: CurrencyCode;
  categories: { id: string; name: string; kind: Category['kind'] }[];
  accounts: { id: string; name: string }[];
}

const clip = (name: string) => name.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_NAME) || '?';

export function buildAssistantContext(
  today: IsoDate,
  currency: CurrencyCode,
  categories: readonly Category[],
  accounts: readonly Pick<Account, 'id' | 'name' | 'type'>[],
): AssistantContext {
  return {
    today,
    currency,
    categories: categories.slice(0, MAX_CATEGORIES).map((c) => ({ id: c.id, name: clip(c.name), kind: c.kind })),
    // The type tells "HDFC" the bank account from "HDFC" the credit card.
    accounts: accounts.slice(0, MAX_ACCOUNTS).map((a) => ({ id: a.id, name: clip(`${a.name} (${accountTypeInfo(a.type).label.toLowerCase()})`) })),
  };
}
