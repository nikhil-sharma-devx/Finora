import type { CategorySpend } from './insights';

/**
 * Category trends: how each category's spending compares with its own recent
 * average, plus guards so small amounts never raise alarms (₹50 → ₹120 is a
 * 140% rise, but nobody needs to hear about it).
 */
export interface CategoryTrend {
  categoryId: string;
  /** Spending in the current period. */
  currentMinor: number;
  /** Average over the history months, pro-rated when the current month is still running. */
  averageMinor: number;
  /** (current - average) / average, or null when there is no average to compare with. */
  change: number | null;
  /** Oldest first, ending with the current period. For sparklines. */
  series: number[];
  direction: 'up' | 'down' | 'flat' | 'new';
}

export interface TrendOptions {
  /** Changes smaller than this fraction count as flat. */
  minChange: number;
  /** The difference must be at least this many minor units. */
  minDiffMinor: number;
  /** The larger of current and average must be at least this much. */
  minBaseMinor: number;
  /** History months that must contain any spending at all before trends mean anything. */
  minHistoryMonths: number;
}

export const DEFAULT_TREND_OPTIONS: TrendOptions = {
  minChange: 0.25,
  minDiffMinor: 50000, // ₹500
  minBaseMinor: 100000, // ₹1,000
  minHistoryMonths: 1,
};

/**
 * Builds a trend for every category seen in the current period or the history.
 *
 * @param history previous periods, most recent first (the same order as the Home insights use).
 * @param progress share of the current period that has passed (1 for a finished month).
 */
export function categoryTrends(input: {
  current: readonly CategorySpend[];
  history: readonly (readonly CategorySpend[])[];
  progress?: number;
  options?: Partial<TrendOptions>;
}): CategoryTrend[] {
  const options = { ...DEFAULT_TREND_OPTIONS, ...input.options };
  const progress = Math.min(Math.max(input.progress ?? 1, 0), 1);
  const activeHistory = input.history.filter((m) => m.some((c) => c.totalMinor > 0));
  const enoughHistory = activeHistory.length >= options.minHistoryMonths;
  const ids = new Set<string>();
  input.current.forEach((c) => ids.add(c.categoryId));
  input.history.forEach((m) => m.forEach((c) => ids.add(c.categoryId)));

  const amount = (list: readonly CategorySpend[], id: string) => list.find((c) => c.categoryId === id)?.totalMinor ?? 0;

  const trends: CategoryTrend[] = [];
  for (const categoryId of ids) {
    const currentMinor = amount(input.current, categoryId);
    const past = activeHistory.map((m) => amount(m, categoryId));
    const fullAverage = past.length > 0 ? past.reduce((s, x) => s + x, 0) / past.length : 0;
    const averageMinor = Math.round(fullAverage * progress);
    const change = enoughHistory && averageMinor > 0 ? (currentMinor - averageMinor) / averageMinor : null;
    const significant =
      Math.abs(currentMinor - averageMinor) >= options.minDiffMinor && Math.max(currentMinor, averageMinor) >= options.minBaseMinor;

    let direction: CategoryTrend['direction'] = 'flat';
    if (enoughHistory && averageMinor === 0 && currentMinor > 0 && significant) direction = 'new';
    else if (change !== null && significant && Math.abs(change) >= options.minChange) direction = change > 0 ? 'up' : 'down';

    trends.push({
      categoryId,
      currentMinor,
      averageMinor,
      change,
      series: [...input.history].reverse().map((m) => amount(m, categoryId)).concat(currentMinor),
      direction,
    });
  }
  return trends.sort((a, b) => b.currentMinor - a.currentMinor || b.averageMinor - a.averageMinor);
}

/** Trends worth telling the user about: biggest rises first, then biggest falls. */
export function trendAnomalies(trends: readonly CategoryTrend[]): { rises: CategoryTrend[]; falls: CategoryTrend[] } {
  const rises = trends
    .filter((t) => t.direction === 'up')
    .sort((a, b) => b.currentMinor - b.averageMinor - (a.currentMinor - a.averageMinor));
  const falls = trends
    .filter((t) => t.direction === 'down')
    .sort((a, b) => a.currentMinor - a.averageMinor - (b.currentMinor - b.averageMinor));
  return { rises, falls };
}
