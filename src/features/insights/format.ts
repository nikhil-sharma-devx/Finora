import { useCallback } from 'react';

import { currencySymbol, type CurrencyCode } from '@/domain/money';
import { MASKED_AMOUNT, usePrivacy } from '@/features/privacy/privacy';

function trim(n: number): string {
  return n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, '');
}

/**
 * Short amounts for tight spaces such as calendar cells and chart labels:
 * 950 -> "950", 12,400 -> "12.4k", and for rupees 2,50,000 -> "2.5L", 1,20,00,000 -> "1.2Cr".
 * No currency symbol unless `symbol` is set; no paise.
 */
export function compactMinor(minor: number, currency: CurrencyCode, symbol = false): string {
  const sign = minor < 0 ? '−' : '';
  const major = Math.abs(minor) / 100;
  let text: string;
  if (currency === 'INR' && major >= 1e7) text = `${trim(major / 1e7)}Cr`;
  else if (currency === 'INR' && major >= 1e5) text = `${trim(major / 1e5)}L`;
  else if (currency !== 'INR' && major >= 1e6) text = `${trim(major / 1e6)}M`;
  else if (major >= 1e3) text = `${trim(major / 1e3)}k`;
  else text = String(Math.round(major));
  return `${sign}${symbol ? currencySymbol(currency) : ''}${text}`;
}

/** compactMinor that respects privacy mode. */
export function useCompactMoney(): (minor: number, currency: CurrencyCode, symbol?: boolean) => string {
  const { hidden } = usePrivacy();
  return useCallback((minor: number, currency: CurrencyCode, symbol = false) => (hidden ? MASKED_AMOUNT.slice(0, 2) : compactMinor(minor, currency, symbol)), [hidden]);
}

/** "−₹1,234.00" style signed amounts, through a privacy-aware formatter. */
export function signed(format: (minor: number) => string, minor: number): string {
  return `${minor < 0 ? '−' : ''}${format(Math.abs(minor))}`;
}
