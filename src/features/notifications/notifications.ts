import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { withAppLockPaused } from '@/features/lock/lock-pause';
import { currentQuietHours, outOfQuietHours } from './quiet-hours';

export const BUDGET_CHANNEL_ID = 'budgets';
/** The daily digest gets its own channel, so people can silence it without losing bill and budget alerts. */
export const DIGEST_CHANNEL_ID = 'digest';

/** Call once at startup: show alerts while the app is open and create the Android channel. */
export async function configureNotifications(): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
  if (Platform.OS === 'android') {
    // Android 13+ only shows the permission prompt once a channel exists.
    await Notifications.setNotificationChannelAsync(BUDGET_CHANNEL_ID, {
      name: 'Budget alerts',
      importance: AndroidImportance.DEFAULT,
    });
    await Notifications.setNotificationChannelAsync(DIGEST_CHANNEL_ID, {
      name: 'Daily summary',
      description: 'Your spending for the day, at the time you choose',
      importance: AndroidImportance.DEFAULT,
    });
  }
}

/** Asks for notification permission if it has not been decided yet. Returns whether alerts can be shown. */
export async function ensureNotificationPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await withAppLockPaused(() => Notifications.requestPermissionsAsync())).granted;
}

/** Shows an alert now, or when quiet hours end if it is quiet time. */
export async function showNotification(title: string, body: string): Promise<void> {
  const now = new Date();
  const at = outOfQuietHours(now, currentQuietHours());
  await Notifications.scheduleNotificationAsync({
    content: { title, body, ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}) },
    trigger:
      at.getTime() === now.getTime()
        ? null
        : { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}) },
  });
}
