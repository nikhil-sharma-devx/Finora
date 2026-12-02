import { formatTime, isValidTime, nowIstTime, todayIso } from '@/domain/dates';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { createTransaction, getTransaction, listTransactions, updateTransaction } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('../changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const base = { kind: 'expense' as const, amountMinor: 5000, categoryId: 'cat_food', accountId: null, toAccountId: null, note: '' };

describe('IST time helpers', () => {
  afterEach(() => jest.useRealTimers());

  it('reads IST wall-clock time whatever the device zone is', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-01T18:29:00Z')); // 23:59 IST
    expect(nowIstTime()).toBe('23:59');
    expect(todayIso()).toBe('2026-12-01');
    jest.setSystemTime(new Date('2026-12-01T18:30:00Z')); // 00:00 IST next day
    expect(nowIstTime()).toBe('00:00');
    expect(todayIso()).toBe('2026-12-02');
  });

  it('validates and formats times', () => {
    expect(isValidTime('00:00')).toBe(true);
    expect(isValidTime('23:59')).toBe(true);
    expect(isValidTime('24:00')).toBe(false);
    expect(isValidTime('9:05')).toBe(false);
    expect(isValidTime(null)).toBe(false);
    expect(formatTime('00:05')).toBe('12:05 AM');
    expect(formatTime('12:00')).toBe('12:00 PM');
    expect(formatTime('14:35')).toBe('2:35 PM');
  });
});

describe('transaction time', () => {
  afterEach(() => jest.useRealTimers());

  it('stamps a manual entry dated today with the current IST time', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout'] }).setSystemTime(new Date('2026-12-01T09:05:00Z')); // 14:35 IST
    const db = await makeMigratedDb();
    const id = await createTransaction(db, { ...base, occurredOn: todayIso() });
    expect((await getTransaction(db, id))?.occurredTime).toBe('14:35');
  });

  it('leaves backdated entries and imports without a time unless one is given', async () => {
    const db = await makeMigratedDb();
    const old = await createTransaction(db, { ...base, occurredOn: '2020-01-01' });
    const imported = await createTransaction(db, { ...base, occurredOn: todayIso(), source: 'import' });
    const explicit = await createTransaction(db, { ...base, occurredOn: '2020-01-01', occurredTime: '08:15' });
    expect((await getTransaction(db, old))?.occurredTime).toBeNull();
    expect((await getTransaction(db, imported))?.occurredTime).toBeNull();
    expect((await getTransaction(db, explicit))?.occurredTime).toBe('08:15');
  });

  it('ignores an invalid time instead of storing it', async () => {
    const db = await makeMigratedDb();
    const id = await createTransaction(db, { ...base, occurredOn: '2020-01-01', occurredTime: '25:99' });
    expect((await getTransaction(db, id))?.occurredTime).toBeNull();
  });

  it('keeps the stored time on update unless a new one is given', async () => {
    const db = await makeMigratedDb();
    const id = await createTransaction(db, { ...base, occurredOn: '2020-01-01', occurredTime: '08:15' });
    await updateTransaction(db, id, { ...base, amountMinor: 9000, occurredOn: '2020-01-01' });
    expect((await getTransaction(db, id))?.occurredTime).toBe('08:15');
    await updateTransaction(db, id, { ...base, occurredOn: '2020-01-01', occurredTime: '21:40' });
    expect((await getTransaction(db, id))?.occurredTime).toBe('21:40');
    await updateTransaction(db, id, { ...base, occurredOn: '2020-01-01', occurredTime: null });
    expect((await getTransaction(db, id))?.occurredTime).toBeNull();
  });

  it('lists the same day newest time first', async () => {
    const db = await makeMigratedDb();
    const morning = await createTransaction(db, { ...base, occurredOn: '2020-01-01', occurredTime: '08:00' });
    const night = await createTransaction(db, { ...base, occurredOn: '2020-01-01', occurredTime: '22:00' });
    const ids = (await listTransactions(db, { start: '2020-01-01', end: '2020-01-01' })).map((t) => t.id);
    expect(ids).toEqual([night, morning]);
  });
});
