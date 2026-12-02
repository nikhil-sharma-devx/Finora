/** Local notifications for the behaviour tools: scheduled outside quiet hours, never throwing. */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { BUDGET_CHANNEL_ID, ensureNotificationPermission } from '@/features/notifications/notifications';
import { currentQuietHours, outOfQuietHours } from '@/features/notifications/quiet-hours';

/** Schedules a one-off notification at `at` (moved to the end of quiet hours if it falls inside them). Returns its id, or null when it could not be scheduled. */
export async function scheduleOnce(title: string, body: string, at: Date): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    if (!(await ensureNotificationPermission())) return null;
    const when = outOfQuietHours(at, currentQuietHours());
    return await Notifications.scheduleNotificationAsync({
      content: { title, body },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: when,
        ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}),
      },
    });
  } catch {
    return null;
  }
}

export async function cancelScheduled(id: string | null | undefined): Promise<void> {
  if (!id || Platform.OS === 'web') return;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
}
