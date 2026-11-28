import { formatPeriod, periodKeySql, periodOf, periodRange, setPeriodStartDay } from '../dates';

describe('money periods (salary-day month)', () => {
  afterEach(() => setPeriodStartDay(1));

  it('uses calendar months by default', () => {
    expect(periodOf('2026-11-29')).toBe('2026-11');
    expect(periodRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(periodKeySql('occurred_on')).toBe('substr(occurred_on, 1, 7)');
  });

  it('runs from payday to the day before the next one', () => {
    setPeriodStartDay(7);
    expect(periodOf('2026-11-07')).toBe('2026-11');
    expect(periodOf('2026-12-06')).toBe('2026-11');
    expect(periodOf('2026-12-07')).toBe('2026-12');
    expect(periodOf('2027-01-03')).toBe('2026-12');
    expect(periodRange('2026-11')).toEqual({ start: '2026-11-07', end: '2026-12-06' });
    expect(periodRange('2027-01')).toEqual({ start: '2027-01-07', end: '2027-02-06' });
    expect(formatPeriod('2026-11')).toBe('7 Nov – 6 Dec');
    expect(periodKeySql('t.occurred_on')).toBe("substr(date(t.occurred_on, '-6 days'), 1, 7)");
  });

  it('handles February and leap years for a late start day', () => {
    setPeriodStartDay(28);
    expect(periodRange('2028-01')).toEqual({ start: '2028-01-28', end: '2028-02-27' });
    expect(periodOf('2028-02-29')).toBe('2028-02');
    expect(periodOf('2027-03-27')).toBe('2027-02');
  });

  it('ignores invalid start days', () => {
    setPeriodStartDay(31);
    expect(periodOf('2026-11-30')).toBe('2026-11');
  });
});
