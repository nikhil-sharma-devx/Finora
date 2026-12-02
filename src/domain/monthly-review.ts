/**
 * The monthly review, shown on the 1st (or the salary day): where the money went, what changed from the
 * month before, and one concrete tip. Worked out on the phone from the two months' summaries.
 */
export interface MonthFigures {
  incomeMinor: number;
  expenseMinor: number;
  byCategory: readonly { categoryId: string; totalMinor: number }[];
}

export interface CategoryChange {
  categoryId: string;
  totalMinor: number;
  previousMinor: number;
  changeMinor: number;
}

export type Tip =
  | { kind: 'cut_category'; categoryId: string; increaseMinor: number; budgetMinor: number }
  | { kind: 'save_more'; savedPct: number; suggestMinor: number }
  | { kind: 'overspent'; overMinor: number }
  | { kind: 'well_done'; savedPct: number }
  | { kind: 'no_data' };

export interface MonthlyReview {
  incomeMinor: number;
  expenseMinor: number;
  previousExpenseMinor: number;
  /** Spending change against the month before, as a fraction (0.12 = 12% more); null without a previous month. */
  expenseChange: number | null;
  savedMinor: number;
  /** Share of income saved, 0-1; null without income. */
  savedShare: number | null;
  top: CategoryChange[];
  /** The category that grew the most (by amount), if any grew by a meaningful amount. */
  biggestRise: CategoryChange | null;
  tip: Tip;
}

const MEANINGFUL_RISE_MINOR = 100000; // ₹1,000
/** Rounds up to a tidy amount for a suggestion: nearest ₹500. */
const tidy = (minor: number) => Math.ceil(minor / 50000) * 50000;

export function monthlyReview(month: MonthFigures, previous: MonthFigures | null): MonthlyReview {
  const prevBy = new Map((previous?.byCategory ?? []).map((c) => [c.categoryId, c.totalMinor]));
  const changes: CategoryChange[] = month.byCategory.map((c) => {
    const previousMinor = prevBy.get(c.categoryId) ?? 0;
    return { categoryId: c.categoryId, totalMinor: c.totalMinor, previousMinor, changeMinor: c.totalMinor - previousMinor };
  });
  const top = [...changes].sort((a, b) => b.totalMinor - a.totalMinor).slice(0, 3);
  const rising = [...changes].filter((c) => c.previousMinor > 0 && c.changeMinor >= MEANINGFUL_RISE_MINOR).sort((a, b) => b.changeMinor - a.changeMinor);
  const biggestRise = rising[0] ?? null;
  const savedMinor = month.incomeMinor - month.expenseMinor;
  const savedShare = month.incomeMinor > 0 ? savedMinor / month.incomeMinor : null;

  let tip: Tip;
  if (month.expenseMinor === 0 && month.incomeMinor === 0) tip = { kind: 'no_data' };
  else if (savedShare !== null && savedMinor < 0) tip = { kind: 'overspent', overMinor: -savedMinor };
  else if (biggestRise) {
    // Back to last month's level, rounded up.
    tip = { kind: 'cut_category', categoryId: biggestRise.categoryId, increaseMinor: biggestRise.changeMinor, budgetMinor: tidy(biggestRise.previousMinor) };
  } else if (savedShare !== null && savedShare < 0.2) {
    tip = { kind: 'save_more', savedPct: Math.round(savedShare * 100), suggestMinor: tidy(month.incomeMinor * 0.2 - savedMinor) };
  } else tip = { kind: 'well_done', savedPct: Math.round((savedShare ?? 0) * 100) };

  return {
    incomeMinor: month.incomeMinor,
    expenseMinor: month.expenseMinor,
    previousExpenseMinor: previous?.expenseMinor ?? 0,
    expenseChange: previous && previous.expenseMinor > 0 ? month.expenseMinor / previous.expenseMinor - 1 : null,
    savedMinor,
    savedShare,
    top,
    biggestRise,
    tip,
  };
}
