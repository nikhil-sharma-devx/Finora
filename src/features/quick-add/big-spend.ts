/**
 * "Big spend" means any single transaction above a user-set threshold (₹2,000
 * by default). We fire a stronger haptic on save so the body gets a second
 * signal — easy to tune out a save-sound, harder to tune out a thump in your
 * palm. The threshold lives in settings, so people with higher incomes can
 * raise it before the nudge becomes noise.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import * as Haptics from 'expo-haptics';

import { getSetting, setSetting } from '@/db/repository';

const BIG_SPEND_THRESHOLD_KEY = 'big_spend_threshold_minor';
/** ₹2,000, in minor units (paise). Chosen as a round "that was a meal with friends" number. */
export const DEFAULT_BIG_SPEND_THRESHOLD_MINOR = 2_000_00;

export async function getBigSpendThresholdMinor(db: SQLiteDatabase): Promise<number> {
  const raw = await getSetting(db, BIG_SPEND_THRESHOLD_KEY);
  const parsed = raw === null ? NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_BIG_SPEND_THRESHOLD_MINOR;
}

export async function setBigSpendThresholdMinor(db: SQLiteDatabase, minor: number): Promise<void> {
  if (!Number.isFinite(minor) || minor < 0) throw new Error('Big-spend threshold must be ≥ 0.');
  await setSetting(db, BIG_SPEND_THRESHOLD_KEY, String(Math.round(minor)));
}

/**
 * Light success tap for normal spends, a heavier double-pulse for anything
 * over the threshold. We never await the haptic — on some devices the vibration
 * can take a frame or two to schedule, and the save already landed.
 */
export function notifyAmountSaved(amountMinor: number, thresholdMinor: number): void {
  if (amountMinor >= thresholdMinor) {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    // Second pulse 180ms later makes it feel distinct from a plain confirm.
    setTimeout(() => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    }, 180);
  } else {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
}
