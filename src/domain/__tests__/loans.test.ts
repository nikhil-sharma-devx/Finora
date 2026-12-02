import { amortisation, loanStatus } from '../loans';

describe('loan processing fee', () => {
  const terms = { principalMinor: 1799000, annualRateBp: 0, tenureMonths: 9, firstEmiDate: '2026-12-05' as const };

  it('adds the fee to the first EMI only, so the total is principal + fee', () => {
    const rows = amortisation({ ...terms, processingFeeMinor: 19500, processingFeeMode: 'first' });
    expect(rows[0].feeMinor).toBe(19500);
    expect(rows[0].emiMinor).toBe(199889 + 19500);
    expect(rows[1].emiMinor).toBe(199889);
    expect(rows.reduce((s, r) => s + r.emiMinor, 0)).toBe(1799000 + 19500);
  });

  it('spreads the fee exactly across the tenure', () => {
    const rows = amortisation({ ...terms, processingFeeMinor: 19500, processingFeeMode: 'spread' });
    expect(rows.reduce((s, r) => s + r.feeMinor, 0)).toBe(19500);
    expect(rows.reduce((s, r) => s + r.emiMinor, 0)).toBe(1799000 + 19500);
  });

  it('reports what the next EMI really costs', () => {
    const status = loanStatus({ ...terms, processingFeeMinor: 19500, processingFeeMode: 'first' }, '2026-12-01');
    expect(status.nextDueMinor).toBe(199889 + 19500);
    expect(status.emiMinor).toBe(199889);
    expect(status.totalFeeMinor).toBe(19500);
  });

  it('treats an amount the user set as the whole bill, fee included', () => {
    const rows = amortisation({ ...terms, processingFeeMinor: 19500, processingFeeMode: 'first', emiOverrides: { 1: 230000 } });
    expect(rows[0].emiMinor).toBe(230000);
    expect(rows[0].feeMinor).toBe(19500);
  });
});
