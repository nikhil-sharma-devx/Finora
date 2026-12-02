/**
 * Spending patterns: how weekdays compare with weekends, which weekday and time of day your money goes on,
 * and where this month is heading at the current pace. Pure functions over expenses; amounts in minor units.
 */
import { addDays, type IsoDate } from '@/domain/dates';

export interface PatternExpense {
  occurredOn: IsoDate;
  /** "HH:MM" in IST, or null when the entry has no recorded time. */
  occurredTime: string | null;
  amountMinor: number;
}

/** 0 = Sunday ... 6 = Saturday, for a calendar date. */
export function dayOfWeek(iso: IsoDate): number {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const isWeekend = (iso: IsoDate): boolean => {
  const d = dayOfWeek(iso);
  return d === 0 || d === 6;
};

/** The days from `start` to `end`, both included. */
export function daysInRange(start: IsoDate, end: IsoDate): IsoDate[] {
  const days: IsoDate[] = [];
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

// ---------------------------------------------------------------- weekday vs weekend

export interface WeekdayWeekend {
  weekdayAvgMinor: number;
  weekendAvgMinor: number;
  weekdayTotalMinor: number;
  weekendTotalMinor: number;
  weekdayDays: number;
  weekendDays: number;
  /** Share of all spending that happened on weekends, 0-1. */
  weekendShare: number;
  /** Weekend days as a share of the days in the window, 0-1 (about 2/7). */
  weekendDayShare: number;
}

/** Average spending on a weekday and on a weekend day. Days with no spending count as zero. */
export function weekdayWeekend(expenses: readonly PatternExpense[], start: IsoDate, end: IsoDate): WeekdayWeekend {
  const days = daysInRange(start, end);
  const weekendDays = days.filter(isWeekend).length;
  const weekdayDays = days.length - weekendDays;
  let weekdayTotalMinor = 0;
  let weekendTotalMinor = 0;
  for (const e of expenses) {
    if (e.occurredOn < start || e.occurredOn > end) continue;
    if (isWeekend(e.occurredOn)) weekendTotalMinor += e.amountMinor;
    else weekdayTotalMinor += e.amountMinor;
  }
  const total = weekdayTotalMinor + weekendTotalMinor;
  return {
    weekdayAvgMinor: weekdayDays > 0 ? Math.round(weekdayTotalMinor / weekdayDays) : 0,
    weekendAvgMinor: weekendDays > 0 ? Math.round(weekendTotalMinor / weekendDays) : 0,
    weekdayTotalMinor,
    weekendTotalMinor,
    weekdayDays,
    weekendDays,
    weekendShare: total > 0 ? weekendTotalMinor / total : 0,
    weekendDayShare: days.length > 0 ? weekendDays / days.length : 0,
  };
}

// ---------------------------------------------------------------- heatmap: weekday x time of day

export const TIME_BUCKETS = [
  { id: 'morning', label: 'Morning', hours: '5 am - 11 am' },
  { id: 'afternoon', label: 'Afternoon', hours: '11 am - 4 pm' },
  { id: 'evening', label: 'Evening', hours: '4 pm - 9 pm' },
  { id: 'night', label: 'Night', hours: '9 pm - 5 am' },
] as const;

export type TimeBucketId = (typeof TIME_BUCKETS)[number]['id'];

export function bucketOfTime(time: string): TimeBucketId | null {
  const match = /^([01]\d|2[0-3]):[0-5]\d$/.exec(time);
  if (!match) return null;
  const hour = Number(match[1]);
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 16) return 'afternoon';
  if (hour >= 16 && hour < 21) return 'evening';
  return 'night';
}

/** Monday first, as Indian calendars and offices run. */
export const WEEKDAYS_MON_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface Heatmap {
  /** cells[weekday Mon=0..Sun=6][bucket index in TIME_BUCKETS] = total spent. */
  cells: number[][];
  maxMinor: number;
  /** Spending that has a time recorded, and the entries left out because it has none. */
  includedCount: number;
  excludedCount: number;
  /** The single busiest cell, or null when there is nothing to show. */
  busiest: { weekday: number; bucket: TimeBucketId; totalMinor: number } | null;
}

export function buildHeatmap(expenses: readonly PatternExpense[], start: IsoDate, end: IsoDate): Heatmap {
  const cells = WEEKDAYS_MON_FIRST.map(() => TIME_BUCKETS.map(() => 0));
  let includedCount = 0;
  let excludedCount = 0;
  for (const e of expenses) {
    if (e.occurredOn < start || e.occurredOn > end) continue;
    const bucket = e.occurredTime ? bucketOfTime(e.occurredTime) : null;
    if (!bucket) {
      excludedCount += 1;
      continue;
    }
    includedCount += 1;
    cells[(dayOfWeek(e.occurredOn) + 6) % 7][TIME_BUCKETS.findIndex((b) => b.id === bucket)] += e.amountMinor;
  }
  let maxMinor = 0;
  let busiest: Heatmap['busiest'] = null;
  cells.forEach((row, weekday) =>
    row.forEach((total, b) => {
      if (total > maxMinor) {
        maxMinor = total;
        busiest = { weekday, bucket: TIME_BUCKETS[b].id, totalMinor: total };
      }
    }),
  );
  return { cells, maxMinor, includedCount, excludedCount, busiest };
}

// ---------------------------------------------------------------- burn rate

/** Too early in the month to say anything useful before this day. */
export const BURN_RATE_FROM_DAY = 3;

export interface BurnRate {
  projectedMinor: number;
  /** Average of the earlier months that had spending, or null when there are none. */
  usualMinor: number | null;
  /** Projected minus usual; positive = on course to spend more than usual. */
  differenceMinor: number | null;
  dayOfPeriod: number;
  daysInPeriod: number;
}

/**
 * A straight-line projection of the month: spending so far, scaled to the whole month. It cannot know that
 * rent is paid on the 1st, so it is a rough guide, most reliable late in the month.
 */
export function burnRate(input: {
  spentMinor: number;
  dayOfPeriod: number;
  daysInPeriod: number;
  previousTotalsMinor: readonly number[];
}): BurnRate | null {
  if (input.dayOfPeriod < BURN_RATE_FROM_DAY || input.daysInPeriod <= 0) return null;
  const projectedMinor = Math.round((input.spentMinor / input.dayOfPeriod) * input.daysInPeriod);
  const earlier = input.previousTotalsMinor.filter((t) => t > 0);
  const usualMinor = earlier.length > 0 ? Math.round(earlier.reduce((s, t) => s + t, 0) / earlier.length) : null;
  return {
    projectedMinor,
    usualMinor,
    differenceMinor: usualMinor === null ? null : projectedMinor - usualMinor,
    dayOfPeriod: input.dayOfPeriod,
    daysInPeriod: input.daysInPeriod,
  };
}
