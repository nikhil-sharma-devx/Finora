import { calendarCells, totalsOf, weekStart } from '../calendar-math';

describe('Activity calendar', () => {
  it('lines the first day up under its weekday (Monday first)', () => {
    const cells = calendarCells('2026-11-01', '2026-11-30'); // 1 Nov 2026 is a Sunday
    expect(cells.slice(0, 7)).toEqual([null, null, null, null, null, null, '2026-11-01']);
    expect(cells.filter(Boolean)).toHaveLength(30);
  });

  it('finds the Monday of a week', () => {
    expect(weekStart('2026-11-29')).toBe('2026-11-23'); // Sunday -> Monday before
    expect(weekStart('2026-11-23')).toBe('2026-11-23');
  });

  it('counts income as money in and spending as money out, not transfers', () => {
    expect(
      totalsOf([
        { kind: 'income', amountMinor: 500000 },
        { kind: 'expense', amountMinor: 2000 },
        { kind: 'expense', amountMinor: 3000 },
        { kind: 'transfer', amountMinor: 100000 },
      ]),
    ).toEqual({ inMinor: 500000, outMinor: 5000, count: 4 });
  });
});
