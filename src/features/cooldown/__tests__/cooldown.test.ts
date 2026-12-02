import { makeMigratedDb } from '@/test-utils/sqlite';

import { canDecide, COOLDOWN_MS, decideLabel, remainingMs } from '../cooldown';
import { addCooldownItem, deleteCooldownItem, listCooldownItems, resolveCooldownItem, savedByWaiting } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));
const mockScheduleOnce = jest.fn(async (..._args: unknown[]) => 'n-1');
const mockCancel = jest.fn(async (..._args: unknown[]) => {});
jest.mock('../notify', () => ({
  scheduleOnce: (...args: unknown[]) => mockScheduleOnce(...args),
  cancelScheduled: (...args: unknown[]) => mockCancel(...args),
}));

const T0 = new Date('2026-12-01T10:00:00Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('cooldown timing', () => {
  it('locks for 24 hours and says how long is left', () => {
    const wantedAt = T0.toISOString();
    expect(canDecide(at(0), wantedAt)).toBe(false);
    expect(decideLabel(at(6 * 3_600_000), wantedAt)).toBe('Decide in 18h');
    expect(decideLabel(at(COOLDOWN_MS - 45 * 60_000), wantedAt)).toBe('Decide in 45m');
    expect(decideLabel(at(COOLDOWN_MS), wantedAt)).toBe('Ready to decide');
    expect(canDecide(at(COOLDOWN_MS + 1), wantedAt)).toBe(true);
    expect(remainingMs(at(COOLDOWN_MS * 2), wantedAt)).toBe(0);
  });

  it('never reads more than 24h, even when the screen clock is a moment behind', () => {
    const wantedAt = T0.toISOString();
    expect(decideLabel(at(-90_000), wantedAt)).toBe('Decide in 24h');
    expect(remainingMs(at(-90_000), wantedAt)).toBe(COOLDOWN_MS);
  });
});

describe('cooldown items', () => {
  beforeEach(() => {
    mockScheduleOnce.mockClear();
    mockCancel.mockClear();
  });

  it('adds an item, schedules the reminder for 24 hours later and lists it', async () => {
    const db = await makeMigratedDb();
    const id = await addCooldownItem(db, { name: ' Headphones ', amountMinor: 450000, note: 'sale' }, T0);
    expect(mockScheduleOnce.mock.calls[0][2]).toEqual(at(COOLDOWN_MS));
    const [item] = await listCooldownItems(db);
    expect(item).toMatchObject({ id, name: 'Headphones', amountMinor: 450000, status: 'waiting', notificationId: 'n-1' });
  });

  it('rejects an empty name or a non-positive amount', async () => {
    const db = await makeMigratedDb();
    await expect(addCooldownItem(db, { name: '  ', amountMinor: 100 })).rejects.toThrow();
    await expect(addCooldownItem(db, { name: 'x', amountMinor: 0 })).rejects.toThrow();
  });

  it('counts only skipped items as saved, and cancels the reminder when resolved or deleted', async () => {
    const db = await makeMigratedDb();
    const a = await addCooldownItem(db, { name: 'Shoes', amountMinor: 300000 }, T0);
    const b = await addCooldownItem(db, { name: 'Watch', amountMinor: 700000 }, T0);
    const c = await addCooldownItem(db, { name: 'Game', amountMinor: 100000 }, T0);
    await resolveCooldownItem(db, a, 'skipped');
    await resolveCooldownItem(db, b, 'bought');
    await deleteCooldownItem(db, c);
    expect(await savedByWaiting(db)).toBe(300000);
    expect(mockCancel).toHaveBeenCalledTimes(3);
    const items = await listCooldownItems(db);
    expect(items.map((i) => i.name).sort()).toEqual(['Shoes', 'Watch']);
    // A resolved item cannot be resolved again.
    await resolveCooldownItem(db, a, 'bought');
    expect((await listCooldownItems(db)).find((i) => i.id === a)?.status).toBe('skipped');
  });
});
