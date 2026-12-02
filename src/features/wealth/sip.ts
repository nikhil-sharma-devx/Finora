export const TARGET_AGE = 40;
export const DEFAULT_RETURN_PCT = 12;

export interface SipProjection {
  years: number;
  investedMinor: number;
  futureValueMinor: number;
  gainsMinor: number;
  /** Value at the end of each year, for a small chart. */
  byYear: { year: number; valueMinor: number; investedMinor: number }[];
}

/**
 * Future value of a monthly SIP, compounding monthly at annualReturnPct / 12, paying at the start of each month.
 * Purely illustrative: real returns vary and can be negative.
 */
export function sipProjection(monthlyMinor: number, years: number, annualReturnPct: number): SipProjection | null {
  if (!(monthlyMinor > 0) || !Number.isInteger(years) || years < 1 || years > 60 || !(annualReturnPct >= 0 && annualReturnPct <= 50)) return null;
  const r = annualReturnPct / 100 / 12;
  const valueAfter = (months: number) => (r === 0 ? monthlyMinor * months : monthlyMinor * (((Math.pow(1 + r, months) - 1) / r) * (1 + r)));
  const byYear = Array.from({ length: years }, (_, i) => ({
    year: i + 1,
    valueMinor: Math.round(valueAfter((i + 1) * 12)),
    investedMinor: monthlyMinor * (i + 1) * 12,
  }));
  const last = byYear[byYear.length - 1];
  return { years, investedMinor: last.investedMinor, futureValueMinor: last.valueMinor, gainsMinor: last.valueMinor - last.investedMinor, byYear };
}

export function yearsToTarget(age: number, targetAge = TARGET_AGE): number {
  return Number.isInteger(age) ? Math.max(targetAge - age, 0) : 0;
}

export function isValidAge(age: number): boolean {
  return Number.isInteger(age) && age >= 18 && age <= 70;
}
