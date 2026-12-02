/**
 * Payslip decoder: reads the text of a salary slip (or a typed-in form), works out gross, deductions and
 * in-hand pay, explains every line in plain words, and points out things that look off. All amounts are one
 * month's, in minor units (paise).
 */

export interface Payslip {
  basicMinor: number;
  hraMinor: number;
  specialMinor: number;
  ltaMinor: number;
  bonusMinor: number;
  /** Any other earning not listed above. */
  otherEarningsMinor: number;
  pfEmployeeMinor: number;
  professionalTaxMinor: number;
  tdsMinor: number;
  /** Any other deduction (insurance, loan recovery, canteen). */
  otherDeductionsMinor: number;
  /** The employer's PF contribution: not paid to you, but part of your CTC. */
  pfEmployerMinor: number;
  /** The net pay printed on the slip, if any, to cross-check our sum. */
  declaredNetMinor: number | null;
}

export const EMPTY_PAYSLIP: Payslip = {
  basicMinor: 0,
  hraMinor: 0,
  specialMinor: 0,
  ltaMinor: 0,
  bonusMinor: 0,
  otherEarningsMinor: 0,
  pfEmployeeMinor: 0,
  professionalTaxMinor: 0,
  tdsMinor: 0,
  otherDeductionsMinor: 0,
  pfEmployerMinor: 0,
  declaredNetMinor: null,
};

// ---------------------------------------------------------------- reading pasted text

type Field = Exclude<keyof Payslip, 'declaredNetMinor'> | 'declaredNetMinor';

/** A number such as "25,000.00", "1,20,000" or "25000". */
const AMOUNT = String.raw`([0-9][0-9,]*(?:\.[0-9]{1,2})?)`;
/** Non-digit characters (":", "Rs.", "₹", runs of spaces) between a label and its amount, never crossing a line. */
const GAP = String.raw`[^0-9\n]{0,60}?`;

const LABELS: readonly { field: Field; label: string }[] = [
  // Employer PF first: its text contains "pf", which must not be read as the employee's.
  { field: 'pfEmployerMinor', label: String.raw`(?:employer(?:'s)?\s+(?:pf|epf|provident\s+fund)(?:\s+contribution)?|(?:pf|epf)\s+employer(?:\s+contribution)?|employer\s+contribution)` },
  { field: 'pfEmployeeMinor', label: String.raw`(?:employee(?:'s)?\s+(?:pf|epf|provident\s+fund)(?:\s+contribution)?|provident\s+fund|\bepf\b|\bpf\b)` },
  { field: 'professionalTaxMinor', label: String.raw`(?:professional\s+tax|prof\.?\s*tax|\bp\.?\s?tax\b|\bpt\b)` },
  { field: 'tdsMinor', label: String.raw`(?:\btds\b|income\s+tax|tax\s+deducted(?:\s+at\s+source)?)` },
  { field: 'declaredNetMinor', label: String.raw`(?:net\s+(?:pay|salary|payable|amount)|take[\s-]*home(?:\s+pay)?)` },
  { field: 'basicMinor', label: String.raw`(?:\bbasic(?:\s+(?:salary|pay|wages))?\b)` },
  { field: 'hraMinor', label: String.raw`(?:\bhra\b|house\s+rent\s+allowance)` },
  { field: 'ltaMinor', label: String.raw`(?:\blta\b|leave\s+travel(?:\s+allowance)?)` },
  { field: 'specialMinor', label: String.raw`(?:(?:special|other|flexi|flexible)\s+allowance|special\s+pay)` },
  { field: 'bonusMinor', label: String.raw`(?:\bbonus\b|incentive|variable\s+pay)` },
];

