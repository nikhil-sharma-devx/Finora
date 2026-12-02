import { addDays, makeIsoDate, type IsoDate } from './dates';

export type Frequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  daily: 'Every day',
  weekly: 'Every week',
  monthly: 'Every month',
  quarterly: 'Every 3 months',
  yearly: 'Every year',
};

const MONTH_STEP: Record<Exclude<Frequency, 'daily' | 'weekly'>, number> = { monthly: 1, quarterly: 3, yearly: 12 };

function parts(iso: IsoDate): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
}

/**
 * The n-th occurrence (n = 0 is the anchor) of a schedule. Monthly schedules
 * keep the anchor's day, moved back to the month's last day when needed (a
 * rule on the 31st falls on 28/29 Feb, then the 31st again in March).
 */
export function occurrence(anchor: IsoDate, frequency: Frequency, n: number): IsoDate {
  if (frequency === 'daily') return addDays(anchor, n);
  if (frequency === 'weekly') return addDays(anchor, 7 * n);
  const [y, m, d] = parts(anchor);
  const total = m - 1 + MONTH_STEP[frequency] * n;
  const year = y + Math.floor(total / 12);
  const month = (((total % 12) + 12) % 12) + 1;
  const last = new Date(year, month, 0).getDate();
  return makeIsoDate(year, month, Math.min(d, last))!;
}

/** All occurrences from `from` up to and including `to`, never before the anchor or after `end`. */
export function occurrencesBetween(
  anchor: IsoDate,
  frequency: Frequency,
  from: IsoDate,
  to: IsoDate,
  end: IsoDate | null = null,
  limit = 400,
): IsoDate[] {
  const result: IsoDate[] = [];
  for (let n = 0; result.length < limit; n++) {
    const date = occurrence(anchor, frequency, n);
    if (date > to || (end && date > end)) break;
    if (date >= from) result.push(date);
  }
  return result;
}

/** The first occurrence on or after `date`, or null if the schedule has ended. */
export function nextOccurrenceOnOrAfter(anchor: IsoDate, frequency: Frequency, date: IsoDate, end: IsoDate | null = null): IsoDate | null {
  for (let n = 0; n < 10000; n++) {
    const d = occurrence(anchor, frequency, n);
    if (end && d > end) return null;
    if (d >= date) return d;
  }
  return null;
}

/** Approximate monthly cost of a schedule, for forecasts and totals. */
export function monthlyEquivalentMinor(amountMinor: number, frequency: Frequency): number {
  return Math.round(
    frequency === 'daily' ? (amountMinor * 365) / 12 : frequency === 'weekly' ? (amountMinor * 52) / 12 : amountMinor / MONTH_STEP[frequency],
  );
}
