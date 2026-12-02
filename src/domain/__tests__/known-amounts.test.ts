import { recurringMonthlyMinor, RENT_NAME, SIP_NAME } from '../known-amounts';

const rule = (name: string, amountMinor: number, extra: object = {}) => ({ name, kind: 'expense' as const, amountMinor, frequency: 'monthly' as const, nextDue: '2027-01-01', ...extra });

describe('recurringMonthlyMinor', () => {
  it('finds rent and SIP by name and ignores income and ended items', () => {
    const rules = [rule('Rent (my share)', 1_000_000), rule('Nifty SIP', 500_000, { kind: 'transfer' }), rule('Salary rent refund', 5, { kind: 'income' }), rule('Old rent', 9, { nextDue: null })];
    expect(recurringMonthlyMinor(rules, RENT_NAME)).toBe(1_000_000);
    expect(recurringMonthlyMinor(rules, SIP_NAME)).toBe(500_000);
  });

  it('turns other frequencies into a monthly figure and returns null when nothing matches', () => {
    expect(recurringMonthlyMinor([rule('Mutual fund', 1_200_000, { frequency: 'yearly' })], SIP_NAME)).toBe(100_000);
    expect(recurringMonthlyMinor([rule('Netflix', 100)], SIP_NAME)).toBeNull();
  });
});
