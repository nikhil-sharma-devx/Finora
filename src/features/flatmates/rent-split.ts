/**
 * Shared rent and bills, built on Finora's existing splits.
 *
 * Nothing is counted twice:
 * - You pay the landlord: your own share is the monthly reminder's expense, and the monthly split records only
 *   the flatmates' shares (money you lent, so it is a transfer and not spending).
 * - A flatmate pays: the split records your share as an expense you owe them, and no reminder is created.
 * Pure rules, no I/O.
 */
import type { RecurringInput } from '@/db/planning-repository';
import type { SplitSaveInput } from '@/db/splits-repository';
import { addDays, formatMonth, type IsoDate, type MonthKey } from '@/domain/dates';
import { equalShares } from '@/domain/splits';
import { isUpiId, upiPayLink } from '@/features/splits/udhaar-message';

export interface FlatmateShare {
  personId: string;
  shareMinor: number;
}

export interface RentArrangement {
  /** "Rent", "Electricity"... */
  title: string;
  totalMinor: number;
  myShareMinor: number;
  /** Day of the month it is due, 1-28. */
  dueDay: number;
  flatmates: FlatmateShare[];
  /** 'me' when you pay the landlord, otherwise the id of the flatmate who does. */
  paidBy: string;
  /** The account you pay from (only used when you pay). */
  accountId: string | null;
  /** The monthly reminder for your share, when you pay. */
  ruleId: string | null;
  /** Month ("YYYY-MM") -> id of the split that logged it. */
  logged: Record<string, string>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const sum = (values: readonly number[]) => values.reduce((s, v) => s + v, 0);

/** Equal shares for you and `count` flatmates (leftover paise go to you first), or your own share with the rest split equally. */
export function shareBreakdown(totalMinor: number, count: number, myShareOverride: number | null): { myShareMinor: number; flatmateShares: number[] } {
  if (count <= 0 || !Number.isSafeInteger(totalMinor) || totalMinor <= 0) return { myShareMinor: 0, flatmateShares: [] };
  if (myShareOverride !== null && Number.isSafeInteger(myShareOverride) && myShareOverride >= 0 && myShareOverride <= totalMinor) {
    return { myShareMinor: myShareOverride, flatmateShares: equalShares(totalMinor - myShareOverride, count) };
  }
  const [mine, ...rest] = equalShares(totalMinor, count + 1);
  return { myShareMinor: mine, flatmateShares: rest };
}

export function validateArrangement(a: RentArrangement): string | null {
  if (a.title.trim() === '') return 'Give it a name, e.g. "Rent".';
  if (!Number.isSafeInteger(a.totalMinor) || a.totalMinor <= 0) return 'Enter the total amount.';
  if (!Number.isInteger(a.dueDay) || a.dueDay < 1 || a.dueDay > 28) return 'Choose a due day between 1 and 28.';
  if (a.flatmates.length === 0) return 'Add at least one flatmate.';
  if (new Set(a.flatmates.map((f) => f.personId)).size !== a.flatmates.length) return 'A flatmate is listed twice.';
  if (a.flatmates.some((f) => !Number.isSafeInteger(f.shareMinor) || f.shareMinor < 0)) return 'Shares cannot be negative.';
  if (!Number.isSafeInteger(a.myShareMinor) || a.myShareMinor < 0) return 'Shares cannot be negative.';
  if (a.myShareMinor + sum(a.flatmates.map((f) => f.shareMinor)) !== a.totalMinor) return 'The shares must add up to the total.';
  if (a.paidBy !== 'me' && !a.flatmates.some((f) => f.personId === a.paidBy)) return 'The person who pays must be one of the flatmates.';
  return null;
}

/** The due date in a month, or today when it has not fallen due yet (a bill is logged when it is paid, never in the future). */
export function loggedDate(month: MonthKey, dueDay: number, today: IsoDate): IsoDate {
  const due = `${month}-${pad(dueDay)}`;
  return due > today ? today : due;
}

/** The next due date on or after `today`. */
export function nextDueDate(dueDay: number, today: IsoDate): IsoDate {
  const thisMonth = `${today.slice(0, 7)}-${pad(dueDay)}`;
  if (thisMonth >= today) return thisMonth;
  const [y, m] = today.split('-').map(Number);
  const next = new Date(y, m, 1);
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(dueDay)}`;
}

/** The shared-expense entry for one month, ready for `saveSplit`. */
export function monthSplitInput(a: RentArrangement, month: MonthKey, categoryId: string, today: IsoDate): SplitSaveInput {
  const shares = new Map(a.flatmates.map((f) => [f.personId, f.shareMinor] as const));
  const title = `${a.title.trim()} ${formatMonth(month)}`;
  const occurredOn = loggedDate(month, a.dueDay, today);
  if (a.paidBy === 'me') {
    // Your own share is the reminder's expense; this entry only records what you paid for the others.
    return { title, occurredOn, totalMinor: sum([...shares.values()]), myShareMinor: 0, paidBy: 'me', categoryId, accountId: a.accountId, shares };
  }
  return { title, occurredOn, totalMinor: a.totalMinor, myShareMinor: a.myShareMinor, paidBy: a.paidBy, categoryId, accountId: null, shares };
}

/** The monthly reminder for your share (only when you pay the landlord yourself). */
export function reminderRuleInput(a: RentArrangement, categoryId: string, today: IsoDate): RecurringInput {
  return {
    name: `${a.title.trim()} (my share)`,
    kind: 'expense',
    amountMinor: a.myShareMinor,
    categoryId,
    accountId: a.accountId,
    toAccountId: null,
    frequency: 'monthly',
    anchorDate: nextDueDate(a.dueDay, today),
    endDate: null,
    mode: 'remind',
    note: 'Shared rent',
  };
}

export function parseArrangement(raw: string | null): RentArrangement | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<RentArrangement>;
    if (!v || typeof v !== 'object' || !Array.isArray(v.flatmates)) return null;
    const a: RentArrangement = {
      title: typeof v.title === 'string' ? v.title : 'Rent',
      totalMinor: Number(v.totalMinor),
      myShareMinor: Number(v.myShareMinor),
      dueDay: Number(v.dueDay),
      flatmates: v.flatmates
        .filter((f): f is FlatmateShare => typeof f?.personId === 'string' && Number.isFinite(Number(f.shareMinor)))
        .map((f) => ({ personId: f.personId, shareMinor: Number(f.shareMinor) })),
      paidBy: typeof v.paidBy === 'string' ? v.paidBy : 'me',
      accountId: typeof v.accountId === 'string' ? v.accountId : null,
      ruleId: typeof v.ruleId === 'string' ? v.ruleId : null,
      logged: v.logged && typeof v.logged === 'object' ? Object.fromEntries(Object.entries(v.logged).filter(([, id]) => typeof id === 'string')) : {},
    };
    return validateArrangement(a) === null ? a : null;
  } catch {
    return null;
  }
}

/** Each flatmate's UPI id, by person id. Anything that is not a UPI id is dropped. */
export function parseUpiMap(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object') return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && isUpiId(e[1])));
  } catch {
    return {};
  }
}

/** The UPI deep link that opens GPay, PhonePe or Paytm with the payee and amount filled in. */
export function settleLink(vpa: string, name: string, amountMinor: number, note: string): string {
  return upiPayLink(vpa, name, amountMinor, note);
}

export interface FlatmateBalance {
  personId: string;
  name: string;
  /** Positive: they owe you. Negative: you owe them. */
  balanceMinor: number;
}

/** Balances of this arrangement's flatmates, from the existing people ledger; whoever owes the most to you comes first. */
export function flatmateBalances(people: readonly { id: string; name: string; balanceMinor: number }[], a: RentArrangement): FlatmateBalance[] {
  const byId = new Map(people.map((p) => [p.id, p]));
  return a.flatmates
    .map((f) => ({ personId: f.personId, name: byId.get(f.personId)?.name ?? 'Someone', balanceMinor: byId.get(f.personId)?.balanceMinor ?? 0 }))
    .sort((x, y) => y.balanceMinor - x.balanceMinor);
}

/** The latest month, up to `count`, with whether each has been logged (newest first). */
export function recentMonths(today: IsoDate, count: number): MonthKey[] {
  const months: MonthKey[] = [];
  let day = `${today.slice(0, 7)}-01`;
  for (let i = 0; i < count; i++) {
    months.push(day.slice(0, 7));
    day = addDays(day, -1).slice(0, 7) + '-01';
  }
  return months;
}
