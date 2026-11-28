import { addDays, formatDay, MONTH_NAMES, type IsoDate, type MonthKey } from '@/domain/dates';
import { merchantKey } from '@/domain/merchant';
import type { Transaction } from '@/domain/types';

/** A year at a glance, computed from that year's (and the previous year's) transactions. Pure. */
export interface YearReview {
  year: number;
  incomeMinor: number;
  expenseMinor: number;
  /** Income minus spending; negative when more went out than came in. */
  netMinor: number;
  savingsRate: number | null;
  transactionCount: number;
  months: { month: MonthKey; incomeMinor: number; expenseMinor: number }[];
  biggestMonth: { month: MonthKey; expenseMinor: number } | null;
  averageMonthlySpendMinor: number;
  topCategories: { categoryId: string; totalMinor: number; count: number; share: number }[];
  biggestExpense: Pick<Transaction, 'id' | 'amountMinor' | 'note' | 'categoryId' | 'occurredOn'> | null;
  topMerchants: { key: string; name: string; totalMinor: number; count: number }[];
  longestNoSpendStreak: { days: number; start: IsoDate; end: IsoDate } | null;
  noSpendDays: number;
  previous: { incomeMinor: number; expenseMinor: number; savingsRate: number | null; transactionCount: number } | null;
}

type Tx = Pick<Transaction, 'id' | 'kind' | 'amountMinor' | 'categoryId' | 'note' | 'occurredOn'>;

const TOP = 5;

function titleCase(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/** Longest run of consecutive days in [start, end] with no spending. */
export function longestNoSpendStreak(spendDates: Iterable<IsoDate>, start: IsoDate, end: IsoDate): { days: number; start: IsoDate; end: IsoDate; total: number } | null {
  if (end < start) return null;
  const spent = new Set(spendDates);
  let best: { days: number; start: IsoDate; end: IsoDate } | null = null;
  let runStart: IsoDate | null = null;
  let runDays = 0;
  let total = 0;
  for (let date = start; date <= end; date = addDays(date, 1)) {
    if (spent.has(date)) {
      runStart = null;
      runDays = 0;
      continue;
    }
    total++;
    runStart ??= date;
    runDays++;
    if (!best || runDays > best.days) best = { days: runDays, start: runStart, end: date };
  }
  return best ? { ...best, total } : null;
}

export function buildYearReview(input: { year: number; transactions: readonly Tx[]; previousYear: readonly Tx[]; today: IsoDate }): YearReview {
  const { year, transactions } = input;
  const expenses = transactions.filter((t) => t.kind === 'expense');
  const incomeMinor = transactions.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amountMinor, 0);
  const expenseMinor = expenses.reduce((s, t) => s + t.amountMinor, 0);

  const months = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, incomeMinor: 0, expenseMinor: 0 }));
  for (const t of transactions) {
    const m = months[Number(t.occurredOn.slice(5, 7)) - 1];
    if (!m) continue;
    if (t.kind === 'income') m.incomeMinor += t.amountMinor;
    else if (t.kind === 'expense') m.expenseMinor += t.amountMinor;
  }
  const biggestMonth = months.reduce<YearReview['biggestMonth']>((best, m) => (m.expenseMinor > (best?.expenseMinor ?? 0) ? { month: m.month, expenseMinor: m.expenseMinor } : best), null);
  const activeMonths = months.filter((m) => m.expenseMinor > 0 || m.incomeMinor > 0).length;

  const byCategory = new Map<string, { totalMinor: number; count: number }>();
  for (const t of expenses) {
    const key = t.categoryId ?? 'uncategorised';
    const entry = byCategory.get(key) ?? { totalMinor: 0, count: 0 };
    entry.totalMinor += t.amountMinor;
    entry.count++;
    byCategory.set(key, entry);
  }
  const topCategories = [...byCategory.entries()]
    .map(([categoryId, v]) => ({ categoryId, ...v, share: expenseMinor > 0 ? v.totalMinor / expenseMinor : 0 }))
    .sort((a, b) => b.totalMinor - a.totalMinor)
    .slice(0, TOP);

  const merchants = new Map<string, { totalMinor: number; count: number }>();
  for (const t of expenses) {
    const key = merchantKey(t.note);
    if (!key) continue;
    const entry = merchants.get(key) ?? { totalMinor: 0, count: 0 };
    entry.totalMinor += t.amountMinor;
    entry.count++;
    merchants.set(key, entry);
  }
  const topMerchants = [...merchants.entries()]
    .map(([key, v]) => ({ key, name: titleCase(key), ...v }))
    .sort((a, b) => b.totalMinor - a.totalMinor)
    .slice(0, TOP);

  const biggest = expenses.reduce<Tx | null>((best, t) => (t.amountMinor > (best?.amountMinor ?? 0) ? t : best), null);

  // Count no-spend days from when tracking started this year (or 1 Jan when last year has data) up to today.
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const firstDate = transactions.reduce<IsoDate | null>((min, t) => (min === null || t.occurredOn < min ? t.occurredOn : min), null);
  const windowStart = input.previousYear.length > 0 ? yearStart : (firstDate ?? yearEnd);
  const windowEnd = input.today < yearEnd ? input.today : yearEnd;
  const streak = transactions.length > 0 ? longestNoSpendStreak(expenses.map((t) => t.occurredOn), windowStart, windowEnd) : null;

  const prevIncome = input.previousYear.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amountMinor, 0);
  const prevExpense = input.previousYear.filter((t) => t.kind === 'expense').reduce((s, t) => s + t.amountMinor, 0);

  return {
    year,
    incomeMinor,
    expenseMinor,
    netMinor: incomeMinor - expenseMinor,
    savingsRate: incomeMinor > 0 ? (incomeMinor - expenseMinor) / incomeMinor : null,
    transactionCount: transactions.length,
    months,
    biggestMonth,
    averageMonthlySpendMinor: activeMonths > 0 ? Math.round(expenseMinor / activeMonths) : 0,
    topCategories,
    biggestExpense: biggest ? { id: biggest.id, amountMinor: biggest.amountMinor, note: biggest.note, categoryId: biggest.categoryId, occurredOn: biggest.occurredOn } : null,
    topMerchants,
    longestNoSpendStreak: streak ? { days: streak.days, start: streak.start, end: streak.end } : null,
    noSpendDays: streak?.total ?? 0,
    previous:
      input.previousYear.length > 0
        ? { incomeMinor: prevIncome, expenseMinor: prevExpense, savingsRate: prevIncome > 0 ? (prevIncome - prevExpense) / prevIncome : null, transactionCount: input.previousYear.length }
        : null,
  };
}

