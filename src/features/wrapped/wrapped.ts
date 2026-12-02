/**
 * Finora Wrapped: a year of transactions boiled down to a few numbers and fun facts. Pure: it takes the year's
 * transactions and categories, so it can be tested without a database.
 */
import { countNoSpendDays } from '@/domain/insights';
import { MONTH_NAMES, type IsoDate } from '@/domain/dates';
import type { Category, Transaction } from '@/domain/types';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface WrappedSummary {
  year: number;
  transactionCount: number;
  earnedMinor: number;
  spentMinor: number;
  savedMinor: number;
  /** Percent of income not spent, or null when nothing was earned. */
  savingsRatePct: number | null;
  topCategory: { name: string; totalMinor: number } | null;
  /** The shop or app you paid most often. */
  topMerchant: { name: string; count: number; totalMinor: number } | null;
  noSpendDays: number;
  busiestWeekday: string | null;
  biggestSpend: { note: string; amountMinor: number; date: IsoDate } | null;
  priciestMonth: { name: string; totalMinor: number } | null;
}

/** "Swiggy Order #4521" -> "swiggy order": letters only, first two words, so the same shop groups together. */
export function merchantKey(note: string): string {
  return note
    .toLowerCase()
    .replace(/[^a-zऀ-ॿ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
}

const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

export function buildWrapped(year: number, transactions: readonly Transaction[], categories: readonly Category[], today: IsoDate): WrappedSummary {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const inYear = transactions.filter((t) => t.occurredOn >= start && t.occurredOn <= end);
  const expenses = inYear.filter((t) => t.kind === 'expense');
  const earnedMinor = inYear.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amountMinor, 0);
  const spentMinor = expenses.reduce((s, t) => s + t.amountMinor, 0);

  const byCategory = new Map<string, number>();
  const byMerchant = new Map<string, { count: number; totalMinor: number }>();
  const byWeekday = new Array<number>(7).fill(0);
  const byMonth = new Array<number>(12).fill(0);
  for (const t of expenses) {
    if (t.categoryId) byCategory.set(t.categoryId, (byCategory.get(t.categoryId) ?? 0) + t.amountMinor);
    const key = merchantKey(t.note);
    if (key) {
      const m = byMerchant.get(key) ?? { count: 0, totalMinor: 0 };
      byMerchant.set(key, { count: m.count + 1, totalMinor: m.totalMinor + t.amountMinor });
    }
    const [y, mo, d] = t.occurredOn.split('-').map(Number);
    byWeekday[new Date(y, mo - 1, d).getDay()]++;
    byMonth[mo - 1] += t.amountMinor;
  }

  const topCategoryEntry = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0];
  const topMerchantEntry = [...byMerchant.entries()].sort((a, b) => b[1].count - a[1].count || b[1].totalMinor - a[1].totalMinor)[0];
  const biggest = expenses.reduce<Transaction | null>((best, t) => (best === null || t.amountMinor > best.amountMinor ? t : best), null);
  const busiestIndex = byWeekday.indexOf(Math.max(...byWeekday));
  const priciestIndex = byMonth.indexOf(Math.max(...byMonth));
  const lastDay = today < end ? today : end;

  return {
    year,
    transactionCount: inYear.length,
    earnedMinor,
    spentMinor,
    savedMinor: earnedMinor - spentMinor,
    savingsRatePct: earnedMinor > 0 ? Math.round(((earnedMinor - spentMinor) / earnedMinor) * 100) : null,
    topCategory: topCategoryEntry
      ? { name: categories.find((c) => c.id === topCategoryEntry[0])?.name ?? 'Other', totalMinor: topCategoryEntry[1] }
      : null,
    topMerchant: topMerchantEntry ? { name: titleCase(topMerchantEntry[0]), count: topMerchantEntry[1].count, totalMinor: topMerchantEntry[1].totalMinor } : null,
    noSpendDays: start > today ? 0 : countNoSpendDays(expenses.map((t) => t.occurredOn), start, lastDay),
    busiestWeekday: expenses.length > 0 ? WEEKDAYS[busiestIndex] : null,
    biggestSpend: biggest ? { note: biggest.note || 'Unnamed spend', amountMinor: biggest.amountMinor, date: biggest.occurredOn } : null,
    priciestMonth: expenses.length > 0 ? { name: MONTH_NAMES[priciestIndex], totalMinor: byMonth[priciestIndex] } : null,
  };
}
