import type { IsoDate } from './dates';
import { categoryTrends, trendAnomalies } from './trends';

export interface CategorySpend {
  categoryId: string;
  totalMinor: number;
}

export interface Insight {
  id: string;
  kind: 'spike' | 'drop' | 'top_category' | 'pace' | 'no_spend_days';
  tone: 'warning' | 'success' | 'neutral';
  /** Numbers the screen formats into a sentence. */
  categoryId?: string;
  amountMinor?: number;
  percent?: number;
  days?: number;
  /** Months of history an average covers. */
  months?: number;
}

/** At most this many category spikes are shown at once, so Home stays calm. */
const MAX_SPIKES = 2;

/**
 * Plain-language observations about this month, compared with the average of
 * the previous months. Pure function: the screen turns them into sentences.
 */
export function buildInsights(input: {
  thisMonth: readonly CategorySpend[];
  /** Spending by category for each of the previous months (most recent first). */
  previousMonths: readonly (readonly CategorySpend[])[];
  spentMinor: number;
  previousTotalsMinor: readonly number[];
  /** Day of the month today, and days in the month. */
  dayOfMonth: number;
  daysInMonth: number;
  /** Days this month with no spending so far. */
  noSpendDays: number;
}): Insight[] {
  const insights: Insight[] = [];
  const history = input.previousMonths.filter((m) => m.length > 0);

  if (history.length > 0) {
    // Category spikes and drops come from the trend analysis, which pro-rates the
    // average to today's point in the month and ignores small amounts.
    const progress = Math.min(input.dayOfMonth / input.daysInMonth, 1);
    const { rises, falls } = trendAnomalies(categoryTrends({ current: input.thisMonth, history, progress }));
    for (const spike of rises.slice(0, MAX_SPIKES)) {
      insights.push({
        id: `spike-${spike.categoryId}`,
        kind: 'spike',
        tone: 'warning',
        categoryId: spike.categoryId,
        percent: Math.round(spike.change! * 100),
        amountMinor: spike.currentMinor,
        months: history.length,
      });
    }
    const drop = falls[0];
    if (drop) {
      insights.push({
        id: `drop-${drop.categoryId}`,
        kind: 'drop',
        tone: 'success',
        categoryId: drop.categoryId,
        percent: Math.round(-drop.change! * 100),
        amountMinor: drop.currentMinor,
        months: history.length,
      });
    }

    const averageTotal = input.previousTotalsMinor.filter((x) => x > 0);
    if (averageTotal.length > 0 && input.dayOfMonth >= 5) {
      const avg = averageTotal.reduce((s, x) => s + x, 0) / averageTotal.length;
      const projected = (input.spentMinor / input.dayOfMonth) * input.daysInMonth;
      const change = (projected - avg) / avg;
      if (Math.abs(change) >= 0.15) {
        insights.push({ id: 'pace', kind: 'pace', tone: change > 0 ? 'warning' : 'success', amountMinor: Math.round(projected), percent: Math.round(change * 100) });
      }
    }
  }

  const top = [...input.thisMonth].sort((a, b) => b.totalMinor - a.totalMinor)[0];
  if (top && input.spentMinor > 0 && !insights.some((i) => i.categoryId === top.categoryId)) {
    insights.push({ id: `top-${top.categoryId}`, kind: 'top_category', tone: 'neutral', categoryId: top.categoryId, amountMinor: top.totalMinor, percent: Math.round((top.totalMinor / input.spentMinor) * 100) });
  }
  if (input.noSpendDays >= 3) {
    insights.push({ id: 'no-spend', kind: 'no_spend_days', tone: 'success', days: input.noSpendDays });
  }
  return insights;
}

/** Days in [start, today] on which nothing was spent. */
export function countNoSpendDays(spendDates: readonly IsoDate[], start: IsoDate, today: IsoDate): number {
  const spent = new Set(spendDates);
  let count = 0;
  const [y, m, d] = start.split('-').map(Number);
  for (let date = new Date(y, m - 1, d); ; date.setDate(date.getDate() + 1)) {
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    if (iso > today) break;
    if (!spent.has(iso)) count++;
  }
  return count;
}

/**
 * Expected change in cash by the end of the month from upcoming known items:
 * recurring income and spending still due, and card bills due before then.
 */
export function monthEndForecast(input: { liquidMinor: number; upcomingIncomeMinor: number; upcomingSpendMinor: number; cardDuesMinor: number }): number {
  return input.liquidMinor + input.upcomingIncomeMinor - input.upcomingSpendMinor - input.cardDuesMinor;
}
