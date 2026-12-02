import { makeMigratedDb } from '@/test-utils/sqlite';

import { listLoans, listRecurring, loanInstalmentAmounts, loanRuleId, saveLoan, setLoanInstalmentAmount, upcomingOccurrences } from '../planning-repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());

const TODAY = '2026-11-28';

describe('changing one month of a loan', () => {
  it('stores the amount, uses it in that month’s reminder, and can be reset', async () => {
    const db = await makeMigratedDb();
    // Slice-style: ₹60,000 over 6 months from 5 Dec.
    const id = await saveLoan(
      db,
      { name: 'Slice', lender: 'Slice', principalMinor: 6000000, annualRateBp: 1800, tenureMonths: 6, firstEmiDate: '2026-12-05', accountId: null, processingFeeMinor: 0, processingFeeMode: 'first' },
      TODAY,
    );
    const regular = (await listLoans(db, TODAY))[0].status.emiMinor;

    await setLoanInstalmentAmount(db, id, 2, 1500000, TODAY); // January's EMI is ₹15,000
    const loan = (await listLoans(db, TODAY))[0];
    expect(loan.emiOverrides).toEqual({ 2: 1500000 });

    const rule = (await listRecurring(db)).find((r) => r.id === loanRuleId(id))!;
    const amounts = await loanInstalmentAmounts(db, TODAY);
    const items = upcomingOccurrences([rule], TODAY, '2027-02-28', amounts);
    expect(items.map((i) => [i.date, i.amountMinor])).toEqual([
      ['2026-12-05', regular],
      ['2027-01-05', 1500000],
      ['2027-02-05', regular],
    ]);

    // Editing the loan's other details keeps the changed month.
    const { status: _s, id: _i, emiOverrides: _o, ...terms } = loan;
    await saveLoan(db, { ...terms, name: 'Slice credit' }, TODAY, id);
    expect((await listLoans(db, TODAY))[0].emiOverrides).toEqual({ 2: 1500000 });

    await setLoanInstalmentAmount(db, id, 2, null, TODAY);
    expect((await listLoans(db, TODAY))[0].emiOverrides).toEqual({});
  });
});
