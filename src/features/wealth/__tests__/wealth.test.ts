import { bucketSplit } from '@/domain/buckets';
import { currentPeriod, shiftMonth, todayIso } from '@/domain/dates';
import { saveAccount } from '@/db/accounts-repository';
import { createTransaction } from '@/db/repository';
import { makeMigratedDb } from '@/test-utils/sqlite';

import { planRaise, parseSplit, splitIsValid } from '../appraisal';
import { averageCompleted } from '../averages';
import { emergencyFund, parseIdList } from '../emergency-fund';
import { dailyEffects, idleCashStatus } from '../idle-cash';
import { insuranceGaps, parseAnswers } from '../insurance';
import { milestoneStatus, MILESTONES_MINOR } from '../milestones';
import { scorecard } from '../scorecard';
import { sipProjection, yearsToTarget, isValidAge } from '../sip';
import { appraisalReminderMinute } from '../appraisal-reminder';
import { saveAge, saveEmergencyAccounts, saveInsurance, saveSipSettings, loadWealthSettings, parseSipSettings } from '../wealth-settings';
import { loadWealth } from '../wealth-data';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));
jest.mock('expo-notifications', () => ({ SchedulableTriggerInputTypes: { YEARLY: 'yearly' } }));
jest.mock('@/features/notifications/notifications', () => ({ BUDGET_CHANNEL_ID: 'budgets', ensureNotificationPermission: jest.fn() }));

describe('averages', () => {
  const totals = [
    { month: '2026-08', incomeMinor: 100, expenseMinor: 60 },
    { month: '2026-09', incomeMinor: 100, expenseMinor: 0 },
    { month: '2026-10', incomeMinor: 200, expenseMinor: 80 },
    { month: '2026-11', incomeMinor: 100, expenseMinor: 100 },
    { month: '2026-12', incomeMinor: 999, expenseMinor: 999 },
  ];

  it('skips the month in progress and months with nothing in that field', () => {
    expect(averageCompleted(totals, '2026-12', 'expenseMinor', 3)).toEqual({ averageMinor: 90, months: 2 });
    expect(averageCompleted(totals, '2026-12', 'incomeMinor', 3)).toEqual({ averageMinor: 133, months: 3 });
  });

  it('is null with no completed months', () => {
    expect(averageCompleted(totals, '2026-08', 'incomeMinor')).toBeNull();
    expect(averageCompleted([], '2026-12', 'incomeMinor')).toBeNull();
  });
});

describe('emergency fund', () => {
  it('targets six months of expenses and reports months covered', () => {
    const f = emergencyFund(30_000_00, 90_000_00);
    expect(f.targetMinor).toBe(180_000_00);
    expect(f.monthsCovered).toBe(3);
    expect(f.progress).toBe(0.5);
    expect(f.shortfallMinor).toBe(90_000_00);
  });

  it('caps progress and has no target without a spending history', () => {
    expect(emergencyFund(10_000_00, 200_000_00).progress).toBe(1);
    expect(emergencyFund(10_000_00, 200_000_00).shortfallMinor).toBe(0);
    expect(emergencyFund(null, 5_000_00)).toMatchObject({ targetMinor: null, monthsCovered: null, progress: null });
  });

  it('reads saved account ids defensively', () => {
    expect(parseIdList('["a","b"]')).toEqual(['a', 'b']);
    expect(parseIdList('{"a":1}')).toEqual([]);
    expect(parseIdList('nope')).toEqual([]);
    expect(parseIdList(null)).toEqual([]);
  });
});

describe('milestones', () => {
  it('moves from the last milestone towards the next', () => {
    expect(milestoneStatus(50_000_00)).toMatchObject({ nextMinor: MILESTONES_MINOR[0], lastReachedMinor: null, progress: 0.5, remainingMinor: 50_000_00 });
    const s = milestoneStatus(3_00_000_00);
    expect(s.lastReachedMinor).toBe(MILESTONES_MINOR[0]);
    expect(s.nextMinor).toBe(MILESTONES_MINOR[1]);
    expect(s.progress).toBeCloseTo(0.5);
    expect(s.reachedCount).toBe(1);
  });

  it('handles zero, negative and everything reached', () => {
    expect(milestoneStatus(-5).progress).toBe(0);
    const top = milestoneStatus(2_00_00_000_00);
    expect(top).toMatchObject({ nextMinor: null, progress: 1, remainingMinor: 0 });
  });
});

