/**
 * Shared expenses ("splits"). Only your own share counts as spending: when you
 * pay for others, their part is money you're owed, and when someone pays for
 * you, your part is money you owe. Pure rules, no I/O.
 */

/** Splits `totalMinor` into `count` equal shares that add up exactly (leftover paise go to the first shares). */
export function equalShares(totalMinor: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(totalMinor / count);
  const remainder = totalMinor - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0));
}

export interface SplitInput {
  totalMinor: number;
  /** 'me' or the id of the person who paid the whole bill. */
  paidBy: string;
  /** Your own share. */
  myShareMinor: number;
  /** Everyone else's share, by person id. */
  shares: ReadonlyMap<string, number>;
}

export function validateSplit(split: SplitInput): string | null {
  if (!Number.isSafeInteger(split.totalMinor) || split.totalMinor <= 0) return 'Enter the total bill amount.';
  if (split.shares.size === 0) return 'Add at least one person to split with.';
  const values = [split.myShareMinor, ...split.shares.values()];
  if (values.some((v) => !Number.isSafeInteger(v) || v < 0)) return 'Shares cannot be negative.';
  if (values.reduce((s, v) => s + v, 0) !== split.totalMinor) return 'The shares must add up to the total.';
  if (split.paidBy !== 'me' && !split.shares.has(split.paidBy)) return 'The person who paid must be part of the split.';
  return null;
}

/**
 * What each person owes you because of one split (negative = you owe them).
 * When you paid: everyone owes you their share. When someone else paid: you
 * owe them your share (what others owe each other is not your business).
 */
export function balancesFromSplit(split: SplitInput): Map<string, number> {
  const result = new Map<string, number>();
  if (split.paidBy === 'me') {
    for (const [person, share] of split.shares) if (share > 0) result.set(person, share);
  } else if (split.myShareMinor > 0) {
    result.set(split.paidBy, -split.myShareMinor);
  }
  return result;
}

export interface LedgerEntry {
  personId: string;
  /** Positive: they owe you more. Negative: you owe them more. */
  deltaMinor: number;
}

/** Net balance per person: positive = they owe you, negative = you owe them. Zero balances are omitted. */
export function netBalances(entries: readonly LedgerEntry[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(e.personId, (totals.get(e.personId) ?? 0) + e.deltaMinor);
  for (const [person, total] of totals) if (total === 0) totals.delete(person);
  return totals;
}

/**
 * How a split is recorded so that reports and account balances stay right:
 * - you paid: your share is an expense from your account, and the rest is a
 *   transfer out of it ("lent"), which isn't spending;
 * - someone else paid: your share is an expense paid from outside Finora (no
 *   account changes until you pay them back).
 */
export function splitTransactions(split: SplitInput): { expenseMinor: number; lentMinor: number } {
  return split.paidBy === 'me'
    ? { expenseMinor: split.myShareMinor, lentMinor: split.totalMinor - split.myShareMinor }
    : { expenseMinor: split.myShareMinor, lentMinor: 0 };
}
