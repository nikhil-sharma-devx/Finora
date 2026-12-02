import { createTransaction, deleteTransaction, getSetting } from '@/db/repository';
import { OTHER_INCOME_ID } from '@/domain/categories';
import { todayIso } from '@/domain/dates';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { checkFoodCapNudge } from '../cap-alerts';
import {
  capMessage,
  capTone,
  dedupeKeywords,
  DEFAULT_FOOD_KEYWORDS,
  daysLeftInWeek,
  foodCapNudge,
  matchesKeywords,
  parseFoodCap,
  weekRange,
} from '../food-cap';
import { clearFoodCap, foodOrdersBetween, loadFoodCap, saveFoodCap, weekStatus } from '../food-cap-repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn(async () => ({ granted: true })) }));
jest.mock('@/features/notifications/notifications', () => ({ showNotification: jest.fn(async () => {}) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const showNotification = jest.mocked(require('@/features/notifications/notifications').showNotification as (t: string, b: string) => Promise<void>);

const expense = (note: string, amountMinor: number, occurredOn: string) =>
  ({ kind: 'expense' as const, amountMinor, categoryId: 'cat_food', accountId: null, toAccountId: null, note, occurredOn });

describe('pure rules', () => {
  it('finds the Monday-to-Sunday week', () => {
    expect(weekRange('2026-12-02')).toEqual({ start: '2026-11-30', end: '2026-12-06' }); // Wednesday
    expect(weekRange('2026-11-30')).toEqual({ start: '2026-11-30', end: '2026-12-06' }); // Monday
    expect(weekRange('2026-12-06')).toEqual({ start: '2026-11-30', end: '2026-12-06' }); // Sunday
    expect(weekRange('2026-12-07')).toEqual({ start: '2026-12-07', end: '2026-12-13' });
  });

  it('counts the days left in the week including today', () => {
    expect(daysLeftInWeek('2026-11-30')).toBe(7);
    expect(daysLeftInWeek('2026-12-02')).toBe(5);
    expect(daysLeftInWeek('2026-12-06')).toBe(1);
  });

  it('matches notes by keyword, ignoring case', () => {
    expect(matchesKeywords('SWIGGY order #123', DEFAULT_FOOD_KEYWORDS)).toBe(true);
    expect(matchesKeywords('Dinner at Domino’s', DEFAULT_FOOD_KEYWORDS)).toBe(true);
    expect(matchesKeywords('Metro card', DEFAULT_FOOD_KEYWORDS)).toBe(false);
    expect(matchesKeywords('anything', [''])).toBe(false);
  });

  it('parses a saved cap and falls back to the default keywords', () => {
    expect(parseFoodCap(null)).toBeNull();
    expect(parseFoodCap('')).toBeNull();
    expect(parseFoodCap('bad')).toBeNull();
    expect(parseFoodCap(JSON.stringify({ capMinor: 0, keywords: ['x'] }))).toBeNull();
    expect(parseFoodCap(JSON.stringify({ capMinor: 100000 }))).toEqual({ capMinor: 100000, keywords: [...DEFAULT_FOOD_KEYWORDS] });
    expect(parseFoodCap(JSON.stringify({ capMinor: 100000, keywords: [' Chai Point ', 'chai point', '', 5] }))).toEqual({ capMinor: 100000, keywords: ['Chai Point'] });
  });

  it('dedupes keywords ignoring case', () => {
    expect(dedupeKeywords(['Swiggy', 'swiggy ', '  ', 'Zomato'])).toEqual(['Swiggy', 'Zomato']);
  });

  it('nudges once at 70% and once at 100%', () => {
    expect(foodCapNudge(0.5, 0)).toBeNull();
    expect(foodCapNudge(0.7, 0)).toBe(0.7);
    expect(foodCapNudge(0.8, 0.7)).toBeNull();
    expect(foodCapNudge(1, 0.7)).toBe(1);
    expect(foodCapNudge(1.4, 1)).toBeNull();
    expect(foodCapNudge(1.2, 0)).toBe(1);
  });

  it('describes the tone and what is left', () => {
    expect(capTone(0.2)).toBe('ok');
    expect(capTone(0.7)).toBe('warning');
    expect(capTone(1)).toBe('over');
    const fmt = (m: number) => `₹${m / 100}`;
    expect(capMessage(30000, 100000, 1, fmt)).toBe('₹700 left for 1 more day');
    expect(capMessage(30000, 100000, 4, fmt)).toBe('₹700 left for 4 more days');
    expect(capMessage(120000, 100000, 4, fmt)).toBe('Over the cap by ₹200');
  });
});

describe('weekly status from the database', () => {
  it('counts only this week’s expenses that mention a keyword', async () => {
    const db = await makeMigratedDb();
    await createTransaction(db, expense('Swiggy dinner', 30000, '2026-12-02'));
    await createTransaction(db, expense('ZOMATO lunch', 20000, '2026-12-06'));
    await createTransaction(db, expense('Metro card', 4000, '2026-12-02'));
    await createTransaction(db, expense('Swiggy last week', 99900, '2026-11-29'));
    await createTransaction(db, expense('Swiggy next week', 88800, '2026-12-07'));
    await createTransaction(db, { ...expense('Swiggy refund', 15000, '2026-12-03'), kind: 'income', categoryId: OTHER_INCOME_ID });
    const deleted = await createTransaction(db, expense('Blinkit groceries', 50000, '2026-12-04'));
    await deleteTransaction(db, deleted);

    expect(await weekStatus(db, '2026-12-03')).toBeNull();
    await saveFoodCap(db, { capMinor: 100000, keywords: [...DEFAULT_FOOD_KEYWORDS] });
    const status = await weekStatus(db, '2026-12-03');
    expect(status).toMatchObject({ spentMinor: 50000, ratio: 0.5, start: '2026-11-30', end: '2026-12-06' });
    expect(status?.orders.map((o) => o.note)).toEqual(['ZOMATO lunch', 'Swiggy dinner']);
  });

  it('treats % and _ in a keyword literally', async () => {
    const db = await makeMigratedDb();
    await createTransaction(db, expense('50% off pizza', 10000, '2026-12-02'));
    await createTransaction(db, expense('plain pizza', 20000, '2026-12-02'));
    expect((await foodOrdersBetween(db, '2026-12-01', '2026-12-31', ['%'])).map((o) => o.note)).toEqual(['50% off pizza']);
  });

  it('validates, saves and clears the cap', async () => {
    const db = await makeMigratedDb();
    await expect(saveFoodCap(db, { capMinor: 0, keywords: ['Swiggy'] })).rejects.toThrow(/limit/);
    await expect(saveFoodCap(db, { capMinor: 5000, keywords: ['  '] })).rejects.toThrow(/at least one/);
    await saveFoodCap(db, { capMinor: 5000, keywords: ['Swiggy', 'swiggy'] });
    expect(await loadFoodCap(db)).toEqual({ capMinor: 5000, keywords: ['Swiggy'] });
    await clearFoodCap(db);
    expect(await loadFoodCap(db)).toBeNull();
  });
});

describe('checkFoodCapNudge', () => {
  beforeEach(() => showNotification.mockClear());

  it('notifies once at 70% and once at 100% per week, and never without a cap', async () => {
    const db = await makeMigratedDb();
    const today = todayIso();
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).not.toHaveBeenCalled();

    await saveFoodCap(db, { capMinor: 100000, keywords: ['Swiggy'] });
    await createTransaction(db, expense('Swiggy', 50000, today));
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).not.toHaveBeenCalled();

    await createTransaction(db, expense('Swiggy again', 25000, today));
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0][0]).toMatch(/75%/);
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).toHaveBeenCalledTimes(1);

    await createTransaction(db, expense('Swiggy third', 40000, today));
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).toHaveBeenCalledTimes(2);
    expect(showNotification.mock.calls[1][0]).toMatch(/reached/);
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).toHaveBeenCalledTimes(2);
    expect(await getSetting(db, `tool_food_cap_alert:${weekRange(today).start}`)).toBe('1');
  });

  it('hides amounts in the message while privacy mode is on', async () => {
    const db = await makeMigratedDb();
    const today = todayIso();
    await saveFoodCap(db, { capMinor: 100000, keywords: ['Swiggy'] });
    await db.runAsync(`INSERT INTO settings (key, value) VALUES ('privacy_mode', '1') ON CONFLICT (key) DO UPDATE SET value = excluded.value`);
    await createTransaction(db, expense('Swiggy', 80000, today));
    await checkFoodCapNudge(db, 'INR');
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0][1]).not.toMatch(/₹/);
  });
});
