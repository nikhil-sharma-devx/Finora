import { DEFAULT_CATEGORIES } from '../categories';
import { describeFilter, formatDateRange, isEmptyFilter, parseLocalQuery, sanitizeFilter, startOfWeek, type QueryContext } from '../nl-query';

// Saturday.
const ctx: QueryContext = {
  today: '2026-11-28',
  categories: DEFAULT_CATEGORIES.map(({ id, name, kind }) => ({ id, name, kind })),
  accounts: [
    { id: 'acc-hdfc', name: 'HDFC' },
    { id: 'acc-cash', name: 'Cash' },
  ],
};

const parse = (q: string) => parseLocalQuery(q, ctx);

describe('parseLocalQuery', () => {
  it('reads a category, a kind and a relative month', () => {
    const { filter, confident } = parse('How much did I spend on food last month?');
    expect(confident).toBe(true);
    expect(filter).toMatchObject({
      kind: 'expense',
      categoryIds: ['cat_food'],
      dateFrom: '2026-10-01',
      dateTo: '2026-10-31',
      aggregate: 'sum',
      groupBy: 'none',
    });
  });

  it('understands today, yesterday, this week and last week (weeks start on Monday)', () => {
    expect(parse('spent today').filter).toMatchObject({ dateFrom: '2026-11-28', dateTo: '2026-11-28' });
    expect(parse('expenses yesterday').filter).toMatchObject({ dateFrom: '2026-11-27', dateTo: '2026-11-27' });
    expect(parse('groceries this week').filter).toMatchObject({ dateFrom: '2026-11-23', dateTo: '2026-11-28', categoryIds: ['cat_groceries'] });
    expect(parse('groceries last week').filter).toMatchObject({ dateFrom: '2026-11-16', dateTo: '2026-11-22' });
  });

  it('understands this month, this year, last year and "last N days"', () => {
    expect(parse('spending this month').filter).toMatchObject({ dateFrom: '2026-11-01', dateTo: '2026-11-28' });
    expect(parse('spending this year').filter).toMatchObject({ dateFrom: '2026-01-01', dateTo: '2026-11-28' });
    expect(parse('spending last year').filter).toMatchObject({ dateFrom: '2025-01-01', dateTo: '2025-12-31' });
    expect(parse('fuel in the last 7 days').filter).toMatchObject({ dateFrom: '2026-11-22', dateTo: '2026-11-28', categoryIds: ['cat_fuel'] });
  });

  it('resolves a month name to its most recent occurrence, or the given year', () => {
    expect(parse('rent in october').filter).toMatchObject({ dateFrom: '2026-10-01', dateTo: '2026-10-31', categoryIds: ['cat_rent'] });
    expect(parse('travel in december').filter).toMatchObject({ dateFrom: '2025-12-01', dateTo: '2025-12-31' });
    expect(parse('shopping feb 2024').filter).toMatchObject({ dateFrom: '2024-02-01', dateTo: '2024-02-29' });
    expect(parse('salary in 2025').filter).toMatchObject({ dateFrom: '2025-01-01', dateTo: '2025-12-31', kind: 'income', categoryIds: ['cat_salary'] });
  });

  it('does not read "may" as a month without a preposition', () => {
    expect(parse('may I see my food spends').filter.dateFrom).toBeNull();
    expect(parse('food in may').filter).toMatchObject({ dateFrom: '2026-05-01', dateTo: '2026-05-31' });
  });

  it('reads amount bounds, including k and lakh', () => {
    expect(parse('expenses more than 500').filter).toMatchObject({ minMinor: 50000, maxMinor: null, kind: 'expense' });
    expect(parse('shopping under ₹2k').filter).toMatchObject({ maxMinor: 200000 });
    expect(parse('transactions between 1,000 and 5,000 rupees').filter).toMatchObject({ minMinor: 100000, maxMinor: 500000 });
    expect(parse('income over 1.5 lakh').filter).toMatchObject({ minMinor: 15000000, kind: 'income' });
  });

  it('does not mistake an amount for a year', () => {
    const { filter } = parse('expenses over 2000 this month');
    expect(filter).toMatchObject({ minMinor: 200000, dateFrom: '2026-11-01' });
  });

  it('picks the aggregate and grouping', () => {
    expect(parse('biggest expenses last month').filter).toMatchObject({ aggregate: 'top', kind: 'expense' });
    expect(parse('how many times did I eat out this month').filter.aggregate).toBe('count');
    expect(parse('average grocery spend this year').filter).toMatchObject({ aggregate: 'avg', categoryIds: ['cat_groceries'] });
    expect(parse('spending by category this year').filter).toMatchObject({ aggregate: 'sum', groupBy: 'category', kind: 'expense' });
    expect(parse('monthly fuel spend').filter).toMatchObject({ groupBy: 'month', categoryIds: ['cat_fuel'] });
  });

  it('matches several categories, synonyms and full names', () => {
    expect(parse('food and groceries this week').filter.categoryIds.sort()).toEqual(['cat_food', 'cat_groceries']);
    expect(parse('petrol last month').filter.categoryIds).toEqual(['cat_fuel']);
    expect(parse('bills & utilities in october').filter.categoryIds).toEqual(['cat_bills']);
  });

  it('matches accounts and merchant text', () => {
    expect(parse('spent from hdfc card last month').filter.accountIds).toEqual(['acc-hdfc']);
    const swiggy = parse('how much at swiggy this month');
    expect(swiggy.filter).toMatchObject({ text: 'swiggy', aggregate: 'sum', kind: 'expense' });
    expect(swiggy.confident).toBe(true);
    expect(parse('"birthday cake"').filter.text).toBe('birthday cake');
  });

  it('treats "transfers" as the transfer kind, not the Transfers category', () => {
    expect(parse('transfers last month').filter).toMatchObject({ kind: 'transfer', categoryIds: [] });
  });

  it('is not confident about words it does not know', () => {
    const pongal = parse('how much did I spend on food in pongal week?');
    expect(pongal.confident).toBe(false);
    expect(pongal.unknownWords).toEqual(expect.arrayContaining(['pongal', 'week']));
    expect(pongal.filter.categoryIds).toEqual(['cat_food']); // still a useful offline answer
    expect(parse('where did my money go').confident).toBe(false);
    expect(parse('').confident).toBe(false);
  });
});

