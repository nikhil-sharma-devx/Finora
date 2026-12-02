import { listRecurring } from '@/db/planning-repository';
import { listAllTransactions } from '@/db/repository';
import { listPeople, savePerson } from '@/db/splits-repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { AlreadyLoggedError, loadArrangement, loadUpiMap, logMonth, removeArrangement, saveFlatmateUpi, setupArrangement } from '../flatmates-store';
import type { RentArrangement } from '../rent-split';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

async function setup(paidByIndex: number | null) {
  const db = await makeMigratedDb();
  const rohit = await savePerson(db, 'Rohit');
  const ankit = await savePerson(db, 'Ankit');
  const arrangement: RentArrangement = {
    title: 'Rent',
    totalMinor: 1500000,
    myShareMinor: 500000,
    dueDay: 5,
    flatmates: [
      { personId: rohit, shareMinor: 500000 },
      { personId: ankit, shareMinor: 500000 },
    ],
    paidBy: paidByIndex === null ? 'me' : [rohit, ankit][paidByIndex],
    accountId: null,
    ruleId: null,
    logged: {},
  };
  return { db, rohit, ankit, arrangement };
}

describe('shared rent when you pay the landlord', () => {
  it('creates a monthly reminder for your share and logs what flatmates owe you', async () => {
    const { db, rohit, ankit, arrangement } = await setup(null);
    const saved = await setupArrangement(db, arrangement, '2026-12-01');
    expect(saved.ruleId).toMatch(/^rec-/);
    const rules = await listRecurring(db);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ amountMinor: 500000, frequency: 'monthly', mode: 'remind', anchorDate: '2026-12-05', categoryId: 'cat_rent' });

    await logMonth(db, '2026-12', '2026-12-06');
    const people = await listPeople(db);
    expect(people.find((p) => p.id === rohit)?.balanceMinor).toBe(500000);
    expect(people.find((p) => p.id === ankit)?.balanceMinor).toBe(500000);
    // Your own share is the reminder's expense, so logging adds no second expense for it.
    expect((await listAllTransactions(db)).filter((t) => t.kind === 'expense')).toHaveLength(0);
    expect((await loadArrangement(db))?.logged['2026-12']).toMatch(/^split-/);
  });

  it('refuses to log the same month twice', async () => {
    const { db, arrangement } = await setup(null);
    await setupArrangement(db, arrangement, '2026-12-01');
    await logMonth(db, '2026-12', '2026-12-06');
    await expect(logMonth(db, '2026-12', '2026-12-07')).rejects.toBeInstanceOf(AlreadyLoggedError);
    expect((await listPeople(db)).find((p) => p.name === 'Rohit')?.balanceMinor).toBe(500000);
  });

  it('removes the reminder when the arrangement stops, keeping the history', async () => {
    const { db, arrangement } = await setup(null);
    await setupArrangement(db, arrangement, '2026-12-01');
    await logMonth(db, '2026-12', '2026-12-06');
    await removeArrangement(db);
    expect(await listRecurring(db)).toHaveLength(0);
    expect(await loadArrangement(db)).toBeNull();
    expect((await listPeople(db)).find((p) => p.name === 'Rohit')?.balanceMinor).toBe(500000);
  });

  it('updates the same reminder when the arrangement is edited', async () => {
    const { db, arrangement } = await setup(null);
    const first = await setupArrangement(db, arrangement, '2026-12-01');
    await setupArrangement(db, { ...first, dueDay: 10 }, '2026-12-01');
    const rules = await listRecurring(db);
    expect(rules).toHaveLength(1);
    expect(rules[0].anchorDate).toBe('2026-12-10');
  });

  it('rejects an invalid arrangement without saving anything', async () => {
    const { db, arrangement } = await setup(null);
    await expect(setupArrangement(db, { ...arrangement, myShareMinor: 1 }, '2026-12-01')).rejects.toThrow(/add up/);
    expect(await loadArrangement(db)).toBeNull();
    expect(await listRecurring(db)).toHaveLength(0);
  });
});

describe('shared rent when a flatmate pays', () => {
  it('records your share and what you owe them, with no reminder', async () => {
    const { db, rohit, ankit, arrangement } = await setup(0);
    const saved = await setupArrangement(db, arrangement, '2026-12-01');
    expect(saved.ruleId).toBeNull();
    expect(await listRecurring(db)).toHaveLength(0);

    await logMonth(db, '2026-12', '2026-12-06');
    const expenses = (await listAllTransactions(db)).filter((t) => t.kind === 'expense');
    expect(expenses).toHaveLength(1);
    expect(expenses[0].amountMinor).toBe(500000);
    const people = await listPeople(db);
    expect(people.find((p) => p.id === rohit)?.balanceMinor).toBe(-500000);
    expect(people.find((p) => p.id === ankit)?.balanceMinor).toBe(0);
  });

  it('drops an earlier reminder when the payer changes from you to a flatmate', async () => {
    const { db, rohit, arrangement } = await setup(null);
    const first = await setupArrangement(db, arrangement, '2026-12-01');
    expect(await listRecurring(db)).toHaveLength(1);
    const second = await setupArrangement(db, { ...first, paidBy: rohit }, '2026-12-01');
    expect(second.ruleId).toBeNull();
    expect(await listRecurring(db)).toHaveLength(0);
  });
});

describe('flatmate UPI ids', () => {
  it('stores, updates and clears an id', async () => {
    const { db, rohit } = await setup(null);
    await saveFlatmateUpi(db, rohit, ' rohit@okhdfc ');
    expect(await loadUpiMap(db)).toEqual({ [rohit]: 'rohit@okhdfc' });
    await saveFlatmateUpi(db, rohit, '');
    expect(await loadUpiMap(db)).toEqual({});
  });
});
