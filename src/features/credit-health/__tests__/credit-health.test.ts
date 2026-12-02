import { makeMigratedDb } from '@/test-utils/sqlite';

import { latestChange, scoreBand, sortByDate, trendPoints, type CreditScoreEntry } from '../cibil';
import { deleteCreditScore, listCreditScores, restoreCreditScore, saveCreditScore, validateCreditScore } from '../credit-scores-repository';
import { emiRealCost } from '../emi-cost';
import { describeDuration, minimumOnlyCost } from '../min-due';
import { computeUtilization, utilizationLevel } from '../utilization';
import { reminderMinute } from '../cibil-reminder';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));
jest.mock('expo-notifications', () => ({ SchedulableTriggerInputTypes: { MONTHLY: 'monthly' } }));
jest.mock('@/features/notifications/notifications', () => ({ BUDGET_CHANNEL_ID: 'budgets', ensureNotificationPermission: jest.fn() }));

describe('utilization', () => {
  it('flags use above 30% and says how much to pay down', () => {
    const r = computeUtilization({ usedMinor: 60_000_00, limitMinor: 100_000_00, statementDay: 10 }, '2026-12-01');
    expect(r.ratio).toBeCloseTo(0.6);
    expect(r.level).toBe('high');
    expect(r.payDownMinor).toBe(30_000_00);
    expect(r.nextStatementDate).toBe('2026-12-10');
    expect(r.daysToStatement).toBe(9);
  });

  it('is good at or under 30%, with nothing to pay down', () => {
    const r = computeUtilization({ usedMinor: 30_000_00, limitMinor: 100_000_00, statementDay: null }, '2026-12-01');
    expect(r.level).toBe('good');
    expect(r.payDownMinor).toBe(0);
    expect(r.daysToStatement).toBeNull();
  });

  it('does not guess without a limit', () => {
    const r = computeUtilization({ usedMinor: 5_000_00, limitMinor: null, statementDay: 5 }, '2026-12-01');
    expect(r.ratio).toBeNull();
    expect(r.level).toBe('unknown');
    expect(r.payDownMinor).toBe(0);
    expect(utilizationLevel(0.4)).toBe('watch');
  });
});

describe('minimum due trap', () => {
  it('costs far more than the first month suggests', () => {
    const r = minimumOnlyCost({ balanceMinor: 50_000_00, apr: 0.42 });
    expect(r.capped).toBe(false);
    expect(r.months).toBeGreaterThan(24);
    expect(r.totalInterestMinor).toBeGreaterThan(10_000_00);
    expect(r.totalPaidMinor).toBe(50_000_00 + r.totalInterestMinor);
    // 50,000 - 2,500 minimum = 47,500 left, at 3.5% a month.
    expect(r.firstMonthInterestMinor).toBe(Math.round(47_500_00 * 0.035));
  });

  it('charges nothing when there is no balance or no interest', () => {
    expect(minimumOnlyCost({ balanceMinor: 0, apr: 0.42 }).months).toBe(0);
    expect(minimumOnlyCost({ balanceMinor: 1_000_00, apr: 0 }).totalInterestMinor).toBe(0);
  });

  it('uses the bill minimum for the first month when given', () => {
    const r = minimumOnlyCost({ balanceMinor: 10_000_00, apr: 0.36, firstMinDueMinor: 4_000_00 });
    expect(r.firstMonthInterestMinor).toBe(Math.round(6_000_00 * 0.03));
  });

  it('describes durations', () => {
    expect(describeDuration(1)).toBe('1 month');
    expect(describeDuration(24)).toBe('2 years');
    expect(describeDuration(30)).toBe('2 years 6 months');
  });
});

