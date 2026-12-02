import { listGoals } from '@/db/planning-repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import {
  averageMonthlyExpense,
  countdownLabel,
  createPresetGoal,
  dateAfterMonths,
  ESCAPE_MONTHS,
  escapeFundTarget,
  GOAL_PRESETS,
  monthlyNeeded,
  monthsToGoal,
  monthsUntil,
  studyPlan,
} from '../life-goals';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

const preset = (id: string) => GOAL_PRESETS.find((p) => p.id === id)!;

describe('goal maths', () => {
  it('counts the months to a goal from the monthly saving', () => {
    expect(monthsToGoal(8_000_000, 0, 2_000_000)).toBe(4);
    expect(monthsToGoal(8_000_000, 1_000_000, 2_000_000)).toBe(4); // 7,000,000 left -> 3.5 -> 4
    expect(monthsToGoal(8_000_000, 8_000_000, 2_000_000)).toBe(0);
    expect(monthsToGoal(8_000_000, 0, 0)).toBeNull();
  });

  it('works out the monthly saving for a deadline', () => {
    expect(monthlyNeeded(1_200_000, 0, 12)).toBe(100_000);
    expect(monthlyNeeded(1_000_001, 0, 3)).toBe(333_334);
    expect(monthlyNeeded(100, 200, 3)).toBe(0);
  });

  it('words the countdown', () => {
    expect(countdownLabel('iPhone', 4)).toBe('4 months to iPhone');
    expect(countdownLabel('Bike', 1)).toBe('1 month to Bike');
    expect(countdownLabel('Bike', 0)).toBe('Bike: reached');
    expect(countdownLabel('Bike', null)).toBe('Set a monthly saving for Bike');
  });

  it('turns a target date back into months left', () => {
    const date = dateAfterMonths('2026-12-01', 4);
    expect(monthsUntil('2026-12-01', date)).toBe(4);
    expect(monthsUntil('2026-12-01', '2026-11-30')).toBe(0);
  });

  it('sizes an escape fund from average spending, ignoring empty months', () => {
    expect(averageMonthlyExpense([3_000_000, 0, 5_000_000])).toBe(4_000_000);
    expect(averageMonthlyExpense([0, 0, 0])).toBeNull();
    expect(escapeFundTarget(4_000_000)).toBe(ESCAPE_MONTHS * 4_000_000);
  });

  it('plans a study fund over years', () => {
    expect(studyPlan(250_000_000, 0, 5)).toEqual({ months: 60, monthlyMinor: 4_166_667 });
  });
});

describe('createPresetGoal', () => {
  it('creates a goal in the existing goals table with a date from the monthly saving', async () => {
    const db = await makeMigratedDb();
    const id = await createPresetGoal(db, { name: ' iPhone ', preset: preset('phone'), targetMinor: 8_000_000, savedMinor: 0, monthlyMinor: 2_000_000 }, '2026-12-01');
    const [goal] = await listGoals(db);
    expect(goal).toMatchObject({ id, name: 'iPhone', targetMinor: 8_000_000, savedMinor: 0, icon: 'smartphone' });
    expect(monthsUntil('2026-12-01', goal.targetDate!)).toBe(4);
  });

  it('falls back to the preset name and rejects impossible plans', async () => {
    const db = await makeMigratedDb();
    await createPresetGoal(db, { name: ' ', preset: preset('bike'), targetMinor: 100_000, savedMinor: 100_000, monthlyMinor: 0 }, '2026-12-01');
    const [goal] = await listGoals(db);
    expect(goal.name).toBe('Bike');
    expect(goal.targetDate).toBeNull();
    await expect(createPresetGoal(db, { name: 'x', preset: preset('bike'), targetMinor: 100_000, savedMinor: 0, monthlyMinor: 0 }, '2026-12-01')).rejects.toThrow(/each month/);
    await expect(createPresetGoal(db, { name: 'x', preset: preset('bike'), targetMinor: 100_000_000, savedMinor: 0, monthlyMinor: 100 }, '2026-12-01')).rejects.toThrow(/50 years/);
    await expect(createPresetGoal(db, { name: 'x', preset: preset('bike'), targetMinor: 0, savedMinor: 0, monthlyMinor: 100 }, '2026-12-01')).rejects.toThrow();
  });
});
