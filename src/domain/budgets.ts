import type { Budget } from './types';

export interface BudgetStatus {
  budget: Budget;
  spentMinor: number;
  /** spent / budget; above 1 means over budget. */
  ratio: number;
}

export function budgetStatuses(
  budgets: readonly Budget[],
  spending: { expenseMinor: number; byCategory: readonly { categoryId: string; totalMinor: number }[] },
): BudgetStatus[] {
  return budgets.map((budget) => {
    const spentMinor =
      budget.categoryId === null
        ? spending.expenseMinor
        : (spending.byCategory.find((c) => c.categoryId === budget.categoryId)?.totalMinor ?? 0);
    return { budget, spentMinor, ratio: spentMinor / budget.amountMinor };
  });
}

/** Alerts fire when spending first reaches 80% and again at 100% of a budget, once each per month. */
export const ALERT_THRESHOLDS = [0.8, 1] as const;

/** Returns the threshold to alert for now, or null if nothing new was crossed since the last alert. */
export function thresholdToAlert(ratio: number, lastAlerted: number): number | null {
  const crossed = ALERT_THRESHOLDS.filter((t) => ratio >= t && t > lastAlerted);
  return crossed.length > 0 ? crossed[crossed.length - 1] : null;
}
