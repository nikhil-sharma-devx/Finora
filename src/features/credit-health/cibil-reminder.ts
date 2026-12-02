import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { getSetting, setSetting } from '@/db/repository';
import { BUDGET_CHANNEL_ID, ensureNotificationPermission } from '@/features/notifications/notifications';
import { loadQuietHours, isQuiet, type QuietHours } from '@/features/notifications/quiet-hours';

import { CIBIL_REMINDER_DAY } from './cibil';

export const CIBIL_REMINDER_KEY = 'tool_cibil_reminder';
const ID = 'tool-cibil-check';
/** Late morning, a calm moment to check a score. */
const PREFERRED_MIN = 11 * 60;

/** The reminder time: late morning, moved to when quiet hours end if that is a quiet time. */
export function reminderMinute(quiet: QuietHours): number {
  const at = new Date();
  at.setHours(Math.floor(PREFERRED_MIN / 60), PREFERRED_MIN % 60, 0, 0);
  return isQuiet(at, quiet) ? quiet.endMin : PREFERRED_MIN;
}

export async function isCibilReminderOn(db: SQLiteDatabase): Promise<boolean> {
  return (await getSetting(db, CIBIL_REMINDER_KEY)) === '1';
}

/** Turns the monthly reminder on or off. Returns false when it could not be turned on (notifications not allowed). */
export async function setCibilReminder(db: SQLiteDatabase, enabled: boolean): Promise<boolean> {
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  if (!enabled) {
    await setSetting(db, CIBIL_REMINDER_KEY, '0');
    return true;
  }
  if (!(await ensureNotificationPermission())) {
    await setSetting(db, CIBIL_REMINDER_KEY, '0');
    return false;
  }
  const minute = reminderMinute(await loadQuietHours(db));
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: 'Check your credit score',
      body: 'A quick monthly look at your CIBIL score keeps surprises away. Note it in Finora to see the trend.',
      data: { url: '/tools/credit-health' },
    },
    trigger: {
      type: SchedulableTriggerInputTypes.MONTHLY,
      day: CIBIL_REMINDER_DAY,
      hour: Math.floor(minute / 60),
      minute: minute % 60,
      ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}),
    },
  });
  await setSetting(db, CIBIL_REMINDER_KEY, '1');
  return true;
}
