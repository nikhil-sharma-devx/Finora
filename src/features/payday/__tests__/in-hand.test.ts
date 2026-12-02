import { inHand, lastDayBeforeSalary, nextSalaryDate } from '../in-hand';

describe('nextSalaryDate', () => {
  it('is the next occurrence of the salary day', () => {
    expect(nextSalaryDate('2026-12-01', 1)).toBe('2027-01-01');
    expect(nextSalaryDate('2026-12-10', 25)).toBe('2026-12-25');
    expect(nextSalaryDate('2026-12-25', 25)).toBe('2027-01-25');
    expect(nextSalaryDate('2026-12-26', 25)).toBe('2027-01-25');
    expect(nextSalaryDate('2026-11-30', 7)).toBe('2026-12-07');
  });

  it('falls back to the 1st for an invalid day', () => {
    expect(nextSalaryDate('2026-12-10', 40)).toBe('2027-01-01');
    expect(nextSalaryDate('2026-12-10', 0)).toBe('2027-01-01');
  });
});

describe('inHand', () => {
  it('works out what is left and the amount per day until payday', () => {
    const r = inHand({ liquidMinor: 4_500_000, upcomingSpendMinor: 1_500_000, cardDuesMinor: 500_000, today: '2026-12-17', startDay: 1 });
    expect(r.salaryDate).toBe('2027-01-01');
    expect(r.daysToSalary).toBe(15);
    expect(r.leftMinor).toBe(2_500_000);
    expect(r.perDayMinor).toBe(166_666);
    expect(r.short).toBe(false);
  });

  it('reports a shortfall instead of a negative daily amount', () => {
    const r = inHand({ liquidMinor: 100_000, upcomingSpendMinor: 300_000, cardDuesMinor: 0, today: '2026-12-17', startDay: 1 });
    expect(r.short).toBe(true);
    expect(r.shortByMinor).toBe(200_000);
    expect(r.perDayMinor).toBe(0);
  });

  it('counts at least one day', () => {
    expect(inHand({ liquidMinor: 100_000, upcomingSpendMinor: 0, cardDuesMinor: 0, today: '2026-12-31', startDay: 1 }).daysToSalary).toBe(1);
  });

  it('bills count up to the day before salary', () => {
    expect(lastDayBeforeSalary('2027-01-01')).toBe('2026-12-31');
  });
});
