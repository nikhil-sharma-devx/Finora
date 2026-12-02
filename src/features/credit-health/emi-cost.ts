import { emiMinor } from '@/domain/loans';

/** GST on card EMI interest and on the processing fee is 18%. */
export const EMI_GST_RATE = 0.18;

export interface EmiCostInput {
  priceMinor: number;
  tenureMonths: number;
  /** Yearly interest in percent (0 for a "no-cost" EMI). */
  annualRatePct: number;
  processingFeeMinor: number;
  /** Average monthly income, to show how much of it the EMI uses. Null when unknown. */
  monthlyIncomeMinor: number | null;
}

export interface EmiCostResult {
  /** The instalment the bank states (principal + interest). */
  emiMinor: number;
  totalInterestMinor: number;
  gstOnInterestMinor: number;
  gstOnFeeMinor: number;
  /** Everything paid over the tenure, including fee and GST. */
  totalPayableMinor: number;
  /** What the EMI cost above the sticker price. */
  extraPaidMinor: number;
  /** Average monthly outflow: instalment plus GST on interest, with the first month carrying the fee. */
  averageMonthlyMinor: number;
  /** Average monthly outflow as a share of income; null without income. */
  incomeShare: number | null;
}

export function emiRealCost(input: EmiCostInput): EmiCostResult | null {
  if (!(input.priceMinor > 0) || !Number.isInteger(input.tenureMonths) || input.tenureMonths < 1) return null;
  const rateBp = Math.round(Math.max(input.annualRatePct, 0) * 100);
  const emi = emiMinor(input.priceMinor, rateBp, input.tenureMonths);
  const totalInterest = Math.max(emi * input.tenureMonths - input.priceMinor, 0);
  const gstOnInterest = Math.round(totalInterest * EMI_GST_RATE);
  const fee = Math.max(input.processingFeeMinor, 0);
  const gstOnFee = Math.round(fee * EMI_GST_RATE);
  const totalPayable = input.priceMinor + totalInterest + gstOnInterest + fee + gstOnFee;
  const averageMonthly = Math.round(totalPayable / input.tenureMonths);
  return {
    emiMinor: emi,
    totalInterestMinor: totalInterest,
    gstOnInterestMinor: gstOnInterest,
    gstOnFeeMinor: gstOnFee,
    totalPayableMinor: totalPayable,
    extraPaidMinor: totalPayable - input.priceMinor,
    averageMonthlyMinor: averageMonthly,
    incomeShare: input.monthlyIncomeMinor && input.monthlyIncomeMinor > 0 ? averageMonthly / input.monthlyIncomeMinor : null,
  };
}
