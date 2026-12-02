import { DEFAULT_QUIET_HOURS, type QuietHours } from '@/features/notifications/quiet-hours';

import { countFoodOrders, weekStart } from '../maybe-roast';
import { MEME_WINDOW, planMemeSlots } from '../meme-slots';
import { DEFAULT_ROAST_SETTINGS, parseRoastSettings } from '../roast-settings';

jest.mock('@/db/repository', () => ({ getSetting: jest.fn(), setSetting: jest.fn() }));
jest.mock('@/features/ai/flavour', () => ({ getFlavour: jest.fn() }));

const quiet: QuietHours = { ...DEFAULT_QUIET_HOURS, enabled: true, startMin: 12 * 60, endMin: 15 * 60 };
const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

describe('weekStart', () => {
  it('finds the Monday of the week', () => {
    expect(weekStart('2026-12-01')).toBe('2026-11-30'); // Tuesday
    expect(weekStart('2026-11-30')).toBe('2026-11-30'); // Monday
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // Sunday
  });
});

describe('countFoodOrders', () => {
  it('counts delivery notes only', () => {
    expect(countFoodOrders(['Swiggy order', 'Petrol', 'zomato', 'Blinkit groceries', ''])).toBe(3);
  });
});

describe('planMemeSlots', () => {
  const now = new Date(2026, 11, 1, 9, 0, 0);

  it('plans per-day slots inside the window and outside quiet hours', () => {
    const slots = planMemeSlots(now, quiet, 2, 7, () => 0.5);
    expect(slots.length).toBeGreaterThan(0);
    for (const slot of slots) {
      expect(minutesOf(slot)).toBeGreaterThanOrEqual(MEME_WINDOW.startMin);
      expect(minutesOf(slot)).toBeLessThanOrEqual(MEME_WINDOW.endMin);
      expect(minutesOf(slot) >= 12 * 60 && minutesOf(slot) < 15 * 60).toBe(false);
      expect(slot.getTime()).toBeGreaterThan(now.getTime());
    }
  });

  it('never schedules in the past', () => {
    const late = new Date(2026, 11, 1, 20, 0, 0);
    const slots = planMemeSlots(late, DEFAULT_QUIET_HOURS, 1, 1, () => 0);
    expect(slots).toEqual([]);
  });

  it('plans one slot a day when asked for one', () => {
    expect(planMemeSlots(now, DEFAULT_QUIET_HOURS, 1, 7, () => 0.3)).toHaveLength(7);
  });
});

describe('roast settings', () => {
  it('defaults to off and parses saved values', () => {
    expect(parseRoastSettings({})).toEqual(DEFAULT_ROAST_SETTINGS);
    expect(parseRoastSettings({ roast: '1', memes: '1', language: 'hi', perDay: '2' })).toEqual({ roast: true, memes: true, language: 'hi', memesPerDay: 2 });
    expect(parseRoastSettings({ language: 'klingon' }).language).toBe('hinglish');
  });
});
