/**
 * The salary plan: of a month's income, what fixed costs and goals take, and what's free to spend, then how
 * much of that is left today and per remaining day. Fixed costs already paid this month are part of what
 * was spent, so they are not counted twice. Amounts are in minor units.
 */
export interface SalaryPlanInput {
  incomeMinor: number;
  /** Fixed costs a month (recurring spending, loan and card EMIs). */
  fixedMinor: number;
  /** Fixed costs still due before the month ends. */
  fixedStillDueMinor: number;
  /** What goals need set aside each month. */
  goalsMinor: number;
  /** All spending recorded so far this month. */
  spentMinor: number;
  /** Days left in the month, today included. */
  daysLeft: number;
}

export interface SalaryPlan {
  incomeMinor: number;
  fixedMinor: number;
  goalsMinor: number;
  /** Income minus fixed costs and goals: the month's everyday spending money. */
  freeMinor: number;
  /** Everyday spending so far (spending minus fixed costs already paid). */
  flexibleSpentMinor: number;
  /** Free money still left (negative = overspent). */
  leftMinor: number;
  perDayMinor: number;
  /** Share of income taken by fixed costs. */
  fixedShare: number;
}

export function salaryPlan(input: SalaryPlanInput): SalaryPlan | null {
  if (input.incomeMinor <= 0) return null;
  const freeMinor = input.incomeMinor - input.fixedMinor - input.goalsMinor;
  const fixedPaid = Math.max(input.fixedMinor - input.fixedStillDueMinor, 0);
  const flexibleSpentMinor = Math.max(input.spentMinor - fixedPaid, 0);
  const leftMinor = freeMinor - flexibleSpentMinor;
  return {
    incomeMinor: input.incomeMinor,
    fixedMinor: input.fixedMinor,
    goalsMinor: input.goalsMinor,
    freeMinor,
    flexibleSpentMinor,
    leftMinor,
    perDayMinor: leftMinor > 0 ? Math.floor(leftMinor / Math.max(input.daysLeft, 1)) : 0,
    fixedShare: input.fixedMinor / input.incomeMinor,
  };
}
