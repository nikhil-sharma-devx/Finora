import type { CategorySpend } from './insights';

/**
 * The 50/30/20 rule: about half of income on needs, up to 30% on wants and at
 * least 20% saved. Every spending category belongs to one bucket; a category's
 * `bucket` column overrides the default below (NULL = use the default).
 */
export type Bucket = 'need' | 'want' | 'savings';

export const BUCKETS: readonly Bucket[] = ['need', 'want', 'savings'];

export const BUCKET_LABEL: Record<Bucket, string> = { need: 'Needs', want: 'Wants', savings: 'Savings' };

/** Target share of income for each bucket (savings is a minimum, the others are maximums). */
export const BUCKET_TARGET: Record<Bucket, number> = { need: 0.5, want: 0.3, savings: 0.2 };

/** Defaults for the built-in categories (see DEFAULT_CATEGORIES). Custom categories default to "want". */
export const DEFAULT_BUCKETS: Readonly<Record<string, Bucket>> = {
  cat_food: 'want',
  cat_groceries: 'need',
  cat_transport: 'need',
  cat_fuel: 'need',
  cat_shopping: 'want',
  cat_bills: 'need',
  cat_rent: 'need',
  cat_health: 'need',
  cat_entertainment: 'want',
  cat_travel: 'want',
  cat_education: 'need',
  cat_emi: 'need',
  cat_investments: 'savings',
  cat_transfer_out: 'want',
  cat_other_expense: 'want',
};

export function isBucket(value: unknown): value is Bucket {
  return value === 'need' || value === 'want' || value === 'savings';
}

export function defaultBucket(categoryId: string): Bucket {
  return DEFAULT_BUCKETS[categoryId] ?? 'want';
}

/** The bucket a category counts towards: the user's choice, otherwise the default. */
export function bucketFor(categoryId: string, overrides: ReadonlyMap<string, Bucket | null>): Bucket {
  return overrides.get(categoryId) ?? defaultBucket(categoryId);
}

export interface BucketSplit {
  incomeMinor: number;
  /** Spending per bucket. Savings counts money put into savings categories (e.g. investments). */
  needMinor: number;
  wantMinor: number;
  savingsSpendMinor: number;
  /** Income left unspent (never negative). */
  leftoverMinor: number;
  /** Total saved: savings categories plus whatever income was left over. */
  savedMinor: number;
  /**
   * Share of income per bucket. Savings includes the leftover. Null when there
   * is no income to compare against.
   */
  shares: Record<Bucket, number> | null;
  /** Saved / income, can be negative when spending exceeds income. Null without income. */
  savingsRate: number | null;
}

export function bucketSplit(
  byCategory: readonly CategorySpend[],
  incomeMinor: number,
  overrides: ReadonlyMap<string, Bucket | null>,
): BucketSplit {
  const totals: Record<Bucket, number> = { need: 0, want: 0, savings: 0 };
  for (const c of byCategory) totals[bucketFor(c.categoryId, overrides)] += c.totalMinor;
  const spent = totals.need + totals.want + totals.savings;
  const leftover = Math.max(incomeMinor - spent, 0);
  const saved = totals.savings + leftover;
  const shares =
    incomeMinor > 0 ? { need: totals.need / incomeMinor, want: totals.want / incomeMinor, savings: saved / incomeMinor } : null;
  return {
    incomeMinor,
    needMinor: totals.need,
    wantMinor: totals.want,
    savingsSpendMinor: totals.savings,
    leftoverMinor: leftover,
    savedMinor: saved,
    shares,
    savingsRate: incomeMinor > 0 ? (incomeMinor - spent + totals.savings) / incomeMinor : null,
  };
}

export type BucketStatus = 'on_track' | 'over' | 'under';

/** Needs and wants are "over" above their target; savings is "under" below 20%. A 2-point margin avoids nagging. */
export function bucketStatus(bucket: Bucket, share: number): BucketStatus {
  const target = BUCKET_TARGET[bucket];
  if (bucket === 'savings') return share + 0.02 < target ? 'under' : 'on_track';
  return share > target + 0.02 ? 'over' : 'on_track';
}
