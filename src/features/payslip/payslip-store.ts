import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';

import { EMPTY_PAYSLIP, type Payslip } from './payslip';

export const PAYSLIP_KEY = 'tool_payslip';

export interface SavedPayslip {
  payslip: Payslip;
  /** The yearly CTC the user typed, if any. */
  annualCtcMinor: number | null;
}

const isMinor = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function parseSavedPayslip(raw: string | null): SavedPayslip | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { payslip?: Partial<Payslip>; annualCtcMinor?: unknown };
    if (!parsed.payslip || typeof parsed.payslip !== 'object') return null;
    const payslip: Payslip = { ...EMPTY_PAYSLIP };
    for (const key of Object.keys(EMPTY_PAYSLIP) as (keyof Payslip)[]) {
      const value = parsed.payslip[key];
      if (key === 'declaredNetMinor') payslip.declaredNetMinor = isMinor(value) ? value : null;
      else if (isMinor(value)) payslip[key] = value;
    }
    return { payslip, annualCtcMinor: isMinor(parsed.annualCtcMinor) && parsed.annualCtcMinor > 0 ? parsed.annualCtcMinor : null };
  } catch {
    return null;
  }
}

export async function loadPayslip(db: SQLiteDatabase): Promise<SavedPayslip | null> {
  return parseSavedPayslip(await getSetting(db, PAYSLIP_KEY));
}

export async function savePayslip(db: SQLiteDatabase, saved: SavedPayslip): Promise<void> {
  await setSetting(db, PAYSLIP_KEY, JSON.stringify(saved));
}
