import { occurrence } from './recurrence';
import type { IsoDate } from './dates';

/** The part of a loan's one-time processing fee that lands on instalment `number` (1-based). */
export function loanFeeForInstalment(fee: { processingFeeMinor?: number; processingFeeMode?: 'first' | 'spread'; tenureMonths: number }, number: number): number {
  const total = fee.processingFeeMinor ?? 0;
  if (total <= 0) return 0;
  if (fee.processingFeeMode === 'spread') {
    const perMonth = Math.floor(total / fee.tenureMonths);
    // The last instalment absorbs rounding so the fees add up to exactly the fee.
    if (number < fee.tenureMonths) return perMonth;
    return number === fee.tenureMonths ? total - perMonth * (fee.tenureMonths - 1) : 0;
  }
  return number === 1 ? total : 0;
}

/**
 * Reducing-balance loan maths (how Indian banks compute EMIs). Amounts are
 * in minor units; the annual rate is in basis points (10.5% = 1050).
 */
export function emiMinor(principalMinor: number, annualRateBp: number, months: number): number {
  if (months <= 0) return 0;
  const r = annualRateBp / 10000 / 12;
  if (r === 0) return Math.round(principalMinor / months);
  const factor = Math.pow(1 + r, months);
  return Math.round((principalMinor * r * factor) / (factor - 1));
}

export interface LoanTerms {
  principalMinor: number;
  annualRateBp: number;
  tenureMonths: number;
  firstEmiDate: IsoDate;
  /**
   * Amounts the user set for particular instalments (1-based number -> amount),
   * e.g. when a credit line like Slice bills different amounts some months.
   */
  emiOverrides?: Readonly<Record<number, number>>;
  /** One-time processing fee the lender charges (0 or absent: none), paid with the first EMI or spread over the tenure. */
  processingFeeMinor?: number;
  processingFeeMode?: 'first' | 'spread';
}

/** How many extra months a schedule may run past its tenure when changed amounts leave something unpaid. */
const MAX_EXTENSION_MONTHS = 120;

export interface Installment {
  date: IsoDate;
  /** What is due that month: principal + interest + any processing fee on it. */
  emiMinor: number;
  /** The processing fee included in emiMinor. */
  feeMinor: number;
  interestMinor: number;
  principalMinor: number;
  balanceAfterMinor: number;
}

/**
 * The full amortisation schedule. The last scheduled instalment clears any
 * rounding remainder. Instalments the user changed are paid as entered: a
 * larger one pays the loan off sooner; a smaller one leaves more to pay, which
 * the last instalment (or, if that one was changed too, extra months) clears.
 */
export function amortisation(loan: LoanTerms): Installment[] {
  const emi = emiMinor(loan.principalMinor, loan.annualRateBp, loan.tenureMonths);
  const r = loan.annualRateBp / 10000 / 12;
  const overrides = loan.emiOverrides ?? {};
  let balance = loan.principalMinor;
  const rows: Installment[] = [];
  for (let n = 0; balance > 0 && n < loan.tenureMonths + MAX_EXTENSION_MONTHS; n++) {
    const interest = Math.round(balance * r);
    const payoff = balance + interest; // what clears the loan this month
    const fee = loanFeeForInstalment(loan, n + 1);
    // An amount the user set is the whole bill for that month, fee included.
    const custom = overrides[n + 1] !== undefined ? Math.max(overrides[n + 1] - fee, 0) : undefined;
    const payment =
      custom !== undefined ? Math.min(custom, payoff) : n >= loan.tenureMonths - 1 ? payoff : Math.min(emi, payoff);
    // A payment below the month's interest adds the shortfall to the balance.
    const principal = payment - interest;
    balance -= principal;
    rows.push({
      date: occurrence(loan.firstEmiDate, 'monthly', n),
      emiMinor: payment + fee,
      feeMinor: fee,
      interestMinor: interest,
      principalMinor: principal,
      balanceAfterMinor: balance,
    });
  }
  return rows;
}

export interface LoanStatus {
  /** The regular instalment (principal + interest), without any processing fee. */
  emiMinor: number;
  /** What the next instalment really costs, with its processing fee and any amount the user changed; null once paid off. */
  nextDueMinor: number | null;
  /** The processing fee over the whole loan. */
  totalFeeMinor: number;
  paidInstallments: number;
  remainingInstallments: number;
  outstandingPrincipalMinor: number;
  interestPaidMinor: number;
  totalInterestMinor: number;
  nextEmiDate: IsoDate | null;
  endDate: IsoDate;
}

/** Where a loan stands on `today`, assuming every EMI up to today was paid on schedule. */
export function loanStatus(loan: LoanTerms, today: IsoDate): LoanStatus {
  const rows = amortisation(loan);
  const paid = rows.filter((row) => row.date <= today);
  return {
    // The regular instalment (months the user changed do not alter it).
    emiMinor: emiMinor(loan.principalMinor, loan.annualRateBp, loan.tenureMonths),
    nextDueMinor: rows[paid.length]?.emiMinor ?? null,
    totalFeeMinor: rows.reduce((s, row) => s + row.feeMinor, 0),
    paidInstallments: paid.length,
    remainingInstallments: rows.length - paid.length,
    outstandingPrincipalMinor: paid.at(-1)?.balanceAfterMinor ?? loan.principalMinor,
    interestPaidMinor: paid.reduce((s, row) => s + row.interestMinor, 0),
    totalInterestMinor: rows.reduce((s, row) => s + row.interestMinor, 0),
    nextEmiDate: rows[paid.length]?.date ?? null,
    endDate: rows.at(-1)?.date ?? loan.firstEmiDate,
  };
}

/**
 * Rough monthly interest a card charges on an unpaid balance. Indian cards
 * typically charge about 3.5% a month (≈ 42% a year) on the amount carried
 * over; the actual rate is printed on the card's statement.
 */
export const TYPICAL_CARD_MONTHLY_RATE = 0.035;

export function estimateCardInterestMinor(unpaidMinor: number, monthlyRate = TYPICAL_CARD_MONTHLY_RATE): number {
  return Math.round(Math.max(unpaidMinor, 0) * monthlyRate);
}
