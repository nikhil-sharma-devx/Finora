/** Month totals as returned by getAllMonthTotals (month = money month key "YYYY-MM"). */
export interface MonthFigures {
  month: string;
  incomeMinor: number;
  expenseMinor: number;
}

/**
 * Average of `field` over the last `count` COMPLETED months (the current money month is left out, it is still
 * in progress). Months with nothing in that field are skipped, so a gap does not drag the average down.
 * Returns null when there is nothing to average, and how many months it used.
 */
export function averageCompleted(
  totals: readonly MonthFigures[],
  currentMonth: string,
  field: 'incomeMinor' | 'expenseMinor',
  count = 3,
): { averageMinor: number; months: number } | null {
  const completed = totals
    .filter((t) => t.month < currentMonth)
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, count)
    .filter((t) => t[field] > 0);
  if (completed.length === 0) return null;
  const sum = completed.reduce((s, t) => s + t[field], 0);
  return { averageMinor: Math.round(sum / completed.length), months: completed.length };
}
