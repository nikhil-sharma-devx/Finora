import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';

/**
 * Quiet hours: no reminders between, say, 10 pm and 8 am. A reminder that would arrive inside the window is
 * moved to the moment it ends. Times are minutes after midnight, local time. The daily summary keeps the
 * time the user picked for it.
 */
export interface QuietHours {
  enabled: boolean;
  startMin: number;
  endMin: number;
}

export const QUIET_HOURS_KEY = 'quiet_hours';
export const DEFAULT_QUIET_HOURS: QuietHours = { enabled: false, startMin: 22 * 60, endMin: 8 * 60 };

// Kept in memory so alerts shown immediately (no database at hand) can respect it too.
let current: QuietHours = DEFAULT_QUIET_HOURS;

export function parseQuietHours(raw: string | null): QuietHours {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<QuietHours>) : {};
    const ok = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 24 * 60;
    return {
      enabled: v.enabled === true,
      startMin: ok(v.startMin) ? v.startMin : DEFAULT_QUIET_HOURS.startMin,
      endMin: ok(v.endMin) ? v.endMin : DEFAULT_QUIET_HOURS.endMin,
    };
  } catch {
    return DEFAULT_QUIET_HOURS;
  }
}

export async function loadQuietHours(db: SQLiteDatabase): Promise<QuietHours> {
  current = parseQuietHours(await getSetting(db, QUIET_HOURS_KEY));
  return current;
}

export async function saveQuietHours(db: SQLiteDatabase, quiet: QuietHours): Promise<void> {
  await setSetting(db, QUIET_HOURS_KEY, JSON.stringify(quiet));
  current = quiet;
}

export function currentQuietHours(): QuietHours {
  return current;
}

const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

export function isQuiet(date: Date, q: QuietHours): boolean {
  if (!q.enabled || q.startMin === q.endMin) return false;
  const m = minutesOf(date);
  return q.startMin < q.endMin ? m >= q.startMin && m < q.endMin : m >= q.startMin || m < q.endMin;
}

/** `date`, or the end of the quiet window it falls in. */
export function outOfQuietHours(date: Date, q: QuietHours = current): Date {
  if (!isQuiet(date, q)) return date;
  const end = new Date(date);
  end.setHours(Math.floor(q.endMin / 60), q.endMin % 60, 0, 0);
  if (end <= date) end.setDate(end.getDate() + 1);
  return end;
}

/** "10:00 pm" */
export function formatClock(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  const suffix = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
