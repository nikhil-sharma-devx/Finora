import { assessAffordability, goalMonthlyNeedMinor, type AffordabilityInput } from '../affordability';
import { bucketFor, bucketSplit, bucketStatus, defaultBucket } from '../buckets';
import {
  buildCashFlowMonth,
  calendarCells,
  cardDueEvents,
  liquidDirection,
  projectRules,
  transactionEvents,
  type CashEvent,
  type ProjectableRule,
} from '../cash-flow';
import { DEFAULT_CATEGORIES } from '../categories';
import { buildInsights } from '../insights';
import { categoryTrends, trendAnomalies } from '../trends';

describe('buckets', () => {
  it('gives every default spending category a bucket, and custom ones "want"', () => {
    for (const c of DEFAULT_CATEGORIES.filter((c) => c.kind === 'expense')) {
      expect(['need', 'want', 'savings']).toContain(defaultBucket(c.id));
    }
    expect(defaultBucket('cat_rent')).toBe('need');
    expect(defaultBucket('cat_investments')).toBe('savings');
    expect(defaultBucket('cat-custom')).toBe('want');
  });

  it('lets the user override a default', () => {
    const overrides = new Map([['cat_food', 'need' as const]]);
    expect(bucketFor('cat_food', overrides)).toBe('need');
    expect(bucketFor('cat_shopping', overrides)).toBe('want');
  });

  it('splits spending into needs, wants and savings against income', () => {
    const split = bucketSplit(
      [
        { categoryId: 'cat_rent', totalMinor: 400000 },
        { categoryId: 'cat_shopping', totalMinor: 200000 },
        { categoryId: 'cat_investments', totalMinor: 100000 },
      ],
      1000000,
      new Map(),
    );
    expect(split).toMatchObject({ needMinor: 400000, wantMinor: 200000, savingsSpendMinor: 100000, leftoverMinor: 300000, savedMinor: 400000 });
    expect(split.shares).toEqual({ need: 0.4, want: 0.2, savings: 0.4 });
    expect(split.savingsRate).toBe(0.4);
  });

  it('has no shares without income, and a negative savings rate when overspending', () => {
    expect(bucketSplit([{ categoryId: 'cat_rent', totalMinor: 100 }], 0, new Map()).shares).toBeNull();
    expect(bucketSplit([{ categoryId: 'cat_rent', totalMinor: 1200 }], 1000, new Map()).savingsRate).toBeCloseTo(-0.2);
  });

  it('judges each bucket against its 50/30/20 target with a small margin', () => {
    expect(bucketStatus('need', 0.51)).toBe('on_track');
    expect(bucketStatus('need', 0.6)).toBe('over');
    expect(bucketStatus('want', 0.35)).toBe('over');
    expect(bucketStatus('savings', 0.1)).toBe('under');
    expect(bucketStatus('savings', 0.19)).toBe('on_track');
  });
});

describe('category trends', () => {
  const history = [
    [{ categoryId: 'shop', totalMinor: 500000 }],
    [{ categoryId: 'shop', totalMinor: 500000 }],
    [{ categoryId: 'shop', totalMinor: 500000 }],
  ];

  it('flags a category well above its 3-month average', () => {
    const trends = categoryTrends({ current: [{ categoryId: 'shop', totalMinor: 800000 }], history });
    expect(trends[0]).toMatchObject({ categoryId: 'shop', averageMinor: 500000, direction: 'up', series: [500000, 500000, 500000, 800000] });
    expect(trends[0].change).toBeCloseTo(0.6);
    expect(trendAnomalies(trends).rises.map((t) => t.categoryId)).toEqual(['shop']);
  });

  it('never flags small amounts, however big the percentage', () => {
    const trends = categoryTrends({
      current: [{ categoryId: 'tea', totalMinor: 12000 }], // ₹120
      history: [[{ categoryId: 'tea', totalMinor: 5000 }]], // ₹50
    });
    expect(trends[0].direction).toBe('flat');
    expect(trends[0].change).toBeCloseTo(1.4);
    expect(trendAnomalies(trends).rises).toEqual([]);
  });

  it('pro-rates the average for a month in progress', () => {
    const [trend] = categoryTrends({ current: [{ categoryId: 'shop', totalMinor: 250000 }], history, progress: 0.5 });
    expect(trend.averageMinor).toBe(250000);
    expect(trend.direction).toBe('flat');
  });

  it('marks falls and categories that are new this month', () => {
    const trends = categoryTrends({
      current: [{ categoryId: 'new', totalMinor: 300000 }],
      history,
    });
    expect(trends.find((t) => t.categoryId === 'shop')?.direction).toBe('down');
    expect(trends.find((t) => t.categoryId === 'new')?.direction).toBe('new');
    expect(trendAnomalies(trends).falls.map((t) => t.categoryId)).toEqual(['shop']);
  });

  it('needs history before saying anything', () => {
    const [trend] = categoryTrends({ current: [{ categoryId: 'shop', totalMinor: 900000 }], history: [[]] });
    expect(trend.change).toBeNull();
    expect(trend.direction).toBe('flat');
  });

  it('feeds Home insights with the average they compare against', () => {
    const insights = buildInsights({
      thisMonth: [{ categoryId: 'shop', totalMinor: 800000 }],
      previousMonths: history,
      spentMinor: 800000,
      previousTotalsMinor: [500000, 500000, 500000],
      dayOfMonth: 30,
      daysInMonth: 30,
      noSpendDays: 0,
    });
    expect(insights.find((i) => i.kind === 'spike')).toMatchObject({ categoryId: 'shop', percent: 60, months: 3 });
  });
});

