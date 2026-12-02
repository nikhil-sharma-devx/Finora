import type { AffordabilityResult } from '../affordability';
import { cardDueFor, emiPlan, payOptions, recommendedOption, type CardForOption } from '../pay-options';

const money = (minor: number) => `₹${Math.round(minor / 100).toLocaleString('en-IN')}`;
const day = (d: string) => d;

/** A cash check result where the lowest balance is `lowest` (cushion 5,000). */
const cash = (lowest: number | null, verdict: AffordabilityResult['verdict'] = 'comfortable') =>
  ({ verdict, lowestBalanceMinor: lowest, cushionMinor: 500000 }) as AffordabilityResult;

const sbi: CardForOption = { id: 'sbi', name: 'SBI', owedMinor: 295000, creditLimitMinor: 2000000, comfortPct: 30, statementDay: 28, dueDay: 17 };

describe('ways to pay for a ₹45,000 phone', () => {
  const base = {
    amountMinor: 4500000,
    today: '2026-11-29',
    cards: [sbi],
    monthly: { fixedCostsMinor: 1800000, incomeMinor: 6000000 }, // ₹18,000 fixed of ₹60,000 income
    emi: { tenureMonths: 6, annualRateBp: 0, processingFeeMinor: 0 },
    money,
    day,
  };

  it('compares money, the card in full and the card on EMI', () => {
    const options = payOptions({ ...base, cashToday: cash(-1000000, 'not_advisable'), cashOn: () => cash(2000000) });
    expect(options.map((o) => [o.id, o.verdict])).toEqual([
      ['money', 'not_advisable'], // ₹10,000 short before salary
      ['card:sbi', 'not_advisable'], // only ₹17,050 of the limit is free
      ['emi:sbi', 'not_advisable'],
    ]);
    expect(options[1].reasons[0].text).toBe('Only ₹17,050 of the limit is free.');
  });

  it('shows limit use against the comfort limit and the EMI’s effect on fixed costs', () => {
    const big = { ...sbi, creditLimitMinor: 20000000 }; // ₹2 lakh limit, 30% comfort = ₹60,000
    const [, full, emi] = payOptions({ ...base, cards: [big], cashToday: cash(3000000), cashOn: () => cash(3000000) });
    expect(full.reasons[0]).toEqual({ severity: 'good', text: 'Limit used goes 1% → 24%, within your 30% comfort limit.' });
    expect(full.interestFreeDays).toBe(49);
    expect(full.verdict).toBe('comfortable');
    expect(emi.emi).toMatchObject({ monthlyMinor: 750000, fixedBeforeMinor: 1800000, fixedAfterMinor: 2550000 });
    expect(emi.reasons).toContainEqual({ severity: 'warn', text: 'Fixed costs go ₹18,000 → ₹25,500 a month (30% → 43% of income).' });
    expect(emi.verdict).toBe('tight');
    expect(recommendedOption([emi, full])?.id).toBe('card:sbi');
  });

  it('recommends nothing when every option is not advised', () => {
    const options = payOptions({ ...base, cashToday: cash(-1, 'not_advisable'), cashOn: () => cash(-1) });
    expect(recommendedOption(options)).toBeNull();
  });
});

describe('EMI plan', () => {
  it('adds interest for a normal (not no-cost) EMI', () => {
    const plan = emiPlan(4500000, 12, 1500, 19900, { fixedCostsMinor: 0, incomeMinor: 0 }, null);
    expect(plan.monthlyMinor).toBe(406162); // ₹4,061.62 at 15% a year over 12 months
    expect(plan.totalInterestMinor).toBe(406162 * 12 - 4500000);
    expect(plan.fixedRatioAfter).toBeNull(); // no income known
    expect(plan.feeMode).toBe('first');
    expect(plan.monthlyProjection).toHaveLength(12);
    // Fee defaults to landing on the first month alongside the EMI payment itself.
    expect(plan.monthlyProjection[0].extraMinor).toBe(406162 + 19900);
    expect(plan.monthlyProjection[1].extraMinor).toBe(406162);
  });

  it('finds the bill that a purchase today lands on', () => {
    expect(cardDueFor('2026-11-29', 28, 17)).toEqual({ statement: '2026-12-28', due: '2027-01-17' });
  });
});