describe('sanitizeFilter', () => {
  it('drops unknown ids, bad dates and bad amounts, and applies defaults', () => {
    const filter = sanitizeFilter(
      {
        kind: 'weird',
        categoryIds: ['cat_food', 'cat_nope', 42],
        accountIds: ['acc-hdfc', 'acc-gone'],
        dateFrom: '2026-10-31',
        dateTo: '2026-10-01',
        text: '  chai  ',
        minMinor: -5,
        maxMinor: 1.5,
        aggregate: 'DROP TABLE',
        groupBy: 'month',
      },
      ctx,
    );
    expect(filter).toEqual({
      kind: 'expense',
      categoryIds: ['cat_food'],
      accountIds: ['acc-hdfc'],
      dateFrom: '2026-10-01',
      dateTo: '2026-10-31',
      text: 'chai',
      minMinor: null,
      maxMinor: null,
      aggregate: 'list',
      groupBy: 'month',
    });
    expect(sanitizeFilter({ dateFrom: '2026-02-30' }, ctx)?.dateFrom).toBeNull();
    expect(sanitizeFilter(null, ctx)).toBeNull();
    expect(sanitizeFilter([], ctx)).toBeNull();
  });

  it('infers income from income-only categories', () => {
    expect(sanitizeFilter({ categoryIds: ['cat_salary'], aggregate: 'sum' }, ctx)?.kind).toBe('income');
  });
});

describe('describing filters', () => {
  it('formats date ranges compactly', () => {
    expect(formatDateRange('2026-11-01', '2026-11-30')).toBe('Nov 2026');
    expect(formatDateRange('2026-01-01', '2026-12-31')).toBe('2026');
    expect(formatDateRange('2026-11-23', '2026-11-28')).toBe('23–28 Nov 2026');
    expect(formatDateRange('2026-10-28', '2026-11-03')).toBe('28 Oct – 3 Nov 2026');
    expect(formatDateRange('2026-11-28', '2026-11-28')).toBe('28 Nov 2026');
    expect(formatDateRange(null, null)).toBeNull();
  });

  it('lists what the filter applies', () => {
    const { filter } = parse('food over 500 last month by category');
    const labels = describeFilter(filter, {
      category: (id) => ctx.categories.find((c) => c.id === id)?.name,
      account: (id) => ctx.accounts.find((a) => a.id === id)?.name,
      money: (minor) => `₹${minor / 100}`,
    });
    expect(labels).toEqual(['Expenses', 'Food & Dining', 'Oct 2026', 'Over ₹500', 'By category']);
  });

  it('knows an empty filter', () => {
    expect(isEmptyFilter(parse('hello').filter)).toBe(true);
    expect(startOfWeek('2026-11-23')).toBe('2026-11-23');
  });
});
