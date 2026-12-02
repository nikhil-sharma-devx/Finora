import { setPeriodStartDay } from '@/domain/dates';
import { createTransaction } from '@/db/repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { isPaydayToday, loadPaydayProgress, parseLanguage, parseProgress, PAYDAY_STEPS, togglePaydayStep } from '../payday';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));
// The language type comes from the Gemini helper, which pulls in the network client; the tests never call it.
jest.mock('@/features/ai/flavour', () => ({}));

const at = (iso: string) => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'] }).setSystemTime(new Date(`${iso}T06:00:00Z`));

afterEach(() => {
  jest.useRealTimers();
  setPeriodStartDay(1);
});

describe('payday progress', () => {
  it('reads saved progress defensively and keeps the steps in order', () => {
    expect(parseProgress(null)).toEqual([]);
    expect(parseProgress('nope')).toEqual([]);
    expect(parseProgress('{"a":1}')).toEqual([]);
    expect(parseProgress('["budget","bogus","rent","rent"]')).toEqual(['rent', 'budget']);
  });

  it('ticks and unticks steps per period', async () => {
    const db = await makeMigratedDb();
    expect(await togglePaydayStep(db, 'sip', '2026-12')).toEqual(['sip']);
    expect(await togglePaydayStep(db, 'rent', '2026-12')).toEqual(['rent', 'sip']);
    expect(await togglePaydayStep(db, 'sip', '2026-12')).toEqual(['rent']);
    expect(await loadPaydayProgress(db, '2027-01')).toEqual([]);
    await expect(togglePaydayStep(db, 'bogus' as never, '2026-12')).rejects.toThrow();
    expect(PAYDAY_STEPS.map((s) => s.id)).toEqual(['rent', 'sip', 'budget', 'rest']);
  });

  it('falls back to Hinglish for an unknown language', () => {
    expect(parseLanguage('en')).toBe('en');
    expect(parseLanguage('hi')).toBe('hi');
    expect(parseLanguage('xx')).toBe('hinglish');
    expect(parseLanguage(null)).toBe('hinglish');
  });
});

describe('isPaydayToday', () => {
  const salary = { kind: 'income' as const, categoryId: 'cat_salary', accountId: null, toAccountId: null, note: '', occurredTime: null };

  it('is true on the first day of the money period', async () => {
    const db = await makeMigratedDb();
    setPeriodStartDay(7);
    at('2026-12-07');
    expect(await isPaydayToday(db)).toBe(true);
    at('2026-12-08');
    expect(await isPaydayToday(db)).toBe(false);
  });

  it('is true when a salary was logged today, but not for other income or other days', async () => {
    const db = await makeMigratedDb();
    setPeriodStartDay(7);
    at('2026-12-15');
    await createTransaction(db, { ...salary, categoryId: 'cat_other_income', amountMinor: 100000, occurredOn: '2026-12-15' });
    await createTransaction(db, { ...salary, amountMinor: 5000000, occurredOn: '2026-12-14' });
    expect(await isPaydayToday(db)).toBe(false);
    await createTransaction(db, { ...salary, amountMinor: 5000000, occurredOn: '2026-12-15' });
    expect(await isPaydayToday(db)).toBe(true);
  });
});
