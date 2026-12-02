import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';

import { parseSplit, type RaiseSplit } from './appraisal';
import { parseIdList } from './emergency-fund';
import { parseAnswers, type InsuranceAnswers } from './insurance';
import { DEFAULT_RETURN_PCT, isValidAge } from './sip';

export const KEYS = {
  emergencyAccounts: 'tool_emergency_accounts',
  age: 'tool_user_age',
  insurance: 'tool_insurance_checklist',
  sip: 'tool_sip_settings',
  split: 'tool_appraisal_split',
  appraisalReminder: 'tool_appraisal_reminder',
} as const;

export interface SipSettings {
  monthlyMinor: number | null;
  returnPct: number;
}

export function parseSipSettings(raw: string | null): SipSettings {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<SipSettings>) : {};
    const monthly = typeof v.monthlyMinor === 'number' && Number.isFinite(v.monthlyMinor) && v.monthlyMinor > 0 ? Math.round(v.monthlyMinor) : null;
    const pct = typeof v.returnPct === 'number' && v.returnPct >= 0 && v.returnPct <= 50 ? v.returnPct : DEFAULT_RETURN_PCT;
    return { monthlyMinor: monthly, returnPct: pct };
  } catch {
    return { monthlyMinor: null, returnPct: DEFAULT_RETURN_PCT };
  }
}

export interface WealthSettings {
  emergencyAccountIds: string[];
  age: number | null;
  insurance: InsuranceAnswers;
  sip: SipSettings;
  split: RaiseSplit;
  appraisalReminderOn: boolean;
}

export async function loadWealthSettings(db: SQLiteDatabase): Promise<WealthSettings> {
  const [emergency, age, insurance, sip, split, reminder] = await Promise.all(Object.values(KEYS).map((key) => getSetting(db, key)));
  const parsedAge = Number(age);
  return {
    emergencyAccountIds: parseIdList(emergency),
    age: isValidAge(parsedAge) ? parsedAge : null,
    insurance: parseAnswers(insurance),
    sip: parseSipSettings(sip),
    split: parseSplit(split),
    appraisalReminderOn: reminder === '1',
  };
}

export async function saveEmergencyAccounts(db: SQLiteDatabase, ids: readonly string[]): Promise<void> {
  await setSetting(db, KEYS.emergencyAccounts, JSON.stringify(ids));
}

export async function saveAge(db: SQLiteDatabase, age: number): Promise<void> {
  if (!isValidAge(age)) throw new Error('Enter an age between 18 and 70.');
  await setSetting(db, KEYS.age, String(age));
}

export async function saveInsurance(db: SQLiteDatabase, answers: InsuranceAnswers): Promise<void> {
  await setSetting(db, KEYS.insurance, JSON.stringify(answers));
}

export async function saveSipSettings(db: SQLiteDatabase, sip: SipSettings): Promise<void> {
  await setSetting(db, KEYS.sip, JSON.stringify(sip));
}

export async function saveSplit(db: SQLiteDatabase, split: RaiseSplit): Promise<void> {
  await setSetting(db, KEYS.split, JSON.stringify(split));
}
