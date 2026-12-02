import { countFoodOrders, weekStart } from '../maybe-roast';
import { DEFAULT_ROAST_SETTINGS, parseRoastSettings } from '../roast-settings';

jest.mock('@/db/repository', () => ({ getSetting: jest.fn(), setSetting: jest.fn() }));
jest.mock('@/features/ai/flavour', () => ({ getFlavour: jest.fn() }));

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

describe('roast settings', () => {
  it('defaults to off and parses saved values', () => {
    expect(parseRoastSettings({})).toEqual(DEFAULT_ROAST_SETTINGS);
    expect(parseRoastSettings({ roast: '1', memes: '1', language: 'hi', perDay: '2' })).toEqual({ roast: true, memes: true, language: 'hi', memesPerDay: 2 });
    expect(parseRoastSettings({ language: 'klingon' }).language).toBe('hinglish');
    expect(parseRoastSettings({ perDay: '5' }).memesPerDay).toBe(5);
    expect(parseRoastSettings({ perDay: '4' }).memesPerDay).toBe(1);
  });
});
