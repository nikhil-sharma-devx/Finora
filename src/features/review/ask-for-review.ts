import type { SQLiteDatabase } from 'expo-sqlite';
import * as StoreReview from 'expo-store-review';

import { getSetting, setSetting } from '@/db/repository';

const FIRST_OPEN_KEY = 'first_open_at';
const ASKED_KEY = 'review_asked';
const MIN_TRANSACTIONS = 15;
const MIN_DAYS = 3;

/** Records the first launch, for deciding when it's fair to ask for a review. */
export async function recordFirstOpen(db: SQLiteDatabase): Promise<void> {
  if (!(await getSetting(db, FIRST_OPEN_KEY))) await setSetting(db, FIRST_OPEN_KEY, new Date().toISOString());
}

/**
 * Shows the Play Store rating prompt once, after a good moment (saving a
 * transaction) and only for people who have used Finora for a few days.
 * The system decides whether the prompt actually appears. Never throws.
 */
export async function maybeAskForReview(db: SQLiteDatabase): Promise<void> {
  try {
    if (await getSetting(db, ASKED_KEY)) return;
    const firstOpen = await getSetting(db, FIRST_OPEN_KEY);
    if (!firstOpen || Date.now() - Date.parse(firstOpen) < MIN_DAYS * 86_400_000) return;
    const count = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM transactions WHERE deleted_at IS NULL`);
    if ((count?.n ?? 0) < MIN_TRANSACTIONS) return;
    if (!(await StoreReview.isAvailableAsync())) return;
    await setSetting(db, ASKED_KEY, new Date().toISOString());
    await StoreReview.requestReview();
  } catch (e) {
    console.warn('Review prompt failed', e);
  }
}
