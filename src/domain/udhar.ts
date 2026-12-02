/**
 * Udhar: informal money lent to or borrowed from someone, with no bill, EMI or due date behind it.
 * Each entry can be paid back in parts, on any day, through any account.
 */
export type UdharDirection = 'lent' | 'borrowed';

export interface UdharPaymentLike {
  amountMinor: number;
}

export interface UdharEntryLike {
  id: string;
  personName: string;
  direction: UdharDirection;
  amountMinor: number;
  payments: readonly UdharPaymentLike[];
}

export function paidMinor(entry: Pick<UdharEntryLike, 'payments'>): number {
  return entry.payments.reduce((s, p) => s + p.amountMinor, 0);
}

export function remainingMinor(entry: Pick<UdharEntryLike, 'amountMinor' | 'payments'>): number {
  return Math.max(entry.amountMinor - paidMinor(entry), 0);
}

export interface UdharPerson {
  /** Lower-cased key used to group the same person typed with different capitals. */
  key: string;
  name: string;
  /** Still to get back from them. */
  owedToYouMinor: number;
  /** Still to give back to them. */
  youOweMinor: number;
}

export const personKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();

export function summarizeUdhar(entries: readonly UdharEntryLike[]): { owedToYouMinor: number; youOweMinor: number; people: UdharPerson[] } {
  const byKey = new Map<string, UdharPerson>();
  let owedToYouMinor = 0;
  let youOweMinor = 0;
  for (const entry of entries) {
    const left = remainingMinor(entry);
    if (left === 0) continue;
    const key = personKey(entry.personName);
    const person = byKey.get(key) ?? { key, name: entry.personName.trim(), owedToYouMinor: 0, youOweMinor: 0 };
    if (entry.direction === 'lent') {
      person.owedToYouMinor += left;
      owedToYouMinor += left;
    } else {
      person.youOweMinor += left;
      youOweMinor += left;
    }
    byKey.set(key, person);
  }
  const people = [...byKey.values()].sort((a, b) => b.owedToYouMinor + b.youOweMinor - (a.owedToYouMinor + a.youOweMinor));
  return { owedToYouMinor, youOweMinor, people };
}

/**
 * Which way money moves in an account. Lending sends money out and getting it back brings it in; borrowing is the
 * reverse. The account for each step is chosen separately, so money borrowed into UPI can be returned from cash.
 */
export function accountEffect(direction: UdharDirection, step: 'start' | 'repay'): 'out' | 'in' {
  const lent = direction === 'lent';
  return (lent && step === 'start') || (!lent && step === 'repay') ? 'out' : 'in';
}