const rule = (over: Partial<ProjectableRule>): ProjectableRule => ({
  id: 'r',
  name: 'Rule',
  kind: 'expense',
  amountMinor: 1000,
  categoryId: null,
  accountId: null,
  toAccountId: null,
  frequency: 'monthly',
  anchorDate: '2026-01-05',
  endDate: null,
  nextDue: '2026-12-05',
  mode: 'auto',
  ...over,
});

describe('cash flow', () => {
  const liquid = new Set(['bank']);
  const isLiquid = (id: string | null) => id !== null && liquid.has(id);

  it('knows which transactions move spendable money', () => {
    expect(liquidDirection({ kind: 'expense', accountId: 'bank', toAccountId: null }, isLiquid)).toBe('out');
    expect(liquidDirection({ kind: 'expense', accountId: 'card', toAccountId: null }, isLiquid)).toBeNull();
    expect(liquidDirection({ kind: 'income', accountId: 'bank', toAccountId: null }, isLiquid)).toBe('in');
    expect(liquidDirection({ kind: 'transfer', accountId: 'bank', toAccountId: 'card' }, isLiquid)).toBe('out');
    expect(liquidDirection({ kind: 'transfer', accountId: 'bank', toAccountId: 'bank' }, isLiquid)).toBeNull();
  });

  it('projects future occurrences, keeps unpaid reminders on today, and tags EMIs', () => {
    const events = projectRules(
      [
        rule({ id: 'rent', name: 'Rent', nextDue: '2026-12-05' }),
        rule({ id: 'salary', name: 'Salary', kind: 'income', anchorDate: '2026-01-01', nextDue: '2026-12-01' }),
        rule({ id: 'rec-loan-1', name: 'Car EMI', mode: 'remind', anchorDate: '2026-01-25', nextDue: '2026-11-25' }),
        rule({ id: 'card-pay', kind: 'transfer', accountId: 'bank', toAccountId: 'card', nextDue: '2026-12-10' }),
      ],
      { from: '2026-11-01', to: '2026-12-31', today: '2026-11-28' },
      { isLiquid, isEmi: (r) => r.id.startsWith('rec-loan-'), isCard: (id) => id === 'card' },
    );
    expect(events.map((e) => [e.label, e.date, e.direction, e.kind, !!e.overdue])).toEqual([
      ['Rent', '2026-12-05', 'out', 'expense', false],
      ['Salary', '2026-12-01', 'in', 'income', false],
      ['Car EMI', '2026-11-28', 'out', 'emi', true],
      ['Car EMI', '2026-12-25', 'out', 'emi', false],
    ]);
  });

  it('turns unpaid card bills into dues', () => {
    const events = cardDueEvents(
      [
        { cardId: 'c1', label: 'HDFC bill', dueDate: '2026-11-20', remainingMinor: 5000 },
        { cardId: 'c2', label: 'Axis bill', dueDate: '2026-12-15', remainingMinor: 0 },
      ],
      '2026-11-28',
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ date: '2026-11-28', kind: 'card_due', overdue: true, amountMinor: 5000 });
  });

  it('runs a balance through the month and finds the low point', () => {
    const past = transactionEvents(
      [
        { id: 'a', kind: 'expense', amountMinor: 3000, categoryId: 'cat_food', accountId: 'bank', toAccountId: null, note: 'Lunch', occurredOn: '2026-11-02' },
        { id: 'b', kind: 'expense', amountMinor: 9999, categoryId: 'cat_food', accountId: 'card', toAccountId: null, note: '', occurredOn: '2026-11-02' },
      ],
      isLiquid,
      (tx) => tx.note || 'Expense',
    );
    const future: CashEvent[] = [
      { id: 'rent', date: '2026-11-05', direction: 'out', amountMinor: 12000, kind: 'expense', label: 'Rent', categoryId: null, projected: true },
      { id: 'sal', date: '2026-11-07', direction: 'in', amountMinor: 50000, kind: 'income', label: 'Salary', categoryId: null, projected: true },
    ];
    const month = buildCashFlowMonth({ month: '2026-11', today: '2026-11-03', openingBalanceMinor: 10000, events: [...past, ...future] });
    expect(month.days).toHaveLength(30);
    expect(month.days[1]).toMatchObject({ date: '2026-11-02', outflowMinor: 3000, balanceMinor: 7000, isPast: true });
    expect(month.days[4].balanceMinor).toBe(-5000);
    expect(month.firstNegative).toBe('2026-11-05');
    expect(month.lowest).toEqual({ date: '2026-11-05', balanceMinor: -5000 });
    expect(month.closingBalanceMinor).toBe(45000);
    expect(month).toMatchObject({ inflowMinor: 50000, outflowMinor: 15000 });
  });

  it('pads the calendar to whole Monday-first weeks', () => {
    const month = buildCashFlowMonth({ month: '2026-12', today: '2026-11-28', openingBalanceMinor: 0, events: [] });
    const cells = calendarCells(month.days);
    expect(cells.length % 7).toBe(0);
    expect(cells[0]).toBeNull(); // 1 Dec 2026 is a Tuesday
    expect(cells[1]?.date).toBe('2026-12-01');
  });
});

