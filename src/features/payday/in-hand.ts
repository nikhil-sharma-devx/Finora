/**
 * "In-hand countdown": the money that is really yours to spend until the next salary, per day. It starts from
 * what is in bank, cash and wallets and takes off the bills that are still to come before payday.
 */
import { daysBetween } from '@/domain/credit-card';
import { addDays, type IsoDate } from '@/domain/dates';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The next day money months start on (salary day): the first `startDay` after today. On salary day itself the
 * next one is a month away, because that day's salary is already in the balances.
 */
export function nextSalaryDate(today: IsoDate, startDay: number): IsoDate {
  const day = Number.isInteger(startDay) && startDay >= 1 && startDay <= 28 ? startDay : 1;
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const thisMonth = `${year}-${pad(month)}-${pad(day)}`;
  if (thisMonth > today) return thisMonth;
  return month === 12 ? `${year + 1}-01-${pad(day)}` : `${year}-${pad(month + 1)}-${pad(day)}`;
}

export interface InHandInput {
  /** Bank, cash and wallet balances (credit cards are not money you have). */
  liquidMinor: number;
  /** Recurring spending and instalments due before the next salary. */
  upcomingSpendMinor: number;
  /** Credit card bills that fall due before the next salary. */
  cardDuesMinor: number;
  today: IsoDate;
  startDay: number;
}

export interface InHand {
  leftMinor: number;
  daysToSalary: number;
  salaryDate: IsoDate;
  /** What can be spent each day until payday; 0 when nothing is left. */
  perDayMinor: number;
  /** True when the bills still to come are more than the money available. */
  short: boolean;
  shortByMinor: number;
}

export function inHand(input: InHandInput): InHand {
  const salaryDate = nextSalaryDate(input.today, input.startDay);
  const daysToSalary = Math.max(daysBetween(input.today, salaryDate), 1);
  const leftMinor = input.liquidMinor - input.upcomingSpendMinor - input.cardDuesMinor;
  return {
    leftMinor,
    daysToSalary,
    salaryDate,
    perDayMinor: leftMinor > 0 ? Math.floor(leftMinor / daysToSalary) : 0,
    short: leftMinor < 0,
    shortByMinor: leftMinor < 0 ? -leftMinor : 0,
  };
}

/** The last day whose bills count: the day before salary. */
export const lastDayBeforeSalary = (salaryDate: IsoDate): IsoDate => addDays(salaryDate, -1);
