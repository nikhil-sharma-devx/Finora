/** Six months of expenses is the usual emergency-fund goal, so a job loss or a medical bill does not become a loan. */
export const EMERGENCY_MONTHS = 6;

export interface EmergencyFund {
  /** 6 x average monthly expenses; null when there is no spending history to base it on. */
  targetMinor: number | null;
  currentMinor: number;
  /** How many months of expenses the fund covers; null without a spending history. */
  monthsCovered: number | null;
  /** 0 to 1 (capped), null without a target. */
  progress: number | null;
  shortfallMinor: number | null;
}

export function emergencyFund(avgMonthlyExpenseMinor: number | null, currentMinor: number): EmergencyFund {
  const current = Math.max(currentMinor, 0);
  if (avgMonthlyExpenseMinor === null || avgMonthlyExpenseMinor <= 0) {
    return { targetMinor: null, currentMinor: current, monthsCovered: null, progress: null, shortfallMinor: null };
  }
  const target = avgMonthlyExpenseMinor * EMERGENCY_MONTHS;
  return {
    targetMinor: target,
    currentMinor: current,
    monthsCovered: current / avgMonthlyExpenseMinor,
    progress: Math.min(current / target, 1),
    shortfallMinor: Math.max(target - current, 0),
  };
}

/** Account ids saved in settings; anything that is not a list of strings is ignored. */
export function parseIdList(raw: string | null): string[] {
  try {
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
