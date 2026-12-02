import type { CashEvent } from './cash-flow';
import { daysBetween } from './credit-card';
import { addDays, periodOf, periodRange, type IsoDate } from './dates';

/**
 * "Can I afford it?" Checks a planned purchase against budgets, the cash that
 * is expected to come and go before the next income, goal savings and the
 * month-end balance, then gives a verdict with the reasons behind it.
 */

export type Verdict = 'comfortable' | 'tight' | 'not_advisable';

export type ReasonCode =
  | 'cash_short'
  | 'cash_low'
  | 'cash_ok'
  | 'account_short'
  | 'card_limit'
  | 'overall_budget_over'
  | 'overall_budget_high'
  | 'overall_budget_ok'
  | 'category_budget_over'
  | 'category_budget_ok'
  | 'goals_short'
  | 'goals_ok'
  | 'big_share'
  | 'no_accounts';

export interface Reason {
  code: ReasonCode;
  /** info never changes the verdict. */
  severity: 'good' | 'info' | 'warn' | 'bad';
  /** Numbers for the sentence; the screen formats them. */
  amountMinor?: number;
  percent?: number;
  date?: IsoDate;
}

export interface BudgetImpact {
  budgetMinor: number;
  spentBeforeMinor: number;
  spentAfterMinor: number;
  /** spentAfter / budget. */
  ratioAfter: number;
}

export interface GoalPace {
  targetMinor: number;
  savedMinor: number;
  targetDate: IsoDate | null;
}

/** How much to put aside each month to reach a goal on time (0 without a deadline or once reached). */
export function goalMonthlyNeedMinor(goal: GoalPace, today: IsoDate): number {
  const left = Math.max(goal.targetMinor - goal.savedMinor, 0);
  if (!goal.targetDate || left === 0) return 0;
  const months = Math.max(Math.ceil(daysBetween(today, goal.targetDate) / 30.44), 1);
  return Math.ceil(left / months);
}

export interface AffordabilityInput {
  amountMinor: number;
  /** When the purchase would happen; dates before today count as today. */
  date: IsoDate;
  today: IsoDate;
  categoryId: string | null;
  /** Spending already recorded in the purchase's month: overall and in the chosen category. */
  monthSpentMinor: number;
  categorySpentMinor: number;
  overallBudgetMinor: number | null;
  categoryBudgetMinor: number | null;
  /** Money in bank, cash and wallet accounts now. Null when no such account is set up. */
  liquidBalanceMinor: number | null;
  /** Expected cash events after today (recurring income and bills, EMIs, card dues), any order. */
  upcoming: readonly CashEvent[];
  /** Income and spending recorded so far in the purchase's month, for the month's surplus. */
  monthIncomeMinor: number;
  goals: readonly GoalPace[];
  /** Average monthly spending lately, used to size a safety cushion. */
  typicalMonthlySpendMinor: number;
  /** The account it would be paid from, if chosen. */
  account?: { type: 'liquid' | 'credit_card'; balanceMinor: number; availableCreditMinor: number | null } | null;
}

export interface AffordabilityResult {
  verdict: Verdict;
  reasons: Reason[];
  overallBudget: BudgetImpact | null;
  categoryBudget: BudgetImpact | null;
  /** The next expected income on or after the purchase date. */
  nextIncome: CashEvent | null;
  /** Cash going out between today and the next income (or the horizon), soonest first. */
  obligations: CashEvent[];
  obligationsMinor: number;
  /** Lowest point of the cash balance after the purchase, before the next income lands. */
  lowestBalanceMinor: number | null;
  lowestBalanceDate: IsoDate | null;
  /** Balance at the end of the purchase's month, without and with the purchase. */
  monthEndBeforeMinor: number | null;
  monthEndAfterMinor: number | null;
  /** Income minus spending for the purchase's month, after the purchase. */
  monthSurplusAfterMinor: number;
  goalsMonthlyMinor: number;
  cushionMinor: number;
}

