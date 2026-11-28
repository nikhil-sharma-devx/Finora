/** Privacy-mode settings, readable outside React (notifications, background tasks). */
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting } from '@/db/repository';

export const PRIVACY_SETTING_KEYS = {
  /** '1' while amounts are hidden (remembered between launches). */
  hidden: 'privacy_mode',
  /** '1' to hide amounts every time the app starts, whatever they were last time. */
  startHidden: 'privacy_start_hidden',
} as const;

/** Whether amounts are hidden at launch: always when "Start with amounts hidden" is on, otherwise as last left. */
export function initialHidden(saved: { hidden: string | null; startHidden: string | null }): boolean {
  return saved.startHidden === '1' || saved.hidden === '1';
}

/**
 * True when the user hides amounts now or at every launch, so notifications
 * (shown on the lock screen) leave amounts out.
 */
export async function isPrivacyModeOn(db: SQLiteDatabase): Promise<boolean> {
  const [hidden, startHidden] = await Promise.all([
    getSetting(db, PRIVACY_SETTING_KEYS.hidden),
    getSetting(db, PRIVACY_SETTING_KEYS.startHidden),
  ]);
  return initialHidden({ hidden, startHidden });
}
