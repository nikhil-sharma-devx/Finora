import { monthlyReview } from '../monthly-review';

const oct = {
  incomeMinor: 6000000,
  expenseMinor: 4000000,
  byCategory: [
    { categoryId: 'cat_rent', totalMinor: 2000000 },
    { categoryId: 'cat_food', totalMinor: 600000 },
    { categoryId: 'cat_shopping', totalMinor: 1400000 },
  ],
};

describe('monthly review', () => {
  it('finds what changed and suggests trimming the category that grew most', () => {
    const nov = {
      incomeMinor: 6000000,
      expenseMinor: 4600000,
      byCategory: [
        { categoryId: 'cat_rent', totalMinor: 2000000 },
        { categoryId: 'cat_food', totalMinor: 1350000 }, // +₹7,500
        { categoryId: 'cat_shopping', totalMinor: 1250000 },
      ],
    };
    const review = monthlyReview(nov, oct);
    expect(review.expenseChange).toBeCloseTo(0.15);
    expect(review.savedMinor).toBe(1400000);
    expect(review.top.map((c) => c.categoryId)).toEqual(['cat_rent', 'cat_food', 'cat_shopping']);
    expect(review.tip).toEqual({ kind: 'cut_category', categoryId: 'cat_food', increaseMinor: 750000, budgetMinor: 600000 });
  });

  it('flags overspending first, then a low savings rate, else praise', () => {
    expect(monthlyReview({ ...oct, expenseMinor: 6500000 }, null).tip).toEqual({ kind: 'overspent', overMinor: 500000 });
    expect(monthlyReview({ ...oct, expenseMinor: 5400000 }, null).tip).toEqual({ kind: 'save_more', savedPct: 10, suggestMinor: 600000 });
    expect(monthlyReview(oct, oct).tip).toEqual({ kind: 'well_done', savedPct: 33 });
    expect(monthlyReview({ incomeMinor: 0, expenseMinor: 0, byCategory: [] }, null).tip).toEqual({ kind: 'no_data' });
  });
});
