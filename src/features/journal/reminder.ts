/** The optional Sunday-night journal reminder: a weekly local notification (device local time, 8 pm by default). */
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { getSetting, setSetting } from '@/db/repository';
import { BUDGET_CHANNEL_ID, ensureNotificationPermission } from '@/features/notifications/notifications';
import { currentQuietHours } from '@/features/notifications/quiet-hours';

import { journalReminderTime } from './journal';

export const JOURNAL_REMINDER_KEY = 'tool_journal_reminder';
const NOTIFICATION_ID = 'journal-weekly';
/** expo-notifications numbers weekdays 1 (Sunday) to 7 (Saturday). */
const SUNDAY = 1;

export async function isJournalReminderOn(db: SQLiteDatabase): Promise<boolean> {
  return (await getSetting(db, JOURNAL_REMINDER_KEY)) === '1';
}

/** Turns the reminder on or off. Returns whether it ended up on (turning on needs notification permission). */
export async function setJournalReminder(db: SQLiteDatabase, on: boolean): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  await Notifications.cancelScheduledNotificationAsync(NOTIFICATION_ID).catch(() => {});
  if (!on) {
    await setSetting(db, JOURNAL_REMINDER_KEY, '0');
    return false;
  }
  if (!(await ensureNotificationPermission())) {
    await setSetting(db, JOURNAL_REMINDER_KEY, '0');
    return false;
  }
  const { hour, minute } = journalReminderTime(currentQuietHours());
  await Notifications.scheduleNotificationAsync({
    identifier: NOTIFICATION_ID,
    content: { title: 'Sunday check-in', body: 'This week I spent on ___ and I feel ___. Takes 90 seconds.' },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
      weekday: SUNDAY,
      hour,
      minute,
      ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}),
    },
  });
  await setSetting(db, JOURNAL_REMINDER_KEY, '1');
  return true;
}
