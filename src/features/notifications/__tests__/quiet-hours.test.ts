import { formatClock, isQuiet, outOfQuietHours, parseQuietHours, type QuietHours } from '../quiet-hours';

const night: QuietHours = { enabled: true, startMin: 22 * 60, endMin: 8 * 60 };
const at = (h: number, m = 0, day = 28) => new Date(2026, 10, day, h, m);

describe('quiet hours', () => {
  it('covers a window that crosses midnight', () => {
    expect(isQuiet(at(23), night)).toBe(true);
    expect(isQuiet(at(2), night)).toBe(true);
    expect(isQuiet(at(8), night)).toBe(false);
    expect(isQuiet(at(21, 59), night)).toBe(false);
  });

  it('moves a reminder to the end of the window', () => {
    expect(outOfQuietHours(at(23, 30), night)).toEqual(at(8, 0, 29)); // next morning
    expect(outOfQuietHours(at(6), night)).toEqual(at(8)); // same morning
    expect(outOfQuietHours(at(9), night)).toEqual(at(9)); // untouched
  });

  it('does nothing when off, and handles a daytime window', () => {
    expect(outOfQuietHours(at(23), { ...night, enabled: false })).toEqual(at(23));
    const lunch = { enabled: true, startMin: 13 * 60, endMin: 14 * 60 };
    expect(outOfQuietHours(at(13, 30), lunch)).toEqual(at(14));
  });

  it('reads saved values safely and formats times', () => {
    expect(parseQuietHours('{"enabled":true,"startMin":1380,"endMin":420}')).toEqual({ enabled: true, startMin: 1380, endMin: 420 });
    expect(parseQuietHours('garbage').enabled).toBe(false);
    expect(formatClock(22 * 60)).toBe('10:00 pm');
    expect(formatClock(0)).toBe('12:00 am');
    expect(formatClock(8 * 60 + 30)).toBe('8:30 am');
  });
});
