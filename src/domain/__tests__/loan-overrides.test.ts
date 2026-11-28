import { amortisation, emiMinor, loanStatus, type LoanTerms } from '../loans';

// ₹60,000 over 6 months at 18% a year (a Slice-style credit line).
const loan: LoanTerms = { principalMinor: 6000000, annualRateBp: 1800, tenureMonths: 6, firstEmiDate: '2026-12-05' };
const regular = emiMinor(loan.principalMinor, loan.annualRateBp, loan.tenureMonths);

describe('loan instalments the user changed', () => {
  it('without changes, every instalment is the regular EMI and the loan ends on time', () => {
    const rows = amortisation(loan);
    expect(rows).toHaveLength(6);
    expect(rows.slice(0, 5).every((r) => r.emiMinor === regular)).toBe(true);
    expect(rows.at(-1)!.balanceAfterMinor).toBe(0);
  });

  it('a larger month pays the loan off sooner and lowers the total interest', () => {
    const base = loanStatus(loan, '2026-11-28');
    const rows = amortisation({ ...loan, emiOverrides: { 2: 3000000 } });
    expect(rows[1].emiMinor).toBe(3000000);
    expect(rows.at(-1)!.balanceAfterMinor).toBe(0);
    expect(rows.length).toBeLessThan(6);
    expect(rows.reduce((s, r) => s + r.interestMinor, 0)).toBeLessThan(base.totalInterestMinor);
  });

  it('a smaller month leaves more to pay, which the last instalment clears', () => {
    const rows = amortisation({ ...loan, emiOverrides: { 1: 500000 } });
    expect(rows).toHaveLength(6);
    expect(rows[0].emiMinor).toBe(500000);
    expect(rows.at(-1)!.emiMinor).toBeGreaterThan(regular);
    expect(rows.at(-1)!.balanceAfterMinor).toBe(0);
  });

  it('when the last instalment is changed too, extra months finish the loan', () => {
    const rows = amortisation({ ...loan, emiOverrides: { 6: 100000 } });
    expect(rows.length).toBe(7);
    expect(rows[5].emiMinor).toBe(100000);
    expect(rows.at(-1)).toMatchObject({ date: '2027-06-05', balanceAfterMinor: 0 });
  });

  it('a month below the interest adds the shortfall to what is owed', () => {
    const rows = amortisation({ ...loan, emiOverrides: { 1: 0 } });
    expect(rows[0].emiMinor).toBe(0);
    expect(rows[0].balanceAfterMinor).toBe(loan.principalMinor + rows[0].interestMinor);
    expect(rows.at(-1)!.balanceAfterMinor).toBe(0);
  });

  it('status keeps the regular EMI and follows the changed schedule', () => {
    const s = loanStatus({ ...loan, emiOverrides: { 1: 3000000 } }, '2026-12-10');
    expect(s.emiMinor).toBe(regular);
    expect(s.paidInstallments).toBe(1);
    expect(s.outstandingPrincipalMinor).toBe(amortisation({ ...loan, emiOverrides: { 1: 3000000 } })[0].balanceAfterMinor);
  });
});