describe('idle cash', () => {
  const today = '2026-12-01';

  it('counts a balance that stayed above the threshold for the whole window', () => {
    const r = idleCashStatus({ currentMinor: 80_000_00, effects: new Map(), today, derivable: true });
    expect(r).toMatchObject({ derivable: true, daysAbove: 60, idle: true, highNow: true, lowestMinor: 80_000_00 });
  });

  it('is not idle when the balance dipped below the threshold inside the window', () => {
    // A 40,000 salary landed on 21 Nov: from the end of that day the balance is 80,000, the day before only 40,000.
    const effects = new Map([['2026-11-21', 40_000_00]]);
    const r = idleCashStatus({ currentMinor: 80_000_00, effects, today, derivable: true });
    expect(r.idle).toBe(false);
    expect(r.daysAbove).toBe(11); // 21 Nov to 1 Dec inclusive
    expect(r.lowestMinor).toBe(40_000_00);
  });

  it('does not claim a history it cannot rebuild', () => {
    const r = idleCashStatus({ currentMinor: 80_000_00, effects: new Map(), today, derivable: false });
    expect(r).toMatchObject({ derivable: false, idle: false, highNow: true });
  });

  it('nets out transfers between the same accounts', () => {
    const effects = dailyEffects(
      [
        { day: '2026-11-30', kind: 'transfer', amountMinor: 10_000_00, accountId: 'a', toAccountId: 'b' },
        { day: '2026-11-30', kind: 'expense', amountMinor: 500_00, accountId: 'a', toAccountId: null },
        { day: '2026-11-29', kind: 'income', amountMinor: 2_000_00, accountId: 'c', toAccountId: null },
        { day: '2026-11-28', kind: 'transfer', amountMinor: 3_000_00, accountId: 'a', toAccountId: 'outside' },
      ],
      new Set(['a', 'b']),
    );
    expect(effects.get('2026-11-30')).toBe(-500_00);
    expect(effects.has('2026-11-29')).toBe(false);
    expect(effects.get('2026-11-28')).toBe(-3_000_00);
  });
});

describe('SIP projection', () => {
  it('grows a monthly SIP with compounding', () => {
    const p = sipProjection(10_000_00, 10, 12)!;
    expect(p.investedMinor).toBe(10_000_00 * 120);
    // Beginning-of-month SIP of 10,000 at 1% a month for 120 months is about 23.2 lakh.
    expect(p.futureValueMinor / 100).toBeGreaterThan(2_250_000);
    expect(p.futureValueMinor / 100).toBeLessThan(2_400_000);
    expect(p.byYear).toHaveLength(10);
    expect(p.gainsMinor).toBe(p.futureValueMinor - p.investedMinor);
  });

  it('with no return it is just the money put in', () => {
    expect(sipProjection(1_000_00, 5, 0)!.futureValueMinor).toBe(1_000_00 * 60);
  });

  it('rejects unusable input and works out years to 40', () => {
    expect(sipProjection(0, 10, 12)).toBeNull();
    expect(sipProjection(1000, 0, 12)).toBeNull();
    expect(sipProjection(1000, 10, 80)).toBeNull();
    expect(yearsToTarget(24)).toBe(16);
    expect(yearsToTarget(45)).toBe(0);
    expect(isValidAge(17)).toBe(false);
    expect(isValidAge(25)).toBe(true);
  });
});

describe('insurance checklist', () => {
  it('lists the gaps and what is still unanswered', () => {
    const gaps = insuranceGaps({ term: 'yes', health: 'no' });
    expect(gaps.missing.map((q) => q.id)).toEqual(['health']);
    expect(gaps.unanswered.map((q) => q.id)).toEqual(['parents', 'emergency']);
  });

  it('ignores anything that is not a saved yes or no', () => {
    expect(parseAnswers('{"term":"yes","health":"maybe","extra":"no"}')).toEqual({ term: 'yes' });
    expect(parseAnswers('bad')).toEqual({});
  });
});

describe('appraisal planner', () => {
  const split = { investPct: 50, lifestylePct: 30, goalPct: 20 };

  it('splits the raise from a hike percentage, adding back to the raise exactly', () => {
    const p = planRaise(50_000_00, { hikePct: 10 }, split)!;
    expect(p.raiseMonthlyMinor).toBe(5_000_00);
    expect(p.investMonthlyMinor).toBe(2_500_00);
    expect(p.lifestyleMonthlyMinor).toBe(1_500_00);
    expect(p.goalMonthlyMinor).toBe(1_000_00);
    expect(p.raiseYearlyMinor).toBe(60_000_00);
    expect(p.investMonthlyMinor + p.lifestyleMonthlyMinor + p.goalMonthlyMinor).toBe(p.raiseMonthlyMinor);
  });

  it('works from a new monthly pay and rejects no raise or a bad split', () => {
    expect(planRaise(50_000_00, { newMonthlyMinor: 56_000_00 }, split)?.raiseMonthlyMinor).toBe(6_000_00);
    expect(planRaise(50_000_00, { newMonthlyMinor: 50_000_00 }, split)).toBeNull();
    expect(planRaise(50_000_00, { hikePct: 10 }, { investPct: 50, lifestylePct: 30, goalPct: 30 })).toBeNull();
    expect(splitIsValid({ investPct: 70, lifestylePct: 20, goalPct: 10 })).toBe(true);
  });

  it('falls back to 50 / 30 / 20 for a saved split that does not add up', () => {
    expect(parseSplit('{"investPct":60,"lifestylePct":30,"goalPct":10}')).toEqual({ investPct: 60, lifestylePct: 30, goalPct: 10 });
    expect(parseSplit('{"investPct":60,"lifestylePct":30,"goalPct":30}')).toEqual(split);
    expect(parseSplit(null)).toEqual(split);
  });

  it('keeps the reminder out of quiet hours', () => {
    expect(appraisalReminderMinute({ enabled: false, startMin: 540, endMin: 660 })).toBe(10 * 60);
    expect(appraisalReminderMinute({ enabled: true, startMin: 9 * 60, endMin: 11 * 60 })).toBe(11 * 60);
  });
});

