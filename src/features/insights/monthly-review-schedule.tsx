import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import { useSQLiteContext } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { getSetting } from '@/db/repository';
import { currentPeriod, periodRange, shiftMonth } from '@/domain/dates';
import { BUDGET_CHANNEL_ID } from '@/features/notifications/notifications';
import { outOfQuietHours, loadQuietHours } from '@/features/notifications/quiet-hours';
import { useSettings } from '@/features/settings/settings-context';

export const MONTHLY_REVIEW_KEY = 'monthly_review';
const ID = 'monthly-review';

/** On by default; "0" turns it off. */
export async function isMonthlyReviewOn(db: SQLiteDatabase): Promise<boolean> {
  return (await getSetting(db, MONTHLY_REVIEW_KEY)) !== '0';
}

/** Schedules "Your November in review" for 10 am on the first day of the next money month. */
export async function scheduleMonthlyReview(db: SQLiteDatabase): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  if (!(await isMonthlyReviewOn(db))) return;
  const month = currentPeriod();
  const [y, m, d] = periodRange(shiftMonth(month, 1)).start.split('-').map(Number);
  const at = outOfQuietHours(new Date(y, m - 1, d, 10, 0, 0), await loadQuietHours(db));
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: 'Your month in review',
      body: 'Where your money went, what changed, and one tip for this month.',
      data: { url: `/monthly-review?month=${month}` },
    },
    trigger: { type: SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}) },
  });
}

/** Keeps the next review scheduled (and moves it when the month start day changes). Renders nothing. */
export function MonthlyReviewScheduler() {
  const db = useSQLiteContext();
  const { monthStartDay } = useSettings();
  useEffect(() => {
    scheduleMonthlyReview(db).catch((e) => console.warn('Could not schedule the monthly review', e));
  }, [db, monthStartDay]);
  return null;
}