const toMinor = (raw: string): number | null => {
  const n = Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

export interface ParsedPayslip {
  payslip: Payslip;
  /** Which fields were found in the text, for "we read these" feedback. */
  found: Field[];
}

/** Reads amounts after known labels. Anything not found stays 0, for the user to fill in. */
export function parsePayslipText(text: string): ParsedPayslip {
  let remaining = text;
  const payslip: Payslip = { ...EMPTY_PAYSLIP };
  const found: Field[] = [];
  for (const { field, label } of LABELS) {
    const match = new RegExp(`${label}${GAP}${AMOUNT}`, 'i').exec(remaining);
    if (!match) continue;
    const minor = toMinor(match[match.length - 1]);
    if (minor === null) continue;
    if (field === 'declaredNetMinor') payslip.declaredNetMinor = minor;
    else payslip[field] = minor;
    found.push(field);
    // Blank out what was used, so a shorter label cannot claim the same text later ("PF" inside "Employer PF").
    remaining = remaining.slice(0, match.index) + ' '.repeat(match[0].length) + remaining.slice(match.index + match[0].length);
  }
  return { payslip, found };
}

// ---------------------------------------------------------------- working it out

export interface PayslipResult {
  grossMinor: number;
  deductionsMinor: number;
  /** Gross minus deductions: what lands in your bank. */
  inHandMinor: number;
  /** A month's cost to the company: gross plus the employer's PF. */
  monthlyCtcMinor: number;
  /** In-hand as a share of the CTC, 0-1. */
  inHandShareOfCtc: number;
  flags: PayslipFlag[];
}

export interface PayslipFlag {
  id: 'net-mismatch' | 'pf-rate' | 'low-basic' | 'high-hra' | 'no-basic';
  text: string;
}

export const grossOf = (p: Payslip): number =>
  p.basicMinor + p.hraMinor + p.specialMinor + p.ltaMinor + p.bonusMinor + p.otherEarningsMinor;

export const deductionsOf = (p: Payslip): number => p.pfEmployeeMinor + p.professionalTaxMinor + p.tdsMinor + p.otherDeductionsMinor;

const rupees = (minor: number) => `₹${Math.round(minor / 100).toLocaleString('en-IN')}`;

export function computePayslip(p: Payslip): PayslipResult {
  const grossMinor = grossOf(p);
  const deductionsMinor = deductionsOf(p);
  const inHandMinor = grossMinor - deductionsMinor;
  const monthlyCtcMinor = grossMinor + p.pfEmployerMinor;
  const flags: PayslipFlag[] = [];

  if (p.declaredNetMinor !== null && Math.abs(p.declaredNetMinor - inHandMinor) > 100) {
    flags.push({
      id: 'net-mismatch',
      text: `Your slip says net pay is ${rupees(p.declaredNetMinor)}, but the lines add up to ${rupees(inHandMinor)}. A line may be missing or misread.`,
    });
  }
  if (grossMinor > 0 && p.basicMinor === 0) {
    flags.push({ id: 'no-basic', text: 'No basic pay found. PF, HRA tax benefit and gratuity are all worked out from basic, so add it.' });
  }
  if (p.basicMinor > 0 && p.pfEmployeeMinor > 0) {
    const share = p.pfEmployeeMinor / p.basicMinor;
    // 12% of basic, or 12% of the ₹15,000 wage ceiling (₹1,800) when the employer caps it.
    const capped = Math.abs(p.pfEmployeeMinor - 180_000) <= 100;
    if (!capped && Math.abs(share - 0.12) > 0.01) {
      flags.push({
        id: 'pf-rate',
        text: `Your PF is ${(share * 100).toFixed(1)}% of basic. It is usually 12% (or a flat ₹1,800 when capped). Higher can be a voluntary PF top-up.`,
      });
    }
  }
  if (grossMinor > 0 && p.basicMinor > 0 && p.basicMinor / grossMinor < 0.3) {
    flags.push({
      id: 'low-basic',
      text: `Basic is only ${Math.round((p.basicMinor / grossMinor) * 100)}% of your gross. A low basic means a lower PF and gratuity, so more in hand now but less saved for later.`,
    });
  }
  if (p.basicMinor > 0 && p.hraMinor / p.basicMinor > 0.5) {
    flags.push({ id: 'high-hra', text: 'HRA is more than half of basic. Check that your rent receipts support it if you claim HRA exemption (old tax regime).' });
  }

  return {
    grossMinor,
    deductionsMinor,
    inHandMinor,
    monthlyCtcMinor,
    inHandShareOfCtc: monthlyCtcMinor > 0 ? inHandMinor / monthlyCtcMinor : 0,
    flags,
  };
}

/** Annual CTC the user typed, or an estimate from this slip: (gross - one-time bonus) x 12 + bonus + employer PF x 12. */
export function annualCtcMinor(p: Payslip, typedAnnualCtcMinor: number | null): number {
  if (typedAnnualCtcMinor !== null && typedAnnualCtcMinor > 0) return typedAnnualCtcMinor;
  return (grossOf(p) - p.bonusMinor) * 12 + p.bonusMinor + p.pfEmployerMinor * 12;
}

// ---------------------------------------------------------------- plain-words explanations

export interface LineInfo {
  key: Exclude<keyof Payslip, 'declaredNetMinor'>;
  label: string;
  side: 'earning' | 'deduction' | 'employer';
  /** What this line is, in simple words. */
  meaning: string;
}

export const LINE_INFO: readonly LineInfo[] = [
  { key: 'basicMinor', label: 'Basic', side: 'earning', meaning: 'The core of your salary. PF, gratuity and HRA are worked out from it.' },
  { key: 'hraMinor', label: 'HRA', side: 'earning', meaning: 'House rent allowance: part of your salary meant for rent. It can lower your tax if you pay rent (old regime only).' },
  { key: 'specialMinor', label: 'Special / other allowance', side: 'earning', meaning: 'The balancing part of your salary. Fully taxable.' },
  { key: 'ltaMinor', label: 'LTA', side: 'earning', meaning: 'Leave travel allowance: for trips within India. Tax-free only if you claim it with bills (old regime).' },
  { key: 'bonusMinor', label: 'Bonus / incentive', side: 'earning', meaning: 'Extra pay on top of salary. Taxed like salary, and it may not come every month.' },
  { key: 'otherEarningsMinor', label: 'Other earnings', side: 'earning', meaning: 'Anything else paid to you this month.' },
  { key: 'pfEmployeeMinor', label: 'PF (your share)', side: 'deduction', meaning: 'Provident fund: money cut from your salary and saved for retirement. It is yours, with interest, but locked until you leave or retire.' },
  { key: 'professionalTaxMinor', label: 'Professional tax', side: 'deduction', meaning: 'A small state tax on salaried people (up to ₹2,500 a year). Some states, such as Delhi, do not charge it.' },
  { key: 'tdsMinor', label: 'TDS (income tax)', side: 'deduction', meaning: 'Income tax your employer deducts and pays to the government for you, based on your yearly estimate.' },
  { key: 'otherDeductionsMinor', label: 'Other deductions', side: 'deduction', meaning: 'Insurance, loan recovery, canteen or anything else cut from your pay.' },
  { key: 'pfEmployerMinor', label: 'PF (employer share)', side: 'employer', meaning: 'Your employer adds this to your PF. You do not get it in hand, but it is part of your CTC.' },
];
