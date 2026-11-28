import { buildYearReview, longestNoSpendStreak, relativeChange, yearReviewText } from '../year-review';

const tx = (id: string, kind: 'income' | 'expense' | 'transfer', amountMinor: number, occurredOn: string, categoryId: string | null, note = '') => ({
  id,
  kind,
  amountMinor,
  occurredOn,
  categoryId,
  note,
});

describe('year in review', () => {
  const transactions = [
    tx('1', 'income', 10000000, '2026-01-01', 'cat_salary', 'Salary'),
    tx('2', 'expense', 50000, '2026-01-02', 'cat_food', 'UPI/DR/1/SWIGGY/YESB/swiggy@ybl/Payment'),
    tx('3', 'expense', 70000, '2026-01-10', 'cat_food', 'Swiggy order'),
    tx('4', 'expense', 3000000, '2026-03-15', 'cat_travel', 'Goa flights'),
    tx('5', 'expense', 200000, '2026-03-20', 'cat_shopping', 'Amazon'),
    tx('6', 'transfer', 999999, '2026-04-01', null, 'To savings'),
  ];
  const review = buildYearReview({
    year: 2026,
    transactions,
    previousYear: [tx('p1', 'income', 8000000, '2025-06-01', 'cat_salary'), tx('p2', 'expense', 2000000, '2025-06-02', 'cat_rent')],
    today: '2026-04-30',
  });

  it('totals the year and its savings rate, ignoring transfers', () => {
    expect(review).toMatchObject({ incomeMinor: 10000000, expenseMinor: 3320000, netMinor: 6680000, transactionCount: 6 });
    expect(review.savingsRate).toBeCloseTo(0.668);
  });

  it('finds top categories, the biggest month and the biggest single expense', () => {
    expect(review.topCategories.map((c) => c.categoryId)).toEqual(['cat_travel', 'cat_shopping', 'cat_food']);
    expect(review.biggestMonth).toEqual({ month: '2026-03', expenseMinor: 3200000 });
    expect(review.biggestExpense?.id).toBe('4');
    expect(review.averageMonthlySpendMinor).toBe(3320000 / 2); // January and March
  });

  it('groups merchants from messy statement text', () => {
    expect(review.topMerchants[1]).toMatchObject({ key: 'amazon', name: 'Amazon', count: 1 });
    expect(review.topMerchants.find((m) => m.key === 'swiggy')).toMatchObject({ totalMinor: 120000, count: 2 });
  });

  it('measures the longest no-spend streak up to today', () => {
    // Spending on 2 Jan, 10 Jan, 15 Mar and 20 Mar; counted from 1 Jan (last year has data) to 30 Apr.
    expect(review.longestNoSpendStreak).toEqual({ days: 63, start: '2026-01-11', end: '2026-03-14' });
    expect(longestNoSpendStreak(['2026-01-02'], '2026-01-01', '2026-01-03')).toEqual({ days: 1, start: '2026-01-01', end: '2026-01-01', total: 2 });
    expect(longestNoSpendStreak([], '2026-01-02', '2026-01-01')).toBeNull();
  });

  it('compares with the previous year and writes a shareable summary', () => {
    expect(review.previous).toMatchObject({ incomeMinor: 8000000, expenseMinor: 2000000, transactionCount: 2 });
    expect(relativeChange(review.expenseMinor, review.previous!.expenseMinor)).toBeCloseTo(0.66);
    expect(relativeChange(5, 0)).toBeNull();
    const text = yearReviewText(review, (m) => `₹${m / 100}`, (id) => id.replace('cat_', ''));
    expect(text).toContain('My 2026 in money');
    expect(text).toContain('1. travel: ₹30000 (90%)');
    expect(text).toContain('Spending up 66%');
    expect(text).toContain('Longest no-spend streak: 63 days');
  });

  it('handles an empty year', () => {
    const empty = buildYearReview({ year: 2024, transactions: [], previousYear: [], today: '2026-04-30' });
    expect(empty).toMatchObject({ incomeMinor: 0, expenseMinor: 0, savingsRate: null, biggestMonth: null, biggestExpense: null, longestNoSpendStreak: null, previous: null });
  });
});
