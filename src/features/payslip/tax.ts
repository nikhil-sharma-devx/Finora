/**
 * Income-tax estimate under the new tax regime (the default one), for a salaried person, and a running
 * view of the tax deducted at source (TDS) this financial year. This is an ESTIMATE only: Form 16 from the
 * employer is the real figure. Amounts are in minor units (paise).
 */
import { addDays, todayIso, type IsoDate } from '@/domain/dates';

const L = 1_00_00_000; // one lakh rupees, in paise

/** New-regime slabs (Budget 2025): [upper limit of the slab, rate]. */
const SLABS: readonly (readonly [number, number])[] = [
  [4 * L, 0],
  [8 * L, 0.05],
  [12 * L, 0.1],
  [16 * L, 0.15],
  [20 * L, 0.2],
  [24 * L, 0.25],
  [Infinity, 0.3],
];

export const STANDARD_DEDUCTION_MINOR = 75_000_00;
/** Section 87A: no tax up to this taxable income, under the new regime. */
export const REBATE_LIMIT_MINOR = 12 * L;
export const CESS_RATE = 0.04;

export interface TaxEstimate {
  grossAnnualMinor: number;
  taxableMinor: number;
  taxBeforeCessMinor: number;
  cessMinor: number;
  totalTaxMinor: number;
}

/** Tax on a taxable income, with the 87A rebate and marginal relief just above the rebate limit. */
export function newRegimeTax(taxableMinor: number): { taxMinor: number; cessMinor: number; totalMinor: number } {
  const taxable = Math.max(taxableMinor, 0);
  let tax = 0;
  let lower = 0;
  for (const [upper, rate] of SLABS) {
    if (taxable > lower) tax += (Math.min(taxable, upper) - lower) * rate;
    lower = upper;
  }
  if (taxable <= REBATE_LIMIT_MINOR) tax = 0;
  // Marginal relief: just over ₹12 lakh, tax never exceeds the income above ₹12 lakh.
  else tax = Math.min(tax, taxable - REBATE_LIMIT_MINOR);
  const taxMinor = Math.round(tax);
  const cessMinor = Math.round(taxMinor * CESS_RATE);
  return { taxMinor, cessMinor, totalMinor: taxMinor + cessMinor };
}

/** Salary for a year: this month's gross for 12 months, except a one-time bonus, which counts once. */
export function estimateAnnualTax(monthlyGrossMinor: number, oneTimeBonusMinor: number): TaxEstimate {
  const grossAnnualMinor = (monthlyGrossMinor - oneTimeBonusMinor) * 12 + oneTimeBonusMinor;
  const taxableMinor = Math.max(grossAnnualMinor - STANDARD_DEDUCTION_MINOR, 0);
  const { taxMinor, cessMinor, totalMinor } = newRegimeTax(taxableMinor);
  return { grossAnnualMinor, taxableMinor, taxBeforeCessMinor: taxMinor, cessMinor, totalTaxMinor: totalMinor };
}

// ---------------------------------------------------------------- the financial year

/** The financial year (April to March) a date is in: starts on 1 April. */
export function financialYear(date: IsoDate): { start: IsoDate; end: IsoDate; label: string } {
  const year = Number(date.slice(0, 4));
  const startYear = Number(date.slice(5, 7)) >= 4 ? year : year - 1;
  return {
    start: `${startYear}-04-01`,
    end: `${startYear + 1}-03-31`,
    label: `FY ${startYear}-${String(startYear + 1).slice(2)}`,
  };
}

/** Salary months of the FY up to and including the month of `date`: April = 1 ... March = 12. */
export function monthsElapsedInFy(date: IsoDate): number {
  const month = Number(date.slice(5, 7));
  return month >= 4 ? month - 3 : month + 9;
}

export interface TdsPreview {
  fyLabel: string;
  monthsElapsed: number;
  /** TDS deducted so far, assuming the same amount every month including this one. */
  deductedSoFarMinor: number;
  /** TDS for the whole year at the same monthly rate. */
  projectedYearMinor: number;
  estimate: TaxEstimate;
  /** Positive: likely refund. Negative: likely tax still to pay. */
  refundMinor: number;
}

export function tdsPreview(monthlyGrossMinor: number, oneTimeBonusMinor: number, monthlyTdsMinor: number, today: IsoDate = todayIso()): TdsPreview {
  const fy = financialYear(today);
  const monthsElapsed = monthsElapsedInFy(today);
  const estimate = estimateAnnualTax(monthlyGrossMinor, oneTimeBonusMinor);
  const projectedYearMinor = monthlyTdsMinor * 12;
  return {
    fyLabel: fy.label,
    monthsElapsed,
    deductedSoFarMinor: monthlyTdsMinor * monthsElapsed,
    projectedYearMinor,
    estimate,
    refundMinor: projectedYearMinor - estimate.totalTaxMinor,
  };
}

/** The day the next return can be filed from (1 April after the FY ends), for "refund in July" style copy. */
export const fyEndsOn = (today: IsoDate): IsoDate => financialYear(today).end;
export const nextFyStart = (today: IsoDate): IsoDate => addDays(financialYear(today).end, 1);
