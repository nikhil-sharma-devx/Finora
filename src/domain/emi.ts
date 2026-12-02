/**
 * Credit card EMIs ("convert to EMI"). A purchase is billed in monthly
 * instalments: the card still owes the whole amount, but each statement asks
 * for only one instalment. An EMI already running when it was added to Finora
 * ("running") is not part of the card balance the user entered: its remaining
 * principal still uses up the card limit, and each instalment is recorded as
 * a card charge on the statement that bills it. Interest, if any, is reducing-balance (as Indian card issuers
 * compute it) and is charged on the statement that bills each instalment; a
 * processing fee is charged with the first one. Amounts are in minor units.
 */
import { amortisation, emiMinor } from './loans';
import { lastStatementDate, nextStatementDate } from './credit-card';
import type { IsoDate } from './dates';
import type { EmiFeeMode } from './pay-options';

export interface CardEmi {
  id: string;
  accountId: string;
  name: string;
  /** Amount billed in instalments: the purchase, or what was still to be billed when it was added. */
  principalMinor: number;
  /** Number of instalments (still to come, for an EMI that was already running). */
  tenureMonths: number;
  /** Yearly interest in basis points; 0 for a no-cost EMI. */
  annualRateBp: number;
  /** One-time fee (0 if none) — billed in full with the first instalment ('first') or split evenly across them ('spread'). */
  processingFeeMinor: number;
  processingFeeMode: EmiFeeMode;
  /** The statement date that bills the first instalment. */
  firstBillDate: IsoDate;
  /** From this date the card's balance includes the principal (purchase date, or the balance date for a running EMI). */
  startDate: IsoDate;
  /** The card purchase that was converted, if it was recorded in Finora. */
  purchaseTxId: string | null;
  /** Set once the "EMI completed" reminder has been shown (on any device). */
  completedNotified: boolean;
}

export interface EmiInstalment {
  /** 1-based instalment number. */
  number: number;
  /** Statement date that bills it. */
  billDate: IsoDate;
  emiMinor: number;
  principalMinor: number;
  interestMinor: number;
  /** Principal still to be billed after this instalment. */
  remainingAfterMinor: number;
}

export const EMI_TENURES = [3, 6, 9, 12, 18, 24] as const;

/** The statement that bills the first instalment of a purchase made on `purchaseDate`. */
export function firstBillDateFor(purchaseDate: IsoDate, statementDay: number): IsoDate {
  const last = lastStatementDate(purchaseDate, statementDay);
  return last === purchaseDate ? last : nextStatementDate(purchaseDate, statementDay);
}

/** The monthly instalment (principal + interest), before the last one absorbs rounding. */
export function monthlyEmiMinor(principalMinor: number, annualRateBp: number, tenureMonths: number): number {
  return emiMinor(principalMinor, annualRateBp, tenureMonths);
}

/** Every instalment with its bill date, on consecutive statements. */
export function emiSchedule(emi: Pick<CardEmi, 'principalMinor' | 'annualRateBp' | 'tenureMonths' | 'firstBillDate'>, statementDay: number): EmiInstalment[] {
  const rows = amortisation({
    principalMinor: emi.principalMinor,
    annualRateBp: emi.annualRateBp,
    tenureMonths: emi.tenureMonths,
    firstEmiDate: emi.firstBillDate,
  });
  let billDate = emi.firstBillDate;
  return rows.map((row, i) => {
    if (i > 0) billDate = nextStatementDate(billDate, statementDay);
    return {
      number: i + 1,
      billDate,
      emiMinor: row.emiMinor,
      principalMinor: row.principalMinor,
      interestMinor: row.interestMinor,
      remainingAfterMinor: row.balanceAfterMinor,
    };
  });
}

/**
 * Principal of this EMI that the card owes but no statement up to `statementDate`
 * has asked for yet. It is left out of that statement's amount due.
 */
export function unbilledPrincipalMinor(emi: CardEmi, statementDay: number, statementDate: IsoDate): number {
  if (statementDate < emi.startDate) return 0; // not part of the card's balance yet
  const billed = emiSchedule(emi, statementDay).filter((row) => row.billDate <= statementDate);
  return billed.length === 0 ? emi.principalMinor : billed[billed.length - 1].remainingAfterMinor;
}

