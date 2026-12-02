/**
 * Money is always stored as an integer number of minor units (paise, cents)
 * so that sums never suffer from floating-point drift.
 */

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD'] as const;
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export function isCurrencyCode(value: string): value is CurrencyCode {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

/**
 * Parses a user- or statement-supplied amount into minor units.
 * Accepts "1,234.50", "₹ 1,23,456", "Rs.250", "(250.00)", "-250", "+1,000".
 * Returns null for anything that is not a number. The sign is preserved.
 */
export function parseAmountToMinor(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input * 100) : null;
  }

  let text = input.trim();
  if (text === '') return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }

  text = text.replace(/₹|inr|rs\.?/gi, '').replace(/[,\s]/g, '');
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }

  const match = /^(\d+)(?:\.(\d{0,2})\d*)?$/.exec(text) ?? /^\.(\d{1,2})$/.exec(text);
  if (!match) return null;

  let whole: string;
  let fraction: string;
  if (text.startsWith('.')) {
    whole = '0';
    fraction = match[1];
  } else {
    whole = match[1];
    fraction = match[2] ?? '';
  }

  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor)) return null;
  return negative ? -minor : minor;
}

const formatterCache = new Map<CurrencyCode, Intl.NumberFormat>();

export function formatMinor(minor: number, currency: CurrencyCode): string {
  let formatter = formatterCache.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    formatterCache.set(currency, formatter);
  }
  return formatter.format(minor / 100);
}

/** Plain "1234.50" form, used for editing and CSV export. */
export function minorToPlain(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const SYMBOLS: Record<CurrencyCode, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'AED',
  SGD: 'S$',
  CAD: 'C$',
  AUD: 'A$',
};

export function currencySymbol(currency: CurrencyCode): string {
  return SYMBOLS[currency];
}
