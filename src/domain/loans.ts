import { occurrence } from './recurrence';
import type { IsoDate } from './dates';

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
}

export interface Installment {
  date: IsoDate;
  emiMinor: number;
  interestMinor: number;
  principalMinor: number;
  balanceAfterMinor: number;
}

/** The full amortisation schedule. The last installment clears any rounding remainder. */
export function amortisation(loan: LoanTerms): Installment[] {
  const emi = emiMinor(loan.principalMinor, loan.annualRateBp, loan.tenureMonths);
  const r = loan.annualRateBp / 10000 / 12;
  let balance = loan.principalMinor;
  const rows: Installment[] = [];
  for (let n = 0; n < loan.tenureMonths; n++) {
    const interest = Math.round(balance * r);
    const last = n === loan.tenureMonths - 1;
    const principal = last ? balance : Math.min(Math.max(emi - interest, 0), balance);
    balance -= principal;
    rows.push({
      date: occurrence(loan.firstEmiDate, 'monthly', n),
      emiMinor: last ? principal + interest : emi,
      interestMinor: interest,
      principalMinor: principal,
      balanceAfterMinor: balance,
    });
  }
  return rows;
}

export interface LoanStatus {
  emiMinor: number;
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
    emiMinor: rows[0]?.emiMinor ?? 0,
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
