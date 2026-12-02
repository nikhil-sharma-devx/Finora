import { buildInsights, countNoSpendDays, monthEndForecast } from '../insights';
import { amortisation, emiMinor, estimateCardInterestMinor, loanStatus } from '../loans';
import { extractTags, merchantKey } from '../merchant';
import { monthlyEquivalentMinor, nextOccurrenceOnOrAfter, occurrence, occurrencesBetween } from '../recurrence';

describe('recurrence', () => {
  it('keeps the anchor day, clamping short months and recovering after', () => {
    expect([0, 1, 2, 3].map((n) => occurrence('2026-01-31', 'monthly', n))).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(occurrence('2026-11-15', 'monthly', 2)).toBe('2027-01-15');
    expect(occurrence('2026-11-28', 'weekly', 1)).toBe('2026-12-05');
    expect(occurrence('2026-01-10', 'quarterly', 4)).toBe('2027-01-10');
    expect(occurrence('2028-02-29', 'yearly', 1)).toBe('2029-02-28');
  });

  it('lists occurrences in a window and respects an end date', () => {
    expect(occurrencesBetween('2026-09-05', 'monthly', '2026-10-01', '2026-12-31')).toEqual(['2026-10-05', '2026-11-05', '2026-12-05']);
    expect(occurrencesBetween('2026-09-05', 'monthly', '2026-10-01', '2026-12-31', '2026-11-05')).toEqual(['2026-10-05', '2026-11-05']);
    expect(nextOccurrenceOnOrAfter('2026-09-05', 'monthly', '2026-11-06')).toBe('2026-12-05');
    expect(nextOccurrenceOnOrAfter('2026-09-05', 'monthly', '2026-11-06', '2026-11-30')).toBeNull();
  });

  it('steps a daily schedule one day at a time', () => {
    expect([0, 1, 2].map((n) => occurrence('2026-02-27', 'daily', n))).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
    expect(monthlyEquivalentMinor(1000, 'daily')).toBe(30417); // ₹10 a day ≈ ₹304 a month
  });

  it('converts to a monthly equivalent', () => {
    expect(monthlyEquivalentMinor(120000, 'yearly')).toBe(10000);
    expect(monthlyEquivalentMinor(30000, 'quarterly')).toBe(10000);
    expect(monthlyEquivalentMinor(1200, 'weekly')).toBe(5200);
  });
});

describe('merchantKey', () => {
  it.each([
    ['UPI/DR/412345678901/SWIGGY/YESB/swiggy@ybl/Payment', 'swiggy'],
    ['UPI-ZOMATO LTD-zomato.order@hdfcbank-HDFC0000001-412300001111', 'zomato'],
    ['POS 4321XXXX AMAZON PAY INDIA BANGALORE', 'amazon'],
    ['Zomato order', 'zomato'],
    ['NEFT/HDFC/SALARY ACME PVT LTD', 'salary'],
    ['12345 6789', null],
    // People and small shops: their UPI ID keeps them apart.
    ['UPI/DR/412345678901/RAMESH KUMAR/SBIN/9876543210@ybl/UPI', '9876543210@ybl'],
    ['UPI/DR/412345678902/SURESH/PYTM/paytmqr2810050501@paytm/Payment', 'paytmqr2810050501@paytm'],
    ['TO TRANSFER-UPI/DR/412345678903/RAMESH KUMAR/SBIN/UPI', 'ramesh kumar'],
    ['UPI/DR/412345678904/BHARAT PETROLEUM/HDFC/UPI', 'bharat petroleum'],
    ['UPI/DR/412345678905/RAMESH SINGH/ICIC/UPI', 'ramesh singh'],
  ])('%s -> %s', (text, key) => {
    expect(merchantKey(text)).toBe(key);
  });
});

describe('extractTags', () => {
  it('finds unique lowercase hashtags', () => {
    expect(extractTags('Dinner #Goa-trip with #friends #goa-trip')).toEqual(['goa-trip', 'friends']);
    expect(extractTags('LIC premium #80C')).toEqual(['80c']);
    expect(extractTags('no tags here # not')).toEqual([]);
  });
});

describe('loans', () => {
  it('computes the standard EMI', () => {
    // ₹10,00,000 at 10% for 5 years -> ₹21,247 (standard reducing-balance EMI)
    expect(Math.round(emiMinor(100000000, 1000, 60) / 100)).toBe(21247);
    expect(emiMinor(120000, 0, 12)).toBe(10000);
  });

  it('builds a schedule that fully repays the principal', () => {
    const rows = amortisation({ principalMinor: 100000000, annualRateBp: 1000, tenureMonths: 60, firstEmiDate: '2026-01-05' });
    expect(rows).toHaveLength(60);
    expect(rows.at(-1)!.balanceAfterMinor).toBe(0);
    expect(rows.reduce((s, r) => s + r.principalMinor, 0)).toBe(100000000);
    expect(rows[0].interestMinor).toBe(833333);
  });

  it('reports where the loan stands today', () => {
    const status = loanStatus({ principalMinor: 100000000, annualRateBp: 1000, tenureMonths: 60, firstEmiDate: '2026-01-05' }, '2026-11-28');
    expect(status.paidInstallments).toBe(11);
    expect(status.remainingInstallments).toBe(49);
    expect(status.nextEmiDate).toBe('2026-12-05');
    expect(status.endDate).toBe('2030-12-05');
    expect(status.outstandingPrincipalMinor).toBeLessThan(100000000);
    expect(status.outstandingPrincipalMinor).toBeGreaterThan(80000000);
  });

  it('estimates card interest on an unpaid balance', () => {
    expect(estimateCardInterestMinor(1000000)).toBe(35000);
    expect(estimateCardInterestMinor(-5)).toBe(0);
  });
});

describe('insights', () => {
  const base = { dayOfMonth: 15, daysInMonth: 30, noSpendDays: 0 };
  it('flags a category running well above its usual pace, and one well below', () => {
    const insights = buildInsights({
      ...base,
      thisMonth: [
        { categoryId: 'food', totalMinor: 900000 }, // usual 1,000,000 a month -> 500,000 by mid-month
        { categoryId: 'travel', totalMinor: 100000 }, // usual 600,000 -> 300,000 by mid-month
      ],
      previousMonths: [[{ categoryId: 'food', totalMinor: 1000000 }, { categoryId: 'travel', totalMinor: 600000 }]],
      spentMinor: 1000000,
      previousTotalsMinor: [1600000],
    });
    expect(insights.find((i) => i.kind === 'spike')).toMatchObject({ categoryId: 'food', percent: 80 });
    expect(insights.find((i) => i.kind === 'drop')).toMatchObject({ categoryId: 'travel', percent: 67 });
  });

  it('ignores small changes, and reports the top category and no-spend days', () => {
    const insights = buildInsights({
      ...base,
      noSpendDays: 4,
      thisMonth: [{ categoryId: 'food', totalMinor: 52000 }],
      previousMonths: [[{ categoryId: 'food', totalMinor: 100000 }]],
      spentMinor: 52000,
      previousTotalsMinor: [100000],
    });
    expect(insights.map((i) => i.kind)).toEqual(['top_category', 'no_spend_days']);
  });

  it('counts no-spend days and forecasts month end', () => {
    expect(countNoSpendDays(['2026-11-02', '2026-11-02', '2026-11-04'], '2026-11-01', '2026-11-05')).toBe(3);
    expect(monthEndForecast({ liquidMinor: 1000, upcomingIncomeMinor: 500, upcomingSpendMinor: 300, cardDuesMinor: 200 })).toBe(1000);
  });
});