/** When no income is expected, obligations are looked at this far past the purchase. */
const DEFAULT_HORIZON_DAYS = 35;

export function assessAffordability(input: AffordabilityInput): AffordabilityResult {
  const date = input.date < input.today ? input.today : input.date;
  const month = periodOf(date);
  const monthEnd = periodRange(month).end;
  const amount = Math.max(input.amountMinor, 0);
  const reasons: Reason[] = [];

  const upcoming = [...input.upcoming].filter((e) => e.date >= input.today).sort((a, b) => a.date.localeCompare(b.date));

  // ---- budgets (of the purchase's month)
  const impact = (budget: number | null, spent: number): BudgetImpact | null =>
    budget !== null && budget > 0 ? { budgetMinor: budget, spentBeforeMinor: spent, spentAfterMinor: spent + amount, ratioAfter: (spent + amount) / budget } : null;
  // Expected recurring spending still to come this month counts against the budget too.
  const committedThisMonth = upcoming
    .filter((e) => e.direction === 'out' && e.kind !== 'card_due' && periodOf(e.date) === month)
    .reduce((s, e) => s + e.amountMinor, 0);
  const overallBudget = impact(input.overallBudgetMinor, input.monthSpentMinor + committedThisMonth);
  const categoryCommitted = upcoming
    .filter((e) => e.direction === 'out' && e.categoryId !== null && e.categoryId === input.categoryId && periodOf(e.date) === month)
    .reduce((s, e) => s + e.amountMinor, 0);
  const categoryBudget = input.categoryId ? impact(input.categoryBudgetMinor, input.categorySpentMinor + categoryCommitted) : null;

  if (overallBudget) {
    const left = overallBudget.budgetMinor - overallBudget.spentAfterMinor;
    if (overallBudget.ratioAfter > 1) reasons.push({ code: 'overall_budget_over', severity: overallBudget.ratioAfter > 1.25 ? 'bad' : 'warn', amountMinor: -left });
    else if (overallBudget.ratioAfter > 0.9) reasons.push({ code: 'overall_budget_high', severity: 'warn', percent: Math.round(overallBudget.ratioAfter * 100), amountMinor: left });
    else reasons.push({ code: 'overall_budget_ok', severity: 'good', amountMinor: left });
  }
  if (categoryBudget) {
    const left = categoryBudget.budgetMinor - categoryBudget.spentAfterMinor;
    if (categoryBudget.ratioAfter > 1) reasons.push({ code: 'category_budget_over', severity: 'warn', amountMinor: -left });
    else reasons.push({ code: 'category_budget_ok', severity: 'good', amountMinor: left });
  }

  // ---- cash until the next income
  const nextIncome = upcoming.find((e) => e.direction === 'in' && e.kind === 'income' && e.date >= date) ?? null;
  const horizon = nextIncome ? nextIncome.date : addDays(date, DEFAULT_HORIZON_DAYS);
  const obligations = upcoming.filter((e) => e.direction === 'out' && e.date <= horizon);
  const obligationsMinor = obligations.reduce((s, e) => s + e.amountMinor, 0);
  const cushionMinor = Math.round(Math.max(input.typicalMonthlySpendMinor, 0) * 0.15);

  let lowestBalanceMinor: number | null = null;
  let lowestBalanceDate: IsoDate | null = null;
  let monthEndBeforeMinor: number | null = null;
  let monthEndAfterMinor: number | null = null;
  if (input.liquidBalanceMinor !== null) {
    // Walk day by day; on each day money goes out before it comes in, so the low point is honest.
    const purchase: CashEvent = { id: 'purchase', date, direction: 'out', amountMinor: amount, kind: 'expense', label: 'This purchase', categoryId: input.categoryId, projected: true };
    const timeline = [...upcoming, purchase].sort((a, b) => a.date.localeCompare(b.date) || (a.direction === b.direction ? 0 : a.direction === 'out' ? -1 : 1));
    let balance = input.liquidBalanceMinor;
    lowestBalanceMinor = balance;
    lowestBalanceDate = input.today;
    for (const e of timeline) {
      if (e.date > horizon || e === nextIncome) break;
      balance += e.direction === 'in' ? e.amountMinor : -e.amountMinor;
      if (balance < lowestBalanceMinor) {
        lowestBalanceMinor = balance;
        lowestBalanceDate = e.date;
      }
    }
    const untilMonthEnd = upcoming.filter((e) => e.date <= monthEnd).reduce((s, e) => s + (e.direction === 'in' ? e.amountMinor : -e.amountMinor), 0);
    monthEndBeforeMinor = input.liquidBalanceMinor + untilMonthEnd;
    monthEndAfterMinor = monthEndBeforeMinor - amount;

    if (lowestBalanceMinor < 0) reasons.push({ code: 'cash_short', severity: 'bad', amountMinor: -lowestBalanceMinor, date: lowestBalanceDate });
    else if (lowestBalanceMinor < cushionMinor) reasons.push({ code: 'cash_low', severity: 'warn', amountMinor: lowestBalanceMinor, date: lowestBalanceDate });
    else reasons.push({ code: 'cash_ok', severity: 'good', amountMinor: lowestBalanceMinor });

    if (input.liquidBalanceMinor > 0 && amount > input.liquidBalanceMinor * 0.5 && lowestBalanceMinor >= 0) {
      reasons.push({ code: 'big_share', severity: 'warn', percent: Math.round((amount / input.liquidBalanceMinor) * 100) });
    }
  } else {
    reasons.push({ code: 'no_accounts', severity: 'info' });
  }

  // ---- the account it's paid from
  if (input.account) {
    if (input.account.type === 'credit_card') {
      if (input.account.availableCreditMinor !== null && input.account.availableCreditMinor < amount) {
        reasons.push({ code: 'card_limit', severity: 'bad', amountMinor: input.account.availableCreditMinor });
      }
    } else if (input.account.balanceMinor < amount) {
      reasons.push({ code: 'account_short', severity: 'bad', amountMinor: input.account.balanceMinor });
    }
  }

  // ---- goals: does the month still leave enough to keep goals on pace?
  const goalsMonthlyMinor = input.goals.reduce((s, g) => s + goalMonthlyNeedMinor(g, input.today), 0);
  const restOfMonth = upcoming.filter((e) => periodOf(e.date) === month);
  const monthIncome = input.monthIncomeMinor + restOfMonth.filter((e) => e.direction === 'in').reduce((s, e) => s + e.amountMinor, 0);
  const monthSpend =
    input.monthSpentMinor + restOfMonth.filter((e) => e.direction === 'out' && e.kind !== 'card_due').reduce((s, e) => s + e.amountMinor, 0) + amount;
  const monthSurplusAfterMinor = monthIncome - monthSpend;
  // Without any income recorded for the month there is no surplus to judge, so goals are skipped.
  if (goalsMonthlyMinor > 0 && monthIncome > 0) {
    if (monthSurplusAfterMinor < goalsMonthlyMinor) {
      reasons.push({ code: 'goals_short', severity: 'warn', amountMinor: goalsMonthlyMinor - Math.max(monthSurplusAfterMinor, 0) });
    } else {
      reasons.push({ code: 'goals_ok', severity: 'good', amountMinor: goalsMonthlyMinor });
    }
  }

  const verdict: Verdict = reasons.some((r) => r.severity === 'bad')
    ? 'not_advisable'
    : reasons.some((r) => r.severity === 'warn')
      ? 'tight'
      : 'comfortable';

  const order = { bad: 0, warn: 1, info: 2, good: 3 } as const;
  reasons.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    verdict,
    reasons,
    overallBudget,
    categoryBudget,
    nextIncome,
    obligations,
    obligationsMinor,
    lowestBalanceMinor,
    lowestBalanceDate,
    monthEndBeforeMinor,
    monthEndAfterMinor,
    monthSurplusAfterMinor,
    goalsMonthlyMinor,
    cushionMinor,
  };
}
