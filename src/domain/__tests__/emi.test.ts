import { emiProgress, emiSchedule, firstBillDateFor, unbilledPrincipalMinor, validateEmi, type CardEmi } from '../emi';

// Card: statement on the 15th.
const DAY = 15;
const base: CardEmi = {
  id: 'e1',
  accountId: 'card',
  name: 'Phone',
  principalMinor: 300000, // ₹3,000
  tenureMonths: 10,
  annualRateBp: 0,
  processingFeeMinor: 0,
  processingFeeMode: 'first',
  firstBillDate: '2026-12-15',
  startDate: '2026-11-20',
  purchaseTxId: 'tx1',
  completedNotified: false,
};

describe('card EMIs', () => {
  it('bills the first instalment on the statement after the purchase', () => {
    expect(firstBillDateFor('2026-11-20', DAY)).toBe('2026-12-15');
    expect(firstBillDateFor('2026-11-15', DAY)).toBe('2026-11-15'); // bought on the statement day itself
  });

  it('a no-cost EMI splits the amount into equal instalments on consecutive statements', () => {
    const s = emiSchedule(base, DAY);
    expect(s).toHaveLength(10);
    expect(s.map((r) => r.emiMinor)).toEqual(Array(10).fill(30000));
    expect(s.map((r) => r.billDate).slice(0, 3)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
    expect(s.at(-1)).toMatchObject({ billDate: '2027-09-15', remainingAfterMinor: 0, interestMinor: 0 });
  });

  it('keeps instalments not yet billed out of each statement (the user example: 3,000 over 10 months)', () => {
    expect(unbilledPrincipalMinor(base, DAY, '2026-11-15')).toBe(0); // purchase not made yet on 15 Nov
    expect(unbilledPrincipalMinor(base, DAY, '2026-11-30')).toBe(300000); // bought, nothing billed yet
    expect(unbilledPrincipalMinor(base, DAY, '2026-12-15')).toBe(270000); // 1st instalment of 300 billed
    expect(unbilledPrincipalMinor(base, DAY, '2027-01-15')).toBe(240000); // 2nd billed: 2,400 still to come
    expect(unbilledPrincipalMinor(base, DAY, '2027-09-15')).toBe(0);
  });

  it('computes reducing-balance interest for an EMI that is not no-cost', () => {
    const s = emiSchedule({ ...base, principalMinor: 1200000, tenureMonths: 12, annualRateBp: 1500 }, DAY);
    expect(s[0].emiMinor).toBe(108310); // ₹1,083.10 a month at 15% a year (standard reducing-balance formula)
    expect(s[0].interestMinor).toBe(15000); // first month: 1.25% (15% / 12) of 12,000
    expect(s.at(-1)!.remainingAfterMinor).toBe(0);
    expect(s.reduce((n, r) => n + r.principalMinor, 0)).toBe(1200000);
  });

  it('reports progress and completion', () => {
    expect(emiProgress(base, DAY, '2027-01-20')).toMatchObject({
      monthlyMinor: 30000,
      billedCount: 2,
      remainingCount: 8,
      remainingPrincipalMinor: 240000,
      nextBillDate: '2027-02-15',
      lastBillDate: '2027-09-15',
      completed: false,
    });
    expect(emiProgress(base, DAY, '2027-09-15')).toMatchObject({ billedCount: 10, remainingCount: 0, nextBillDate: null, completed: true });
  });

  it('follows the card through short months (statement on the 31st)', () => {
    const s = emiSchedule({ ...base, firstBillDate: '2027-01-31', tenureMonths: 3 }, 31);
    expect(s.map((r) => r.billDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('validates input with messages for the user', () => {
    const ok = { name: 'Phone', principalMinor: 300000, tenureMonths: 10, annualRateBp: 0, processingFeeMinor: 0 };
    expect(validateEmi(ok)).toBeNull();
    expect(validateEmi({ ...ok, name: ' ' })).toMatch(/name/);
    expect(validateEmi({ ...ok, tenureMonths: 0 })).toMatch(/instalments/);
    expect(validateEmi({ ...ok, principalMinor: 0 })).toMatch(/amount/);
    // Any yearly rate the user has, up to 100%, e.g. 36% on a high-interest card EMI.
    expect(validateEmi({ ...ok, annualRateBp: 3600 })).toBeNull();
    expect(validateEmi({ ...ok, annualRateBp: 10000 })).toBeNull();
    expect(validateEmi({ ...ok, annualRateBp: 10001 })).toMatch(/0 to 100/);
  });
});
