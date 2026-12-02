import { addDays, type IsoDate } from '@/domain/dates';
import type { Transaction } from '@/domain/types';

export interface Totals {
  inMinor: number;
  outMinor: number;
  count: number;
}

/** Money in (income) and out (spending); transfers between your own accounts are neither. */
export function totalsOf(transactions: readonly Pick<Transaction, 'kind' | 'amountMinor'>[]): Totals {
  let inMinor = 0;
  let outMinor = 0;
  for (const tx of transactions) {
    if (tx.kind === 'income') inMinor += tx.amountMinor;
    else if (tx.kind === 'expense') outMinor += tx.amountMinor;
  }
  return { inMinor, outMinor, count: transactions.length };
}

/** Monday of the week containing `date`. */
export function weekStart(date: IsoDate): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const weekday = (new Date(y, m - 1, d).getDay() + 6) % 7; // Mon = 0
  return addDays(date, -weekday);
}

/** Days of the grid: blanks before the first day so it lines up under its weekday, then every day of the range. */
export function calendarCells(start: IsoDate, end: IsoDate): (IsoDate | null)[] {
  const cells: (IsoDate | null)[] = [];
  const lead = (() => {
    const [y, m, d] = start.split('-').map(Number);
    return (new Date(y, m - 1, d).getDay() + 6) % 7;
  })();
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = start; d <= end; d = addDays(d, 1)) cells.push(d);
  return cells;
}