/** Relative change, or null when there is nothing to compare with. */
export function relativeChange(current: number, previous: number): number | null {
  return previous > 0 ? (current - previous) / previous : null;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A plain-text summary for sharing (WhatsApp, notes, email). */
export function yearReviewText(review: YearReview, format: (minor: number) => string, categoryName: (id: string) => string): string {
  const lines: string[] = [`My ${review.year} in money (Finora)`, ''];
  lines.push(`Earned: ${format(review.incomeMinor)}`);
  lines.push(`Spent: ${format(review.expenseMinor)}`);
  lines.push(`${review.netMinor >= 0 ? 'Saved' : 'Overspent'}: ${format(Math.abs(review.netMinor))}${review.savingsRate !== null ? ` (savings rate ${pct(review.savingsRate)})` : ''}`);
  lines.push(`Transactions: ${review.transactionCount.toLocaleString('en-IN')}`);
  if (review.topCategories.length > 0) {
    lines.push('', 'Top categories:');
    review.topCategories.forEach((c, i) => lines.push(`${i + 1}. ${categoryName(c.categoryId)}: ${format(c.totalMinor)} (${pct(c.share)})`));
  }
  if (review.topMerchants.length > 0) {
    lines.push('', 'Top merchants:');
    review.topMerchants.forEach((m, i) => lines.push(`${i + 1}. ${m.name}: ${format(m.totalMinor)} across ${m.count} payment${m.count === 1 ? '' : 's'}`));
  }
  lines.push('');
  if (review.biggestMonth) lines.push(`Biggest month: ${MONTH_NAMES[Number(review.biggestMonth.month.slice(5)) - 1]} (${format(review.biggestMonth.expenseMinor)})`);
  if (review.biggestExpense) {
    const what = review.biggestExpense.note.trim() || (review.biggestExpense.categoryId ? categoryName(review.biggestExpense.categoryId) : 'Expense');
    lines.push(`Biggest expense: ${format(review.biggestExpense.amountMinor)}, ${what} on ${formatDay(review.biggestExpense.occurredOn)}`);
  }
  if (review.longestNoSpendStreak && review.longestNoSpendStreak.days > 1) lines.push(`Longest no-spend streak: ${review.longestNoSpendStreak.days} days`);
  if (review.previous) {
    const spend = relativeChange(review.expenseMinor, review.previous.expenseMinor);
    const earn = relativeChange(review.incomeMinor, review.previous.incomeMinor);
    lines.push('', `Compared with ${review.year - 1}:`);
    if (spend !== null) lines.push(`Spending ${spend >= 0 ? 'up' : 'down'} ${pct(Math.abs(spend))}`);
    if (earn !== null) lines.push(`Income ${earn >= 0 ? 'up' : 'down'} ${pct(Math.abs(earn))}`);
  }
  return lines.join('\n');
}