describe('affordability', () => {
  const base: AffordabilityInput = {
    amountMinor: 1000000, // ₹10,000
    date: '2026-11-28',
    today: '2026-11-28',
    categoryId: 'cat_shopping',
    monthSpentMinor: 2000000,
    categorySpentMinor: 200000,
    overallBudgetMinor: 5000000,
    categoryBudgetMinor: 1500000,
    liquidBalanceMinor: 10000000,
    upcoming: [
      { id: 'sal', date: '2026-12-01', direction: 'in', amountMinor: 8000000, kind: 'income', label: 'Salary', categoryId: null, projected: true },
      { id: 'emi', date: '2026-11-30', direction: 'out', amountMinor: 1500000, kind: 'emi', label: 'Car EMI', categoryId: 'cat_emi', projected: true },
      { id: 'rent', date: '2026-12-05', direction: 'out', amountMinor: 2500000, kind: 'expense', label: 'Rent', categoryId: 'cat_rent', projected: true },
    ],
    monthIncomeMinor: 8000000,
    goals: [],
    typicalMonthlySpendMinor: 4000000,
  };

  it('is comfortable when budgets, cash and goals all hold', () => {
    const result = assessAffordability(base);
    expect(result.verdict).toBe('comfortable');
    expect(result.nextIncome?.label).toBe('Salary');
    expect(result.obligations.map((o) => o.label)).toEqual(['Car EMI']);
    expect(result.lowestBalanceMinor).toBe(10000000 - 1000000 - 1500000);
    expect(result.monthEndAfterMinor).toBe(10000000 - 1500000 - 1000000);
    expect(result.overallBudget).toMatchObject({ spentAfterMinor: 2000000 + 1500000 + 1000000 });
    expect(result.reasons.every((r) => r.severity === 'good')).toBe(true);
  });

  it('is not advisable when cash would run out before the next income', () => {
    const result = assessAffordability({ ...base, liquidBalanceMinor: 2000000 });
    expect(result.verdict).toBe('not_advisable');
    expect(result.reasons[0]).toMatchObject({ code: 'cash_short', amountMinor: 500000, date: '2026-11-30' });
  });

  it('is tight when a budget would be exceeded or the cushion gets thin', () => {
    expect(assessAffordability({ ...base, categorySpentMinor: 1000000 }).verdict).toBe('tight');
    const thin = assessAffordability({ ...base, liquidBalanceMinor: 3000000 });
    expect(thin.verdict).toBe('tight');
    expect(thin.reasons[0].code).toBe('cash_low');
  });

  it('ignores small amounts of noise but respects a card limit', () => {
    const result = assessAffordability({ ...base, account: { type: 'credit_card', balanceMinor: -100000, availableCreditMinor: 500000 } });
    expect(result.verdict).toBe('not_advisable');
    expect(result.reasons.some((r) => r.code === 'card_limit')).toBe(true);
  });

  it('warns when the month would no longer fund goals on pace', () => {
    const result = assessAffordability({
      ...base,
      monthSpentMinor: 6000000,
      overallBudgetMinor: null,
      goals: [{ targetMinor: 12000000, savedMinor: 0, targetDate: '2027-11-28' }],
    });
    expect(result.goalsMonthlyMinor).toBe(1000000);
    expect(result.reasons.find((r) => r.code === 'goals_short')).toBeTruthy();
    expect(result.verdict).toBe('tight');
  });

  it('still gives a verdict without accounts, from budgets alone', () => {
    const result = assessAffordability({ ...base, liquidBalanceMinor: null });
    expect(result.lowestBalanceMinor).toBeNull();
    expect(result.verdict).toBe('comfortable');
  });

  it('works out the monthly saving a goal needs', () => {
    expect(goalMonthlyNeedMinor({ targetMinor: 120000, savedMinor: 20000, targetDate: '2027-09-28' }, '2026-11-28')).toBe(10000);
    expect(goalMonthlyNeedMinor({ targetMinor: 1000, savedMinor: 1000, targetDate: '2027-01-01' }, '2026-11-28')).toBe(0);
    expect(goalMonthlyNeedMinor({ targetMinor: 1000, savedMinor: 0, targetDate: null }, '2026-11-28')).toBe(0);
  });
});
