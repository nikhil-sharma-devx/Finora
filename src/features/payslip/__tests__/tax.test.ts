import { estimateAnnualTax, financialYear, monthsElapsedInFy, newRegimeTax, tdsPreview } from '../tax';

const lakh = (n: number) => n * 1_00_00_000;

describe('newRegimeTax', () => {
  it('is zero up to ₹12 lakh taxable (87A rebate)', () => {
    expect(newRegimeTax(lakh(4)).totalMinor).toBe(0);
    expect(newRegimeTax(lakh(12)).totalMinor).toBe(0);
  });

  it('gives marginal relief just above ₹12 lakh', () => {
    // Slab tax on 12.1 lakh is 61,500 but only ₹10,000 is above the limit.
    expect(newRegimeTax(lakh(12) + 10_000_00).taxMinor).toBe(10_000_00);
  });

  it('applies the slabs above the relief zone', () => {
    // 16 lakh: 4-8L 5% = 20,000; 8-12L 10% = 40,000; 12-16L 15% = 60,000 -> 1,20,000 (+4% cess).
    const r = newRegimeTax(lakh(16));
    expect(r.taxMinor).toBe(120_000_00);
    expect(r.cessMinor).toBe(4_800_00);
    expect(r.totalMinor).toBe(124_800_00);
    // 30 lakh: 20,000 + 40,000 + 60,000 + 80,000 (16-20L 20%) + 1,00,000 (20-24L 25%) + 1,80,000 (24-30L 30%).
    expect(newRegimeTax(lakh(30)).taxMinor).toBe(480_000_00);
  });

  it('never goes negative', () => {
    expect(newRegimeTax(-5).totalMinor).toBe(0);
  });
});

describe('estimateAnnualTax', () => {
  it('subtracts the ₹75,000 standard deduction and treats a bonus as one-time', () => {
    const e = estimateAnnualTax(lakh(1), lakh(0));
    expect(e.grossAnnualMinor).toBe(lakh(12));
    expect(e.taxableMinor).toBe(lakh(12) - 75_000_00);
    expect(e.totalTaxMinor).toBe(0);
    const withBonus = estimateAnnualTax(lakh(1.5), lakh(0.5));
    expect(withBonus.grossAnnualMinor).toBe(lakh(1) * 12 + lakh(0.5));
  });

  it('charges tax on a higher salary', () => {
    expect(estimateAnnualTax(lakh(2), 0).totalTaxMinor).toBeGreaterThan(0);
  });
});

describe('financial year', () => {
  it('runs April to March', () => {
    expect(financialYear('2026-12-01')).toEqual({ start: '2026-04-01', end: '2027-03-31', label: 'FY 2026-27' });
    expect(financialYear('2027-02-10').label).toBe('FY 2026-27');
    expect(financialYear('2026-04-01').label).toBe('FY 2026-27');
    expect(financialYear('2026-03-31').label).toBe('FY 2025-26');
  });

  it('counts salary months from April', () => {
    expect(monthsElapsedInFy('2026-04-15')).toBe(1);
    expect(monthsElapsedInFy('2026-12-01')).toBe(9);
    expect(monthsElapsedInFy('2027-03-31')).toBe(12);
    expect(monthsElapsedInFy('2027-01-05')).toBe(10);
  });
});

describe('tdsPreview', () => {
  it('projects TDS so far and the likely refund or payable', () => {
    // ₹2 lakh/month: taxable 23.25 lakh -> tax > 0. TDS 10,000/month is far too low -> payable.
    const low = tdsPreview(lakh(2), 0, 10_000_00, '2026-12-01');
    expect(low.fyLabel).toBe('FY 2026-27');
    expect(low.monthsElapsed).toBe(9);
    expect(low.deductedSoFarMinor).toBe(90_000_00);
    expect(low.projectedYearMinor).toBe(120_000_00);
    expect(low.refundMinor).toBeLessThan(0);
    // Deducting 1 lakh a month overshoots -> refund.
    expect(tdsPreview(lakh(2), 0, lakh(1), '2026-12-01').refundMinor).toBeGreaterThan(0);
  });
});
