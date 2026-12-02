import { bucketOfTime, buildHeatmap, burnRate, dayOfWeek, daysInRange, isWeekend, weekdayWeekend, type PatternExpense } from '../patterns';

const e = (occurredOn: string, amountMinor: number, occurredTime: string | null = null): PatternExpense => ({ occurredOn, amountMinor, occurredTime });

describe('calendar helpers', () => {
  it('knows the day of the week', () => {
    expect(dayOfWeek('2026-12-01')).toBe(2); // Tuesday
    expect(dayOfWeek('2026-12-05')).toBe(6); // Saturday
    expect(isWeekend('2026-12-05')).toBe(true);
    expect(isWeekend('2026-12-06')).toBe(true);
    expect(isWeekend('2026-12-07')).toBe(false);
  });

  it('lists days inclusive', () => {
    expect(daysInRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('weekdayWeekend', () => {
  it('averages per day, counting days with no spending', () => {
    // 1 Dec (Tue) to 7 Dec (Mon): 5 weekdays, 2 weekend days.
    const r = weekdayWeekend([e('2026-12-01', 50000), e('2026-12-02', 50000), e('2026-12-05', 200000), e('2026-12-06', 100000)], '2026-12-01', '2026-12-07');
    expect(r.weekdayDays).toBe(5);
    expect(r.weekendDays).toBe(2);
    expect(r.weekdayAvgMinor).toBe(20000);
    expect(r.weekendAvgMinor).toBe(150000);
    expect(r.weekendShare).toBeCloseTo(300000 / 400000);
    expect(r.weekendDayShare).toBeCloseTo(2 / 7);
  });

  it('ignores spending outside the window and handles no spending', () => {
    const r = weekdayWeekend([e('2026-11-01', 999)], '2026-12-01', '2026-12-07');
    expect(r.weekdayTotalMinor + r.weekendTotalMinor).toBe(0);
    expect(r.weekendShare).toBe(0);
  });
});

describe('bucketOfTime', () => {
  it('splits the day into four parts', () => {
    expect(bucketOfTime('05:00')).toBe('morning');
    expect(bucketOfTime('10:59')).toBe('morning');
    expect(bucketOfTime('11:00')).toBe('afternoon');
    expect(bucketOfTime('15:59')).toBe('afternoon');
    expect(bucketOfTime('16:00')).toBe('evening');
    expect(bucketOfTime('20:59')).toBe('evening');
    expect(bucketOfTime('21:00')).toBe('night');
    expect(bucketOfTime('00:30')).toBe('night');
    expect(bucketOfTime('04:59')).toBe('night');
  });

  it('rejects bad times', () => {
    expect(bucketOfTime('25:00')).toBeNull();
    expect(bucketOfTime('')).toBeNull();
  });
});

describe('buildHeatmap', () => {
  it('adds spending to weekday x time cells, Monday first, and counts entries with no time', () => {
    const h = buildHeatmap(
      [
        e('2026-12-02', 30000, '22:15'), // Wednesday night
        e('2026-12-09', 50000, '23:00'), // Wednesday night
        e('2026-12-05', 10000, '09:00'), // Saturday morning
        e('2026-12-03', 99999, null), // no time
      ],
      '2026-12-01',
      '2026-12-14',
    );
    expect(h.cells[2][3]).toBe(80000); // Wed (Mon=0), night
    expect(h.cells[5][0]).toBe(10000); // Sat, morning
    expect(h.includedCount).toBe(3);
    expect(h.excludedCount).toBe(1);
    expect(h.busiest).toEqual({ weekday: 2, bucket: 'night', totalMinor: 80000 });
    expect(h.maxMinor).toBe(80000);
  });

  it('has no busiest cell when nothing has a time', () => {
    const h = buildHeatmap([e('2026-12-02', 100)], '2026-12-01', '2026-12-14');
    expect(h.busiest).toBeNull();
    expect(h.excludedCount).toBe(1);
  });
});

describe('burnRate', () => {
  it('is not shown before day 3', () => {
    expect(burnRate({ spentMinor: 100, dayOfPeriod: 2, daysInPeriod: 30, previousTotalsMinor: [] })).toBeNull();
  });

  it('projects the month and compares it with earlier months that had spending', () => {
    const r = burnRate({ spentMinor: 1_000_000, dayOfPeriod: 10, daysInPeriod: 30, previousTotalsMinor: [2_000_000, 4_000_000, 0] });
    expect(r).toMatchObject({ projectedMinor: 3_000_000, usualMinor: 3_000_000, differenceMinor: 0 });
    expect(burnRate({ spentMinor: 1_500_000, dayOfPeriod: 10, daysInPeriod: 30, previousTotalsMinor: [3_000_000] })?.differenceMinor).toBe(1_500_000);
  });

  it('has nothing to compare against with no earlier months', () => {
    const r = burnRate({ spentMinor: 500_000, dayOfPeriod: 5, daysInPeriod: 30, previousTotalsMinor: [0, 0] });
    expect(r?.projectedMinor).toBe(3_000_000);
    expect(r?.usualMinor).toBeNull();
    expect(r?.differenceMinor).toBeNull();
  });
});
