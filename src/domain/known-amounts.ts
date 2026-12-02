import { monthlyEquivalentMinor, type Frequency } from './recurrence';

interface RuleLike {
  name: string;
  kind: 'expense' | 'income' | 'transfer';
  amountMinor: number;
  frequency: Frequency;
  nextDue: string | null;
}

export const RENT_NAME = /\brent\b/i;
export const SIP_NAME = /\b(sip|mutual\s*funds?)\b/i;

/**
 * What the user has already told Finora about a monthly commitment such as rent or a SIP: the monthly total of
 * their active recurring items whose name matches. Screens use it to prefill amounts instead of asking again.
 * Null when there is no such item.
 */
export function recurringMonthlyMinor(rules: readonly RuleLike[], name: RegExp): number | null {
  const matches = rules.filter((r) => r.kind !== 'income' && r.nextDue !== null && name.test(r.name));
  if (matches.length === 0) return null;
  return matches.reduce((sum, r) => sum + monthlyEquivalentMinor(r.amountMinor, r.frequency), 0);
}
