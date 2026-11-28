import {
  billStatus,
  cycleEndingOn,
  daysBetween,
  dueDateFor,
  lastStatementDate,
  nextStatementDate,
} from '../credit-card';

describe('statement dates', () => {
  it.each([
    // [today, statementDay, last, next]
    ['2026-11-27', 15, '2026-11-15', '2026-12-15'],
    ['2026-11-15', 15, '2026-11-15', '2026-12-15'], // statement day itself: bill generated today
    ['2026-11-10', 15, '2026-10-15', '2026-11-15'],
    ['2026-01-05', 15, '2025-12-15', '2026-01-15'], // across the year boundary
    ['2026-03-10', 31, '2026-02-28', '2026-03-31'], // short February
    ['2028-03-10', 31, '2028-02-29', '2028-03-31'], // leap year
    ['2026-02-28', 30, '2026-02-28', '2026-03-30'],
  ])('today %s, statement day %i -> last %s, next %s', (today, day, last, next) => {
    expect(lastStatementDate(today, day)).toBe(last);
    expect(nextStatementDate(today, day)).toBe(next);
  });

  it('builds the cycle a statement closes', () => {
    expect(cycleEndingOn('2026-11-15', 15)).toEqual({ start: '2026-10-16', end: '2026-11-15' });
    expect(cycleEndingOn('2026-03-31', 31)).toEqual({ start: '2026-03-01', end: '2026-03-31' });
    expect(cycleEndingOn('2026-02-28', 31)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
});

describe('dueDateFor', () => {
  it.each([
    ['2026-11-05', 5, 25, '2026-11-25'], // due later in the same month
    ['2026-11-20', 20, 10, '2026-12-10'], // due next month
    ['2026-12-20', 20, 10, '2027-01-10'], // across the year
    ['2026-01-31', 31, 20, '2026-02-20'],
    ['2026-01-15', 15, 31, '2026-01-31'],
    ['2026-01-20', 20, 30, '2026-01-30'],
    ['2026-01-31', 31, 30, '2026-02-28'], // clamped to February's last day
  ])('statement %s (day %i, due day %i) -> %s', (stmt, s, d, expected) => {
    expect(dueDateFor(stmt, s, d)).toBe(expected);
  });
});

describe('billStatus', () => {
  const base = { totalDueMinor: 10000, paidMinor: 0, dueDate: '2026-12-10', today: '2026-12-01' };
  it.each([
    [{}, 'unpaid'],
    [{ paidMinor: 4000 }, 'partially_paid'],
    [{ paidMinor: 10000 }, 'paid'],
    [{ paidMinor: 12000 }, 'paid'],
    [{ today: '2026-12-11' }, 'overdue'],
    [{ today: '2026-12-10' }, 'unpaid'], // due today is not yet overdue
    [{ today: '2026-12-11', paidMinor: 10000 }, 'paid'],
    [{ totalDueMinor: 0 }, 'no_due'],
    [{ totalDueMinor: -500 }, 'no_due'], // card in credit
  ])('%p -> %s', (override, expected) => {
    expect(billStatus({ ...base, ...override })).toBe(expected);
  });
});

it('counts days between dates', () => {
  expect(daysBetween('2026-11-27', '2026-12-10')).toBe(13);
  expect(daysBetween('2026-12-10', '2026-11-27')).toBe(-13);
});
