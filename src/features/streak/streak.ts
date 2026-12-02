/**
 * "Daily entry streak": consecutive days with at least one transaction logged.
 * Streaks are the single behavior that turns a tracker from "I'll log later"
 * into a daily habit. The counter persists in settings so a newly-logged
 * backdated transaction can repair a broken streak retroactively.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';
import { todayIso } from '@/domain/dates';

const CURRENT_KEY = 'streak_current';
const LONGEST_KEY = 'streak_longest';
const LAST_MILESTONE_KEY = 'streak_last_milestone';

/** Milestones that deserve a toast (and later a haptic) so the user sees the win. */
export const STREAK_MILESTONES = [3, 7, 14, 30, 60, 100, 180, 365] as const;

export interface Streak {
  /** Days in a row ending today (or yesterday if today has no entry yet). */
  current: number;
  /** All-time best, kept alongside so the UI can show "longest: 42" after a break. */
  longest: number;
  /** The highest milestone we've already celebrated — stops repeat toasts for the same day. */
  lastCelebrated: number;
}

/**
 * Computes the streak by walking backwards through the transactions table
 * one day at a time. Fast because transactions are indexed by occurredOn and
 * we stop at the first gap.
 */
export async function computeStreak(db: SQLiteDatabase): Promise<Streak> {
  const today = todayIso();
  const dates = await db.getAllAsync<{ day: string }>(
    `SELECT DISTINCT occurred_on AS day FROM transactions
       WHERE deleted_at IS NULL AND occurred_on <= ?
       ORDER BY occurred_on DESC
       LIMIT 400`,
    [today],
  );
  const have = new Set(dates.map((d) => d.day));

  let current = 0;
  const cursor = new Date(today + 'T00:00:00');
  // The streak counts today if logged, otherwise starts from yesterday — a
  // one-day grace so the number doesn't drop to zero before the day is over.
  if (!have.has(iso(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (have.has(iso(cursor))) {
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const [longestRaw, celebratedRaw] = await Promise.all([
    getSetting(db, LONGEST_KEY),
    getSetting(db, LAST_MILESTONE_KEY),
  ]);
  const longestSaved = Number(longestRaw ?? 0) || 0;
  const longest = Math.max(longestSaved, current);
  if (longest !== longestSaved) await setSetting(db, LONGEST_KEY, String(longest));
  await setSetting(db, CURRENT_KEY, String(current));

  return { current, longest, lastCelebrated: Number(celebratedRaw ?? 0) || 0 };
}

/**
 * Called after a transaction save. Returns the milestone the save just unlocked
 * (if any), so the caller can toast "7-day streak!". Idempotent per-day.
 */
export async function celebrateIfMilestone(db: SQLiteDatabase): Promise<number | null> {
  const streak = await computeStreak(db);
  const reached = [...STREAK_MILESTONES].reverse().find((m) => streak.current >= m) ?? 0;
  if (reached > streak.lastCelebrated) {
    await setSetting(db, LAST_MILESTONE_KEY, String(reached));
    return reached;
  }
  return null;
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
