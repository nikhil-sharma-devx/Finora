import { budgetStatuses, thresholdToAlert } from '../budgets';

describe('budgetStatuses', () => {
  it('uses total spending for the overall budget and category spending otherwise', () => {
    const statuses = budgetStatuses(
      [
        { id: 'budget-overall', categoryId: null, amountMinor: 100000 },
        { id: 'budget-cat_food', categoryId: 'cat_food', amountMinor: 20000 },
        { id: 'budget-cat_rent', categoryId: 'cat_rent', amountMinor: 50000 },
      ],
      { expenseMinor: 80000, byCategory: [{ categoryId: 'cat_food', totalMinor: 25000 }] },
    );
    expect(statuses.map((s) => [s.spentMinor, s.ratio])).toEqual([
      [80000, 0.8],
      [25000, 1.25],
      [0, 0],
    ]);
  });
});

describe('thresholdToAlert', () => {
  it.each([
    [0.5, 0, null],
    [0.8, 0, 0.8],
    [0.95, 0.8, null],
    [1.0, 0.8, 1],
    [1.4, 0, 1], // jumped straight past both: one alert, for the higher one
    [1.4, 1, null],
  ])('ratio %p after %p -> %p', (ratio, last, expected) => {
    expect(thresholdToAlert(ratio, last)).toBe(expected);
  });
});