describe('50/30/20 scorecard', () => {
  const split = (income: number, byCategory: { categoryId: string; totalMinor: number }[]) => bucketSplit(byCategory, income, new Map());

  it('says savings is low when it is', () => {
    const s = scorecard(split(100_00, [{ categoryId: 'cat_rent', totalMinor: 61_00 }, { categoryId: 'cat_food', totalMinor: 32_00 }]))!;
    expect(s.summary).toBe('61 / 32 / 7');
    expect(s.rows.find((r) => r.bucket === 'savings')?.status).toBe('low');
    expect(s.verdict).toContain('Savings is low');
  });

  it('is on track within the 50 / 30 / 20 limits', () => {
    const s = scorecard(split(100_00, [{ categoryId: 'cat_rent', totalMinor: 50_00 }, { categoryId: 'cat_food', totalMinor: 30_00 }]))!;
    expect(s.verdict).toContain('50 / 30 / 20 track');
    expect(s.rows.every((r) => r.status === 'ok')).toBe(true);
  });

  it('points at needs or wants when saving is fine', () => {
    const needs = scorecard(split(100_00, [{ categoryId: 'cat_rent', totalMinor: 60_00 }, { categoryId: 'cat_food', totalMinor: 10_00 }]))!;
    expect(needs.verdict).toContain('needs are above 50%');
    const wants = scorecard(split(100_00, [{ categoryId: 'cat_rent', totalMinor: 20_00 }, { categoryId: 'cat_food', totalMinor: 40_00 }]))!;
    expect(wants.verdict).toContain('wants are above 30%');
  });

  it('is null without income', () => {
    expect(scorecard(split(0, [{ categoryId: 'cat_food', totalMinor: 10_00 }]))).toBeNull();
  });
});

describe('wealth settings and data', () => {
  it('saves and reads settings, rejecting a bad age', async () => {
    const db = await makeMigratedDb();
    expect((await loadWealthSettings(db)).age).toBeNull();
    await saveAge(db, 24);
    await expect(saveAge(db, 5)).rejects.toThrow();
    await saveEmergencyAccounts(db, ['a1']);
    await saveInsurance(db, { term: 'no' });
    await saveSipSettings(db, { monthlyMinor: 5_000_00, returnPct: 10 });
    const s = await loadWealthSettings(db);
    expect(s).toMatchObject({ age: 24, emergencyAccountIds: ['a1'], insurance: { term: 'no' }, sip: { monthlyMinor: 5_000_00, returnPct: 10 }, appraisalReminderOn: false });
    expect(parseSipSettings('{"monthlyMinor":-5,"returnPct":99}')).toEqual({ monthlyMinor: null, returnPct: 12 });
  });

  it('loads the emergency fund, milestone and idle cash from accounts and transactions', async () => {
    const db = await makeMigratedDb();
    const bank = await saveAccount(db, {
      name: 'Savings', type: 'bank', institution: 'HDFC Bank', last4: null, openingBalanceMinor: 80_000_00,
      creditLimitMinor: null, statementDay: null, dueDay: null, balanceAsOf: null,
    });
    // Spending in each of the last three completed months.
    for (let i = 1; i <= 3; i++) {
      await createTransaction(db, {
        kind: 'expense', amountMinor: 20_000_00, categoryId: 'cat_food', accountId: bank, toAccountId: null, note: '',
        occurredOn: `${shiftMonth(currentPeriod(), -i)}-10`, occurredTime: null,
      });
    }
    await saveEmergencyAccounts(db, [bank]);
    const data = await loadWealth(db);
    expect(data.avgExpense).toEqual({ averageMinor: 20_000_00, months: 3 });
    expect(data.emergency.targetMinor).toBe(120_000_00);
    expect(data.emergency.currentMinor).toBe(20_000_00);
    expect(data.emergency.monthsCovered).toBe(1);
    expect(data.liquidMinor).toBe(20_000_00);
    expect(data.milestone.progress).toBeCloseTo(0.2);
    expect(data.idle?.derivable).toBe(true);
    expect(data.idle?.currentMinor).toBe(20_000_00);
    expect(data.idle?.idle).toBe(false);
    expect(data.scorecard).toBeNull();
    expect(todayIso()).toBeTruthy();
  });

  it('says it cannot rebuild the history when a balance was entered recently', async () => {
    const db = await makeMigratedDb();
    await saveAccount(db, {
      name: 'Savings', type: 'bank', institution: 'HDFC Bank', last4: null, openingBalanceMinor: 90_000_00,
      creditLimitMinor: null, statementDay: null, dueDay: null, balanceAsOf: todayIso(),
    });
    const data = await loadWealth(db);
    expect(data.idle).toMatchObject({ derivable: false, highNow: true, idle: false });
  });
});
