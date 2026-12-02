/**
 * Unusual spending: a category running well above its usual week ("Food delivery is 2.3× your usual this
 * week"), and a large card charge from a merchant never seen before ("A new ₹4,999 charge on your HDFC
 * card"). Each finding has a stable key, so it is reported once. Amounts are in minor units.
 */
import { addDays, type IsoDate } from './dates';
import { merchantKey } from './merchant';

export interface SpendTx {
  id: string;
  amountMinor: number;
  categoryId: string | null;
  accountId: string | null;
  note: string;
  occurredOn: IsoDate;
}

export type UnusualFinding =
  | { kind: 'category_week'; key: string; categoryId: string; weekMinor: number; usualMinor: number; ratio: number }
  | { kind: 'new_card_charge'; key: string; transactionId: string; accountId: string; amountMinor: number; note: string };

/** A category's week must be at least this many times its usual week, and this much above it. */
const RATIO = 2;
const MIN_EXTRA_MINOR = 50000; // ₹500
/** A first-time card charge at or above this is worth a heads-up. */
const NEW_CHARGE_MINOR = 200000; // ₹2,000
const HISTORY_WEEKS = 8;

export function findUnusualSpending(
  transactions: readonly SpendTx[],
  today: IsoDate,
  isCard: (accountId: string | null) => boolean,
  /** Merchant keys seen on any account in the months before the recent window. */
  knownMerchants: ReadonlySet<string>,
): UnusualFinding[] {
  const weekStart = addDays(today, -6);
  const historyStart = addDays(weekStart, -7 * HISTORY_WEEKS);
  const week = new Map<string, number>();
  const history = new Map<string, number>();
  for (const tx of transactions) {
    if (!tx.categoryId || tx.occurredOn > today || tx.occurredOn < historyStart) continue;
    const bucket = tx.occurredOn >= weekStart ? week : history;
    bucket.set(tx.categoryId, (bucket.get(tx.categoryId) ?? 0) + tx.amountMinor);
  }
  const findings: UnusualFinding[] = [];
  for (const [categoryId, weekMinor] of week) {
    const usualMinor = Math.round((history.get(categoryId) ?? 0) / HISTORY_WEEKS);
    // A category with no usual spending is not "unusual", just new.
    if (usualMinor <= 0) continue;
    const ratio = weekMinor / usualMinor;
    if (ratio >= RATIO && weekMinor - usualMinor >= MIN_EXTRA_MINOR) {
      findings.push({ kind: 'category_week', key: `week:${categoryId}:${weekStart}`, categoryId, weekMinor, usualMinor, ratio });
    }
  }

  const recentFrom = addDays(today, -2);
  for (const tx of transactions) {
    if (tx.occurredOn < recentFrom || tx.occurredOn > today || !isCard(tx.accountId) || tx.amountMinor < NEW_CHARGE_MINOR) continue;
    const merchant = merchantKey(tx.note);
    if (!merchant || knownMerchants.has(merchant)) continue;
    findings.push({ kind: 'new_card_charge', key: `charge:${tx.id}`, transactionId: tx.id, accountId: tx.accountId ?? '', amountMinor: tx.amountMinor, note: tx.note });
  }
  return findings.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'new_card_charge' ? -1 : 1));
}
