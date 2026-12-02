import type { Account, AccountType, AccountWithBalance } from './types';

export const ACCOUNT_TYPES: readonly { type: AccountType; label: string; icon: string; color: string }[] = [
  { type: 'bank', label: 'Bank account', icon: 'landmark', color: '#0F766E' },
  { type: 'credit_card', label: 'Credit card', icon: 'credit-card', color: '#7C3AED' },
  { type: 'cash', label: 'Cash', icon: 'banknote', color: '#15803D' },
  { type: 'wallet', label: 'Wallet', icon: 'smartphone', color: '#C2410C' },
];

export function accountTypeInfo(type: AccountType) {
  return ACCOUNT_TYPES.find((t) => t.type === type)!;
}

export const isCreditCard = (account: Pick<Account, 'type'>) => account.type === 'credit_card';

export function accountLabel(account: Pick<Account, 'name' | 'last4'>): string {
  return account.last4 ? `${account.name} ••${account.last4}` : account.name;
}

/** Amount owed on a card (0 when the card is in credit). */
export function outstandingMinor(account: AccountWithBalance): number {
  return Math.max(-account.balanceMinor, 0);
}

export function availableCreditMinor(account: AccountWithBalance): number | null {
  return account.creditLimitMinor === null ? null : account.creditLimitMinor - outstandingMinor(account);
}

export interface NetWorth {
  /** Bank, cash and wallet balances. */
  assetsMinor: number;
  /** Total owed on credit cards. */
  cardDebtMinor: number;
  /** Outstanding loan principal. */
  loanDebtMinor: number;
  netMinor: number;
}

export function netWorth(accounts: readonly AccountWithBalance[], loanDebtMinor = 0): NetWorth {
  let assetsMinor = 0;
  let cardDebtMinor = 0;
  for (const a of accounts) {
    if (isCreditCard(a)) cardDebtMinor += outstandingMinor(a);
    else assetsMinor += a.balanceMinor;
  }
  // A card in credit counts towards what you own.
  const cardCredit = accounts.filter(isCreditCard).reduce((sum, a) => sum + Math.max(a.balanceMinor, 0), 0);
  return { assetsMinor: assetsMinor + cardCredit, cardDebtMinor, loanDebtMinor, netMinor: assetsMinor + cardCredit - cardDebtMinor - loanDebtMinor };
}

/** Statement lines that are paying off a credit card rather than spending. */
const CARD_PAYMENT_PATTERN =
  /\b(payment received|thank you|autopay|auto debit|bbps|card ?payment|cc ?payment|credit card (bill|payment)|cred club|cheq)\b/i;
const CASH_WITHDRAWAL_PATTERN = /\b(atm|cash wdl|cash withdrawal|nwd|atw)\b/i;

export type TransferHint = { kind: 'card_payment' } | { kind: 'cash_withdrawal' } | null;

/**
 * Recognises statement lines that move money between your own accounts, so
 * they are recorded as transfers instead of being counted as spending twice
 * (once on the card, again when the bill is paid).
 */
export function transferHint(description: string, direction: 'in' | 'out', accountType: AccountType | null): TransferHint {
  if (CARD_PAYMENT_PATTERN.test(description)) {
    if (accountType === 'credit_card' && direction === 'in') return { kind: 'card_payment' };
    if (accountType !== 'credit_card' && direction === 'out') return { kind: 'card_payment' };
  }
  if (direction === 'out' && accountType !== 'credit_card' && CASH_WITHDRAWAL_PATTERN.test(description)) {
    return { kind: 'cash_withdrawal' };
  }
  return null;
}
