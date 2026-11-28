import { transferHint } from '@/domain/accounts';
import { suggestCategoryId } from '@/domain/categories';
import { learnedCategory } from '@/domain/merchant';
import type { Account, NewTransaction } from '@/domain/types';

import type { StatementLine } from './types';

export interface PlannedImport {
  line: StatementLine;
  transaction: NewTransaction & { dedupeKey: string };
  /** Why a line became a transfer, for the review screen. */
  transferReason: 'card_payment' | 'cash_withdrawal' | null;
}

/** Keys are scoped to the account, so identical lines on two different cards are both kept. */
export function scopedDedupeKey(accountId: string | null, lineKey: string): string {
  return accountId ? `${accountId}|${lineKey}` : lineKey;
}

/**
 * Turns statement lines into transactions for `account`. Card bill payments
 * and ATM withdrawals become transfers between your own accounts, so they are
 * not counted as spending (the purchases on the card already are).
 */
export function planImport(
  lines: readonly StatementLine[],
  account: Account | null,
  accounts: readonly Account[],
  /** Categories the user taught Finora, keyed "kind:merchant" (see learnedCategory). */
  learned: ReadonlyMap<string, string> = new Map(),
): PlannedImport[] {
  const cards = accounts.filter((a) => a.type === 'credit_card' && a.id !== account?.id);
  const cash = accounts.find((a) => a.type === 'cash');

  return lines.map((line) => {
    const base = {
      amountMinor: line.amountMinor,
      note: line.description,
      occurredOn: line.occurredOn,
      dedupeKey: scopedDedupeKey(account?.id ?? null, line.dedupeKey),
    };
    const hint = transferHint(line.description, line.kind === 'income' ? 'in' : 'out', account?.type ?? null);

    if (hint?.kind === 'card_payment' && account?.type === 'credit_card') {
      return {
        line,
        transferReason: 'card_payment',
        transaction: { ...base, kind: 'transfer', categoryId: null, accountId: null, toAccountId: account.id },
      };
    }
    if (hint?.kind === 'card_payment' && account) {
      // Match the paid card by its last 4 digits in the narration, or use the only card there is.
      const byDigits = cards.find((c) => c.last4 && line.description.includes(c.last4));
      const target = byDigits ?? (cards.length === 1 ? cards[0] : null);
      return {
        line,
        transferReason: 'card_payment',
        transaction: { ...base, kind: 'transfer', categoryId: null, accountId: account.id, toAccountId: target?.id ?? null },
      };
    }
    if (hint?.kind === 'cash_withdrawal' && account) {
      return {
        line,
        transferReason: 'cash_withdrawal',
        transaction: { ...base, kind: 'transfer', categoryId: null, accountId: account.id, toAccountId: cash?.id ?? null },
      };
    }

    return {
      line,
      transferReason: null,
      transaction: {
        ...base,
        kind: line.kind,
        categoryId: learnedCategory(learned, line.description, line.kind) ?? suggestCategoryId(line.description, line.kind),
        accountId: account?.id ?? null,
        toAccountId: null,
      },
    };
  });
}
