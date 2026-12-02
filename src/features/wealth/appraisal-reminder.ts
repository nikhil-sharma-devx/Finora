import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { setSetting } from '@/db/repository';
import { BUDGET_CHANNEL_ID, ensureNotificationPermission } from '@/features/notifications/notifications';
import { isQuiet, loadQuietHours, type QuietHours } from '@/features/notifications/quiet-hours';

import { KEYS } from './wealth-settings';

const ID = 'tool-appraisal-plan';
/** The reminder time of day: 10 am, moved to when quiet hours end if that is a quiet time. */
const PREFERRED_MIN = 10 * 60;
/** 1 March; expo-notifications months start at 0. */
const MARCH = 2;

export function appraisalReminderMinute(quiet: QuietHours): number {
  const at = new Date();
  at.setHours(Math.floor(PREFERRED_MIN / 60), PREFERRED_MIN % 60, 0, 0);
  return isQuiet(at, quiet) ? quiet.endMin : PREFERRED_MIN;
}

/** Turns the yearly "plan your raise" reminder on or off. Returns false when notifications are not allowed. */
export async function setAppraisalReminder(db: SQLiteDatabase, enabled: boolean): Promise<boolean> {
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  if (!enabled) {
    await setSetting(db, KEYS.appraisalReminder, '0');
    return true;
  }
  if (!(await ensureNotificationPermission())) {
    await setSetting(db, KEYS.appraisalReminder, '0');
    return false;
  }
  const minute = appraisalReminderMinute(await loadQuietHours(db));
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: 'Expecting a hike this April?',
      body: 'Decide now how to split the raise between investing, lifestyle and one goal, before it disappears into spending.',
      data: { url: '/tools/wealth' },
    },
    trigger: {
      type: SchedulableTriggerInputTypes.YEARLY,
      month: MARCH,
      day: 1,
      hour: Math.floor(minute / 60),
      minute: minute % 60,
      ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}),
    },
  });
  await setSetting(db, KEYS.appraisalReminder, '1');
  return true;
}
