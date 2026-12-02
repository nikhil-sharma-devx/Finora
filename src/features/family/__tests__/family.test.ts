import { saveGoal } from '@/db/planning-repository';
import { createTransaction, listCategories } from '@/db/repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { FESTIVALS, fyRange, monthlyNeeded, nextFestivalDate, parseFamilyGoalIds, progressRatio, withGoalId, yearToDate } from '../family-logic';
import { addSentHome, createFamilyGoal, ensureSentHomeCategory, findSentHomeCategoryId, loadFamilyGoals, recentSentHome, sentHomeTotals } from '../family-repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const festival = (id: string) => FESTIVALS.find((f) => f.id === id)!;

describe('periods', () => {
  it('finds the Indian financial year', () => {
    expect(fyRange('2026-12-01')).toEqual({ start: '2026-04-01', end: '2027-03-31', label: '2026-27' });
    expect(fyRange('2027-02-10')).toEqual({ start: '2026-04-01', end: '2027-03-31', label: '2026-27' });
    expect(fyRange('2026-04-01').label).toBe('2026-27');
    expect(fyRange('2026-03-31').label).toBe('2025-26');
    expect(fyRange('2099-04-01').label).toBe('2099-00');
  });

  it('runs the calendar year up to today', () => {
    expect(yearToDate('2026-12-15')).toEqual({ start: '2026-01-01', end: '2026-12-15' });
  });
});

describe('festival dates', () => {
  it('picks the next occurrence with time left to save', () => {
    expect(nextFestivalDate(festival('diwali'), '2026-09-01')).toBe('2026-11-01');
    expect(nextFestivalDate(festival('diwali'), '2026-12-01')).toBe('2027-11-01');
    expect(nextFestivalDate(festival('diwali'), '2026-10-25')).toBe('2027-11-01');
    expect(nextFestivalDate(festival('lohri'), '2027-01-05')).toBe('2028-01-13');
    expect(nextFestivalDate(festival('lohri'), '2026-12-20')).toBe('2027-01-13');
  });
});

describe('goal maths', () => {
  it('works out the monthly saving and progress', () => {
    expect(monthlyNeeded({ targetMinor: 1000000, savedMinor: 400000, targetDate: '2027-03-01' }, '2026-12-01')).toBe(200000);
    expect(monthlyNeeded({ targetMinor: 1000000, savedMinor: 400000, targetDate: null }, '2026-12-01')).toBeNull();
    expect(monthlyNeeded({ targetMinor: 1000000, savedMinor: 2000000, targetDate: '2027-03-01' }, '2026-12-01')).toBe(0);
    expect(monthlyNeeded({ targetMinor: 1000000, savedMinor: 0, targetDate: '2026-12-02' }, '2026-12-01')).toBe(1000000);
    expect(progressRatio({ targetMinor: 1000000, savedMinor: 250000, targetDate: null })).toBe(0.25);
    expect(progressRatio({ targetMinor: 1000000, savedMinor: 3000000, targetDate: null })).toBe(1);
  });

  it('keeps goal ids by role', () => {
    expect(parseFamilyGoalIds(null)).toEqual({ hometown: [], parents: [] });
    expect(parseFamilyGoalIds('bad')).toEqual({ hometown: [], parents: [] });
    expect(parseFamilyGoalIds(JSON.stringify({ hometown: ['a', 5], parents: 'x' }))).toEqual({ hometown: ['a'], parents: [] });
    const ids = withGoalId(withGoalId({ hometown: [], parents: [] }, 'parents', 'g1'), 'parents', 'g1');
    expect(ids).toEqual({ hometown: [], parents: ['g1'] });
  });
});

describe('Sent home', () => {
  it('creates the category once and is safe to call again', async () => {
    const db = await makeMigratedDb();
    expect(await findSentHomeCategoryId(db)).toBeNull();
    const id = await ensureSentHomeCategory(db);
    expect(await ensureSentHomeCategory(db)).toBe(id);
    expect(await findSentHomeCategoryId(db)).toBe(id);
    const matches = (await listCategories(db)).filter((c) => c.name === 'Sent home');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ kind: 'expense' });
  });

  it('totals the calendar year and the financial year separately', async () => {
    const db = await makeMigratedDb();
    expect(await sentHomeTotals(db, '2026-12-15')).toEqual({ ytdMinor: 0, fyMinor: 0, fyLabel: '2026-27', count: 0 });
    await addSentHome(db, { amountMinor: 1000000, accountId: null, note: 'Papa', occurredOn: '2026-12-01' });
    await addSentHome(db, { amountMinor: 500000, accountId: null, note: '', occurredOn: '2026-06-10' });
    // March 2026 is in this calendar year but the previous financial year.
    await addSentHome(db, { amountMinor: 300000, accountId: null, note: 'Mom', occurredOn: '2026-03-15' });
    // Last year is in neither.
    await addSentHome(db, { amountMinor: 900000, accountId: null, note: 'old', occurredOn: '2025-12-01' });
    // Another category and a transfer are not counted.
    await createTransaction(db, { kind: 'expense', amountMinor: 70000, categoryId: 'cat_food', accountId: null, toAccountId: null, note: 'lunch', occurredOn: '2026-12-02' });
    expect(await sentHomeTotals(db, '2026-12-15')).toEqual({ ytdMinor: 1800000, fyMinor: 1500000, fyLabel: '2026-27', count: 3 });
  });

  it('lists the latest entries first', async () => {
    const db = await makeMigratedDb();
    expect(await recentSentHome(db)).toEqual([]);
    await addSentHome(db, { amountMinor: 100, accountId: null, note: 'a', occurredOn: '2026-12-01' });
    await addSentHome(db, { amountMinor: 200, accountId: null, note: 'b', occurredOn: '2026-12-05' });
    expect((await recentSentHome(db, 1)).map((e) => e.note)).toEqual(['b']);
  });
});

describe('family goals', () => {
  it('keeps hometown and parents goals apart from each other and from other goals', async () => {
    const db = await makeMigratedDb();
    const trip = await createFamilyGoal(db, 'hometown', { name: 'Trip home for Diwali', icon: 'plane', color: '#F97316', targetMinor: 2000000, targetDate: '2027-11-01', savedMinor: 0 });
    const gift = await createFamilyGoal(db, 'parents', { name: 'Gift for dad', icon: 'gift', color: '#8B5CF6', targetMinor: 500000, targetDate: '2027-05-01', savedMinor: 100000 });
    await saveGoal(db, { name: 'Laptop', icon: 'smartphone', color: '#000000', targetMinor: 8000000, targetDate: null, savedMinor: 0 });
    const goals = await loadFamilyGoals(db);
    expect(goals.hometown.map((g) => g.id)).toEqual([trip]);
    expect(goals.parents.map((g) => g.id)).toEqual([gift]);
    expect(goals.parents[0].savedMinor).toBe(100000);
  });
});