/** An EMI that was already running when added, rather than a purchase recorded in Finora. */
export const isRunningEmi = (emi: Pick<CardEmi, 'purchaseTxId'>) => emi.purchaseTxId === null;

/**
 * Principal of running EMIs not billed by `asOf`: owed to the card (and using up
 * its limit) but not in the balance Finora computes from transactions.
 */
export function runningEmiBalanceMinor(emis: readonly CardEmi[], statementDay: number, asOf: IsoDate): number {
  return emis.filter(isRunningEmi).reduce((sum, emi) => {
    const billed = emiSchedule(emi, statementDay).filter((row) => row.billDate <= asOf);
    return sum + (billed.length === 0 ? emi.principalMinor : billed[billed.length - 1].remainingAfterMinor);
  }, 0);
}

export interface EmiProgress {
  /** The regular instalment (principal + interest), without the processing fee. */
  monthlyMinor: number;
  /** What the next statement really asks for, with its share of the processing fee; null once finished. */
  nextDueMinor: number | null;
  billedCount: number;
  remainingCount: number;
  /** Principal still to come on future statements. */
  remainingPrincipalMinor: number;
  nextBillDate: IsoDate | null;
  lastBillDate: IsoDate;
  totalInterestMinor: number;
  completed: boolean;
}

/** Where an EMI stands on `today`: instalments billed on statements up to today count as done. */
export function emiProgress(emi: CardEmi, statementDay: number, today: IsoDate): EmiProgress {
  const schedule = emiSchedule(emi, statementDay);
  const billed = schedule.filter((row) => row.billDate <= today);
  return {
    monthlyMinor: schedule[0]?.emiMinor ?? 0,
    nextDueMinor: schedule[billed.length] ? schedule[billed.length].emiMinor + feeForInstalment(emi, billed.length + 1) : null,
    billedCount: billed.length,
    remainingCount: schedule.length - billed.length,
    remainingPrincipalMinor: billed.at(-1)?.remainingAfterMinor ?? emi.principalMinor,
    nextBillDate: schedule[billed.length]?.billDate ?? null,
    lastBillDate: schedule.at(-1)?.billDate ?? emi.firstBillDate,
    totalInterestMinor: schedule.reduce((s, row) => s + row.interestMinor, 0),
    completed: billed.length === schedule.length,
  };
}

/** Validates an EMI before saving; returns a message for the user, or null when it is fine. */
export function validateEmi(input: { name: string; principalMinor: number; tenureMonths: number; annualRateBp: number; processingFeeMinor: number }): string | null {
  if (input.name.trim() === '') return 'Give the EMI a name, e.g. "Phone".';
  if (!(input.principalMinor > 0)) return 'Enter the amount converted to EMI.';
  if (!Number.isInteger(input.tenureMonths) || input.tenureMonths < 1 || input.tenureMonths > 60) return 'Choose 1 to 60 monthly instalments.';
  if (!(input.annualRateBp >= 0 && input.annualRateBp <= 10000)) return 'Enter the yearly interest rate, 0 to 100 (0 for a no-cost EMI).';
  if (!(input.processingFeeMinor >= 0)) return 'The processing fee cannot be negative.';
  return null;
}

/** Processing fee that a given instalment carries, following the fee mode. */
export function feeForInstalment(emi: Pick<CardEmi, 'processingFeeMinor' | 'processingFeeMode' | 'tenureMonths'>, instalmentNumber: number): number {
  if (emi.processingFeeMinor <= 0) return 0;
  if (emi.processingFeeMode === 'spread') {
    // Spread evenly; the last instalment absorbs rounding so the total matches exactly.
    const perMonth = Math.floor(emi.processingFeeMinor / emi.tenureMonths);
    if (instalmentNumber < emi.tenureMonths) return perMonth;
    return emi.processingFeeMinor - perMonth * (emi.tenureMonths - 1);
  }
  return instalmentNumber === 1 ? emi.processingFeeMinor : 0;
}