describe('EMI real cost', () => {
  it('shows the cost above the sticker price with GST on interest and fee', () => {
    const r = emiRealCost({ priceMinor: 120_000_00, tenureMonths: 12, annualRatePct: 15, processingFeeMinor: 999_00, monthlyIncomeMinor: 80_000_00 })!;
    expect(r.totalInterestMinor).toBeGreaterThan(0);
    expect(r.gstOnInterestMinor).toBe(Math.round(r.totalInterestMinor * 0.18));
    expect(r.gstOnFeeMinor).toBe(Math.round(999_00 * 0.18));
    expect(r.totalPayableMinor).toBe(120_000_00 + r.totalInterestMinor + r.gstOnInterestMinor + 999_00 + r.gstOnFeeMinor);
    expect(r.extraPaidMinor).toBe(r.totalPayableMinor - 120_000_00);
    expect(r.incomeShare).toBeCloseTo(r.averageMonthlyMinor / 80_000_00);
  });

  it('a no-cost EMI still carries the fee and its GST', () => {
    const r = emiRealCost({ priceMinor: 60_000_00, tenureMonths: 6, annualRatePct: 0, processingFeeMinor: 500_00, monthlyIncomeMinor: null })!;
    expect(r.totalInterestMinor).toBe(0);
    expect(r.extraPaidMinor).toBe(500_00 + 90_00);
    expect(r.incomeShare).toBeNull();
  });

  it('rejects impossible input', () => {
    expect(emiRealCost({ priceMinor: 0, tenureMonths: 6, annualRatePct: 0, processingFeeMinor: 0, monthlyIncomeMinor: null })).toBeNull();
    expect(emiRealCost({ priceMinor: 100, tenureMonths: 0, annualRatePct: 0, processingFeeMinor: 0, monthlyIncomeMinor: null })).toBeNull();
  });
});

describe('credit score helpers', () => {
  const e = (id: string, score: number, recordedOn: string): CreditScoreEntry => ({ id, score, recordedOn, reason: '' });

  it('bands scores', () => {
    expect(scoreBand(800)).toBe('excellent');
    expect(scoreBand(720)).toBe('good');
    expect(scoreBand(660)).toBe('fair');
    expect(scoreBand(600)).toBe('poor');
  });

  it('compares the latest reading with the one before', () => {
    const entries = [e('a', 700, '2026-10-01'), e('c', 735, '2026-12-01'), e('b', 720, '2026-11-01')];
    expect(sortByDate(entries).map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(latestChange(entries)?.delta).toBe(15);
    expect(latestChange([e('a', 700, '2026-10-01')])).toBeNull();
  });

  it('places trend points left to right inside the box', () => {
    const pts = trendPoints([e('a', 700, '2026-10-01'), e('b', 750, '2026-11-01')], 100, 50, 5);
    expect(pts).toHaveLength(2);
    expect(pts[0].x).toBe(5);
    expect(pts[1].x).toBe(95);
    expect(pts[1].y).toBeLessThan(pts[0].y);
    expect(trendPoints([], 100, 50)).toEqual([]);
  });

  it('moves the reminder out of quiet hours', () => {
    expect(reminderMinute({ enabled: false, startMin: 600, endMin: 720 })).toBe(11 * 60);
    expect(reminderMinute({ enabled: true, startMin: 10 * 60, endMin: 13 * 60 })).toBe(13 * 60);
  });
});

describe('credit scores repository', () => {
  it('validates, saves, lists newest first, deletes and restores', async () => {
    const db = await makeMigratedDb();
    expect(validateCreditScore({ score: 100, recordedOn: '2026-12-01', reason: '' })).toMatch(/between 300 and 900/);
    expect(validateCreditScore({ score: 700, recordedOn: '2026-13-40', reason: '' })).toMatch(/valid date/);
    await expect(saveCreditScore(db, { score: 1000, recordedOn: '2026-12-01', reason: '' })).rejects.toThrow();

    const a = await saveCreditScore(db, { score: 710, recordedOn: '2026-11-01', reason: ' first check ' });
    const b = await saveCreditScore(db, { score: 735, recordedOn: '2026-12-01', reason: 'Paid card in full' });
    expect((await listCreditScores(db)).map((s) => [s.id, s.score, s.reason])).toEqual([
      [b, 735, 'Paid card in full'],
      [a, 710, 'first check'],
    ]);

    await saveCreditScore(db, { score: 715, recordedOn: '2026-11-01', reason: '' }, a);
    await deleteCreditScore(db, b);
    expect((await listCreditScores(db)).map((s) => s.score)).toEqual([715]);
    await restoreCreditScore(db, b);
    expect(await listCreditScores(db)).toHaveLength(2);
  });
});
