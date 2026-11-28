import { addDays, makeIsoDate, type IsoDate } from './dates';

/**
 * Credit card billing cycles.
 *
 * A card has a statement day S (the day of the month the bill is generated)
 * and a due day D (the day of the month payment is due). When a month is
 * shorter than S, the statement falls on that month's last day. The due date
 * is in the statement's month when D > S, otherwise in the following month.
 */

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** The date for `day` in the given month, moved back to the month's last day if needed. */
export function clampedDate(year: number, month: number, day: number): IsoDate {
  const normalized = new Date(year, month - 1, 1);
  const y = normalized.getFullYear();
  const m = normalized.getMonth() + 1;
  return makeIsoDate(y, m, Math.min(day, daysInMonth(y, m)))!;
}

function parts(iso: IsoDate): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

/** The most recent statement date on or before `date`. */
export function lastStatementDate(date: IsoDate, statementDay: number): IsoDate {
  const [y, m] = parts(date);
  const thisMonth = clampedDate(y, m, statementDay);
  return thisMonth <= date ? thisMonth : clampedDate(y, m - 1, statementDay);
}

/** The first statement date strictly after `date`. */
export function nextStatementDate(date: IsoDate, statementDay: number): IsoDate {
  const [y, m] = parts(date);
  const thisMonth = clampedDate(y, m, statementDay);
  return thisMonth > date ? thisMonth : clampedDate(y, m + 1, statementDay);
}

export function previousStatementDate(statementDate: IsoDate, statementDay: number): IsoDate {
  return lastStatementDate(addDays(statementDate, -1), statementDay);
}

/** The billing cycle that a statement closes: from the day after the previous statement up to and including this one. */
export function cycleEndingOn(statementDate: IsoDate, statementDay: number): { start: IsoDate; end: IsoDate } {
  return { start: addDays(previousStatementDate(statementDate, statementDay), 1), end: statementDate };
}

export function dueDateFor(statementDate: IsoDate, statementDay: number, dueDay: number): IsoDate {
  const [y, m] = parts(statementDate);
  return dueDay > statementDay ? clampedDate(y, m, dueDay) : clampedDate(y, m + 1, dueDay);
}

/** The billing cycle that `date` belongs to (its statement is the first one on or after `date`). */
export function cycleContaining(date: IsoDate, statementDay: number): { start: IsoDate; end: IsoDate } {
  return cycleEndingOn(nextStatementDate(addDays(date, -1), statementDay), statementDay);
}

/** Every statement date from `from` to `to`, inclusive, oldest first. */
export function statementDatesBetween(from: IsoDate, to: IsoDate, statementDay: number): IsoDate[] {
  const dates: IsoDate[] = [];
  for (let d = nextStatementDate(addDays(from, -1), statementDay); d <= to; d = nextStatementDate(d, statementDay)) dates.push(d);
  return dates;
}

export interface BillingCycle {
  start: IsoDate;
  /** The statement date, which closes the cycle. */
  end: IsoDate;
  dueDate: IsoDate;
}

/**
 * Billing cycles whose bill falls due between `from` and `to`, inclusive.
 * A due date is at most about two months after its statement, so statements
 * are searched from well before `from`.
 */
export function cyclesDueBetween(from: IsoDate, to: IsoDate, statementDay: number, dueDay: number): BillingCycle[] {
  return statementDatesBetween(addDays(from, -70), to, statementDay)
    .map((end) => ({ start: cycleEndingOn(end, statementDay).start, end, dueDate: dueDateFor(end, statementDay, dueDay) }))
    .filter((c) => c.dueDate >= from && c.dueDate <= to);
}

export type BillStatus ='no_due' | 'paid' | 'partially_paid' | 'unpaid' | 'overdue';

export function billStatus(input: { totalDueMinor: number; paidMinor: number; dueDate: IsoDate; today: IsoDate }): BillStatus {
  if (input.totalDueMinor <= 0) return 'no_due';
  if (input.paidMinor >= input.totalDueMinor) return 'paid';
  if (input.today > input.dueDate) return 'overdue';
  return input.paidMinor > 0 ? 'partially_paid' : 'unpaid';
}

export const BILL_STATUS_LABEL: Record<BillStatus, string> = {
  no_due: 'Nothing due',
  paid: 'Paid',
  partially_paid: 'Partly paid',
  unpaid: 'Due',
  overdue: 'Overdue',
};

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  const [fy, fm, fd] = parts(from);
  const [ty, tm, td] = parts(to);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}
