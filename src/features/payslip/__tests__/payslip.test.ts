import { annualCtcMinor, computePayslip, EMPTY_PAYSLIP, parsePayslipText, type Payslip } from '../payslip';
import { parseSavedPayslip } from '../payslip-store';

const SLIP = `
ACME TECHNOLOGIES PVT LTD
Payslip for November 2026
Earnings                      Amount     Deductions            Amount
Basic Salary                  50,000.00  Provident Fund        6,000.00
House Rent Allowance          20,000.00  Professional Tax        200.00
Special Allowance             28,000.00  Income Tax (TDS)      7,500.00
LTA                            2,000.00
Employer PF Contribution       6,000.00
Gross Salary                 1,00,000.00
Net Pay                      86,300.00
`;

describe('parsePayslipText', () => {
  it('reads the common lines of a typical payslip', () => {
    const { payslip, found } = parsePayslipText(SLIP);
    expect(payslip.basicMinor).toBe(5_000_000);
    expect(payslip.hraMinor).toBe(2_000_000);
    expect(payslip.specialMinor).toBe(2_800_000);
    expect(payslip.ltaMinor).toBe(200_000);
    expect(payslip.pfEmployeeMinor).toBe(600_000);
    expect(payslip.pfEmployerMinor).toBe(600_000);
    expect(payslip.professionalTaxMinor).toBe(20_000);
    expect(payslip.tdsMinor).toBe(750_000);
    expect(payslip.declaredNetMinor).toBe(8_630_000);
    expect(found).toContain('basicMinor');
  });

  it('does not read the employer PF as the employee PF', () => {
    const { payslip } = parsePayslipText('Employer PF 1,800\nPF 1,500');
    expect(payslip.pfEmployerMinor).toBe(180_000);
    expect(payslip.pfEmployeeMinor).toBe(150_000);
  });

  it('understands lakh-style commas, rupee signs and colons', () => {
    const { payslip } = parsePayslipText('Basic: ₹1,20,000\nHRA : Rs. 48,000.50');
    expect(payslip.basicMinor).toBe(12_000_000);
    expect(payslip.hraMinor).toBe(4_800_050);
  });

  it('leaves unknown lines at zero and returns nothing for unrelated text', () => {
    const { payslip, found } = parsePayslipText('hello world');
    expect(payslip).toEqual(EMPTY_PAYSLIP);
    expect(found).toEqual([]);
  });
});

describe('computePayslip', () => {
  const slip: Payslip = {
    ...EMPTY_PAYSLIP,
    basicMinor: 5_000_000,
    hraMinor: 2_000_000,
    specialMinor: 2_800_000,
    ltaMinor: 200_000,
    pfEmployeeMinor: 600_000,
    professionalTaxMinor: 20_000,
    tdsMinor: 750_000,
    pfEmployerMinor: 600_000,
    declaredNetMinor: 8_630_000,
  };

  it('works out gross, deductions, in-hand and monthly CTC', () => {
    const r = computePayslip(slip);
    expect(r.grossMinor).toBe(10_000_000);
    expect(r.deductionsMinor).toBe(1_370_000);
    expect(r.inHandMinor).toBe(8_630_000);
    expect(r.monthlyCtcMinor).toBe(10_600_000);
    expect(r.inHandShareOfCtc).toBeCloseTo(0.814, 2);
    expect(r.flags).toEqual([]);
  });

  it('flags a net pay that does not match the lines', () => {
    const r = computePayslip({ ...slip, declaredNetMinor: 9_000_000 });
    expect(r.flags.map((f) => f.id)).toContain('net-mismatch');
  });

  it('flags an unusual PF rate but accepts 12% and the ₹1,800 cap', () => {
    expect(computePayslip({ ...slip, pfEmployeeMinor: 900_000, declaredNetMinor: null }).flags.map((f) => f.id)).toContain('pf-rate');
    expect(computePayslip({ ...slip, basicMinor: 3_000_000, pfEmployeeMinor: 180_000, declaredNetMinor: null }).flags.map((f) => f.id)).not.toContain('pf-rate');
  });

  it('flags a very low basic and a missing basic', () => {
    expect(computePayslip({ ...slip, basicMinor: 2_000_000, specialMinor: 5_800_000, declaredNetMinor: null }).flags.map((f) => f.id)).toContain('low-basic');
    expect(computePayslip({ ...slip, basicMinor: 0, declaredNetMinor: null }).flags.map((f) => f.id)).toContain('no-basic');
  });
});

describe('annualCtcMinor', () => {
  it('uses the typed CTC, else estimates from the slip with a one-time bonus counted once', () => {
    const slip: Payslip = { ...EMPTY_PAYSLIP, basicMinor: 5_000_000, bonusMinor: 1_000_000, pfEmployerMinor: 600_000 };
    expect(annualCtcMinor(slip, 150_000_000)).toBe(150_000_000);
    expect(annualCtcMinor(slip, null)).toBe((6_000_000 - 1_000_000) * 12 + 1_000_000 + 600_000 * 12);
  });
});

describe('parseSavedPayslip', () => {
  it('round-trips and rejects bad data', () => {
    const raw = JSON.stringify({ payslip: { basicMinor: 100, declaredNetMinor: 50 }, annualCtcMinor: 1200 });
    expect(parseSavedPayslip(raw)).toMatchObject({ payslip: { basicMinor: 100, declaredNetMinor: 50, hraMinor: 0 }, annualCtcMinor: 1200 });
    expect(parseSavedPayslip('nope')).toBeNull();
    expect(parseSavedPayslip(null)).toBeNull();
    expect(parseSavedPayslip(JSON.stringify({ payslip: { basicMinor: -5 } }))?.payslip.basicMinor).toBe(0);
  });
});
