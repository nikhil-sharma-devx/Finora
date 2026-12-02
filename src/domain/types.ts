import type { IsoDate } from './dates';

/** Categories are for spending and earning; transfers between your own accounts have no category. */
export type CategoryKind = 'expense' | 'income';
export type TxKind = CategoryKind | 'transfer';
export type TxSource = 'manual' | 'import';

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  /** Icon name from the app's icon set (see src/ui/icon.tsx). */
  icon: string;
  color: string;
}

export interface Transaction {
  id: string;
  kind: TxKind;
  /** Always positive; `kind` carries the direction. */
  amountMinor: number;
  /** Required for expenses and income, null for transfers. */
  categoryId: string | null;
  /** The account the money left (expense, transfer) or arrived in (income). Null = not tracked. */
  accountId: string | null;
  /** Transfers only: the account the money moved into. Null = an account not tracked in Finora. */
  toAccountId: string | null;
  note: string;
  occurredOn: IsoDate;
  /** "HH:MM" in IST, or null for entries without a known time (imports, entries from before v1.4). */
  occurredTime: string | null;
  source: TxSource;
  /** Set for imported rows so the same statement line is never imported twice. */
  dedupeKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TransactionInput = Pick<
  Transaction,
  'kind' | 'amountMinor' | 'categoryId' | 'accountId' | 'toAccountId' | 'note' | 'occurredOn'
> & {
  /** Left out: a new manual entry dated today gets the current IST time; anything else gets none. */
  occurredTime?: string | null;
};

export type NewTransaction = TransactionInput & {
  source?: TxSource;
  dedupeKey?: string | null;
};

export interface Budget {
  id: string;
  /** null = overall monthly budget across all expenses. */
  categoryId: string | null;
  amountMinor: number;
}

export type AccountType = 'bank' | 'credit_card' | 'cash' | 'wallet';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** Bank or card issuer, e.g. "HDFC Bank". */
  institution: string;
  /** Last four digits only, for recognising the account. Full numbers are never stored. */
  last4: string | null;
  /**
   * The balance the user entered, as it stood on `balanceAsOf`. For credit
   * cards this is negative: ₹5,000 outstanding is stored as -500000.
   */
  openingBalanceMinor: number;
  /**
   * The date that balance was true on. Transactions dated on or before it are
   * already included in it, except ones the user adds by hand later that same
   * day. Null for accounts created before this existed: the balance then
   * applies before every transaction.
   */
  balanceAsOf: IsoDate | null;
  /** When the balance was entered, to tell same-day transactions apart. */
  balanceSetAt: string | null;
  creditLimitMinor: number | null;
  /** Credit cards: day of the month the bill is generated (1-31). */
  statementDay: number | null;
  /** Credit cards: day of the month payment is due (1-31). */
  dueDay: number | null;
  color: string;
  /**
   * When the account was archived (closed, kept for history). Archived
   * accounts are hidden from pickers and the main lists but still count in
   * net worth and name their old transactions. Optional so form inputs can
   * leave it out.
   */
  archivedAt?: string | null;
}

export interface AccountWithBalance extends Account {
  /** For credit cards, negative while money is owed. */
  balanceMinor: number;
}
