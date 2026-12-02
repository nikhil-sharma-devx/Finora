/**
 * "Minimum due is a trap": what it really costs to pay only the minimum on a card bill. The bank charges
 * interest every month on what is left (APR / 12), and the next minimum is a small share of the new balance,
 * so the debt shrinks very slowly. Assumes no new spending on the card. An illustration, not a bank statement.
 */
export const DEFAULT_APR = 0.42;
/** Typical minimum: 5% of the balance. Banks differ. */
export const DEFAULT_MIN_DUE_RATE = 0.05;
/** Banks usually also have a floor, so the last bit does not take forever. ₹200. */
export const DEFAULT_MIN_FLOOR_MINOR = 200_00;

const MAX_MONTHS = 600;

export interface MinDueInput {
  balanceMinor: number;
  /** Yearly interest as a fraction (0.42 = 42%). */
  apr: number;
  minDueRate?: number;
  minFloorMinor?: number;
  /** The minimum the bill actually asks for this month; later months use the rate. */
  firstMinDueMinor?: number | null;
}

export interface MinDueResult {
  /** Months until the balance reaches zero paying only the minimum. */
  months: number;
  totalInterestMinor: number;
  totalPaidMinor: number;
  /** Interest added at the end of the first month. */
  firstMonthInterestMinor: number;
  /** True when the loop stopped at the safety cap instead of reaching zero. */
  capped: boolean;
}

export function minimumOnlyCost(input: MinDueInput): MinDueResult {
  const monthlyRate = input.apr / 12;
  const rate = input.minDueRate ?? DEFAULT_MIN_DUE_RATE;
  const floor = input.minFloorMinor ?? DEFAULT_MIN_FLOOR_MINOR;
  let balance = Math.max(Math.round(input.balanceMinor), 0);
  let interestTotal = 0;
  let paidTotal = 0;
  let firstInterest = 0;
  let months = 0;
  while (balance > 0 && months < MAX_MONTHS) {
    const minimum = months === 0 && input.firstMinDueMinor ? input.firstMinDueMinor : Math.max(Math.round(balance * rate), floor);
    const payment = Math.min(balance, Math.max(minimum, 1));
    balance -= payment;
    paidTotal += payment;
    const interest = Math.round(balance * monthlyRate);
    if (months === 0) firstInterest = interest;
    balance += interest;
    interestTotal += interest;
    months += 1;
  }
  return { months, totalInterestMinor: interestTotal, totalPaidMinor: paidTotal, firstMonthInterestMinor: firstInterest, capped: balance > 0 };
}

export function describeDuration(months: number): string {
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return `${months} month${months === 1 ? '' : 's'}`;
  if (rest === 0) return `${years} year${years === 1 ? '' : 's'}`;
  return `${years} year${years === 1 ? '' : 's'} ${rest} month${rest === 1 ? '' : 's'}`;
}
