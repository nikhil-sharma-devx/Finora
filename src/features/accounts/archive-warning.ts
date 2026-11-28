import type { AccountWithBalance } from '@/domain/types';

/**
 * The confirmation text for archiving. Warns when money is still in, or owed
 * on, the account: archiving hides it but the money still exists, so it keeps
 * counting in net worth. `formatted` is the absolute balance, formatted.
 */
export function archiveWarning(account: Pick<AccountWithBalance, 'type' | 'balanceMinor'>, formatted: string): string {
  const base = 'It’s hidden from account lists and pickers, and its reminders stop. Its transactions stay, and you can unarchive it any time.';
  const balance = account.balanceMinor;
  if (balance === 0) return base;
  const isCard = account.type === 'credit_card';
  const what =
    isCard && balance < 0
      ? `${formatted} is still owed on this card`
      : isCard
        ? `This card is ${formatted} in credit`
        : balance < 0
          ? `This account is overdrawn by ${formatted}`
          : `This account still has ${formatted}`;
  return `${what}. Archived accounts keep counting in your net worth, so settle or move the money first if the account is closed.\n\n${base}`;
}
