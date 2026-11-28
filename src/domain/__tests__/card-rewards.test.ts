import { bestCardToday, comfortPct, rewardStatus, type CardSettings } from '../card-rewards';

const base: CardSettings = {
  accountId: 'sbi',
  comfortLimitPct: null,
  rewardPoints: 1000,
  rewardPointsAsOf: '2026-11-01',
  earnRateX100: 100, // 1 point per ₹100
  pointValueX100: 2500, // 25 paise a point
  expiringPoints: 200,
  pointsExpireOn: '2026-12-31',
};

describe('reward points', () => {
  it('adds points estimated from spending since the entered balance, and values them', () => {
    const s = rewardStatus(base, 1234500, '2026-11-29'); // ₹12,345 spent since
    expect(s).toEqual({ points: 1123, estimatedPoints: 123, valueMinor: 28075, expiring: { points: 200, on: '2026-12-31', days: 32 } });
  });

  it('shows nothing until a balance is entered, and drops expired warnings', () => {
    expect(rewardStatus({ ...base, rewardPoints: null }, 0, '2026-11-29')).toBeNull();
    expect(rewardStatus(base, 0, '2027-01-01')?.expiring).toBeNull();
  });
});

describe('which card to use today', () => {
  const card = (id: string, statementDay: number, dueDay: number, owedMinor = 0, creditLimitMinor: number | null = 10000000) => ({
    id,
    statementDay,
    dueDay,
    owedMinor,
    creditLimitMinor,
    comfortPct: 30,
  });

  it('picks the card whose statement was just generated: the longest interest-free period', () => {
    const today = '2026-11-29';
    const [best, next] = bestCardToday([card('hdfc', 5, 25), card('sbi', 28, 17)], today);
    // SBI: statement 28 Dec, due 17 Jan = 49 days. HDFC: statement 5 Dec, due 25 Dec = 26 days.
    expect(best).toMatchObject({ accountId: 'sbi', interestFreeDays: 49, dueDate: '2027-01-17' });
    expect(next).toMatchObject({ accountId: 'hdfc', interestFreeDays: 26 });
  });

  it('a purchase on the statement day goes on that day’s bill', () => {
    expect(bestCardToday([card('sbi', 29, 18)], '2026-11-29')[0]).toMatchObject({ dueDate: '2026-12-18', interestFreeDays: 19 });
  });

  it('cards already past the comfort limit go last', () => {
    const order = bestCardToday([card('sbi', 28, 17, 3500000), card('hdfc', 5, 25)], '2026-11-29').map((c) => c.accountId);
    expect(order).toEqual(['hdfc', 'sbi']); // SBI: 35,000 owed of a 30,000 comfort line
  });

  it('uses 30% when the user has not set a comfort limit', () => {
    expect(comfortPct(undefined)).toBe(30);
    expect(comfortPct({ comfortLimitPct: 50 })).toBe(50);
  });
});
