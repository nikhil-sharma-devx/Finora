/**
 * The opt-in daily digest: one notification a day at the user's chosen time,
 * e.g. "You spent ₹1,240 today · ₹8,000 left in your monthly budget."
 *
 * Local notifications carry fixed text, so the digest is re-planned with fresh
 * figures whenever they may have changed: when the app opens, comes back to
 * the foreground or leaves it, after every data change (see digest-refresh),
 * and periodically from a background task where the system allows one.
 * Because the last re-plan may be hours before the digest fires (iOS runs
 * background tasks rarely), the text says "so far today (as of 6:40 pm)".
 */
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { getSetting } from '@/db/repository';
import { toIsoDate } from '@/domain/dates';
import { isCurrencyCode, type CurrencyCode } from '@/domain/money';
import { DIGEST_CHANNEL_ID } from '@/features/notifications/notifications';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';
import { CURRENCY_SETTING_KEY } from '@/features/settings/setting-keys';

import { loadDigestFigures } from './digest-data';
import { isServerDigestActive } from './digest-delivery';
import { buildDigestText, parseDigestTime, planDigest, type DigestContent, type DigestFigures, type DigestTime } from './digest-text';

export const DAILY_DIGEST_KEY = 'daily_digest';
export const DAILY_DIGEST_TIME_KEY = 'daily_digest_time';
export const DIGEST_NOTIFICATION_ID = 'daily-digest';
export const DIGEST_TASK_NAME = 'finora-daily-digest';

/**
 * How often the background task asks to run (minutes): the smallest value
 * expo-background-task allows (15 minutes, the Android WorkManager minimum).
 * It is only a lower bound. Android may defer it; iOS ignores short
 * intervals and runs the task when it chooses (often overnight or not at all).
 */
export const BACKGROUND_INTERVAL_MINUTES = 15;

export async function isDailyDigestOn(db: SQLiteDatabase): Promise<boolean> {
  return (await getSetting(db, DAILY_DIGEST_KEY)) === '1';
}

/** What to schedule: the time and text of the next digest. Pure, for tests. */
export function composeDigest(input: {
  now: Date;
  time: DigestTime;
  /** Today's figures, read at `now`; only used when the digest fires today. */
  figures: DigestFigures | null;
  currency: CurrencyCode;
  hideAmounts: boolean;
}): { fireAt: Date; content: DigestContent; withFigures: boolean } {
  const plan = planDigest(input.now, input.time);
  // Figures are only known for today. A digest for a later day gets general text until it is refreshed.
  const figures = plan.sameDay ? input.figures : null;
  return {
    fireAt: plan.fireAt,
    content: buildDigestText(figures, input.currency, input.hideAmounts, figures ? input.now : null),
    withFigures: figures !== null,
  };
}

async function planAndSchedule(db: SQLiteDatabase, now: Date): Promise<void> {
  // While Finora's server sends the digest as a push (signed in, see src/features/push), a local one would be a duplicate.
  if (!(await isDailyDigestOn(db)) || (await isServerDigestActive(db)) || !(await Notifications.getPermissionsAsync()).granted) {
    await Notifications.cancelScheduledNotificationAsync(DIGEST_NOTIFICATION_ID).catch(() => {});
    return;
  }
  const [time, savedCurrency, hideAmounts] = await Promise.all([
    getSetting(db, DAILY_DIGEST_TIME_KEY).then(parseDigestTime),
    getSetting(db, CURRENCY_SETTING_KEY),
    isPrivacyModeOn(db),
  ]);
  const currency: CurrencyCode = savedCurrency && isCurrencyCode(savedCurrency) ? savedCurrency : 'INR';
  const { fireAt, sameDay } = planDigest(now, time);
  const figures = sameDay ? await loadDigestFigures(db, toIsoDate(now)) : null;
  const { content } = composeDigest({ now, time, figures, currency, hideAmounts });

  // Everything is worked out before the old digest is removed, so the gap without
  // one scheduled is as short as possible (iOS may suspend the app right after it leaves the foreground).
  await Notifications.cancelScheduledNotificationAsync(DIGEST_NOTIFICATION_ID).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: DIGEST_NOTIFICATION_ID,
    content: { title: content.title, body: content.body },
    trigger: {
      type: SchedulableTriggerInputTypes.DATE,
      date: fireAt,
      ...(Platform.OS === 'android' ? { channelId: DIGEST_CHANNEL_ID } : {}),
    },
  });
}

// Re-plans run one at a time, so an older run can never overwrite newer figures. Calls made while a
// re-plan is waiting to start share it; a call made while one is running queues one more.
let tail: Promise<void> = Promise.resolve();
let waiting: { db: SQLiteDatabase; run: Promise<void> } | null = null;

/**
 * Replaces the scheduled digest with one carrying up-to-date figures (or
 * removes it when the digest is off or notifications are not allowed).
 * Cheap enough to call on every change. Never throws.
 *
 * @param now when the figures are read; defaults to the moment the re-plan runs.
 */
export function rescheduleDailyDigest(db: SQLiteDatabase, now?: Date): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  // Only share a waiting re-plan made on the same connection: the background task's connection is closed after it runs.
  if (waiting && waiting.db === db) return waiting.run;
  const run = tail.then(async () => {
    if (waiting?.run === run) waiting = null;
    try {
      await planAndSchedule(db, now ?? new Date());
    } catch (e) {
      console.warn('Could not schedule the daily digest', e);
    }
  });
  waiting = { db, run };
  tail = run;
  return run;
}

export type BackgroundRefresh = 'on' | 'off' | 'unavailable';

let registeredThisLaunch = false;

/**
 * Registers the background refresh while the digest is on, and removes it
 * when off. Returns 'unavailable' when the system does not allow background
 * tasks (web, Expo Go, restricted by the user); the digest then refreshes
 * only while the app is used. Never throws.
 */
export async function syncDigestBackgroundTask(enabled: boolean): Promise<BackgroundRefresh> {
  if (Platform.OS === 'web') return 'unavailable';
  try {
    const registered = await TaskManager.isTaskRegisteredAsync(DIGEST_TASK_NAME);
    if (!enabled) {
      if (registered) await BackgroundTask.unregisterTaskAsync(DIGEST_TASK_NAME);
      return 'off';
    }
    const [available, status] = await Promise.all([TaskManager.isAvailableAsync(), BackgroundTask.getStatusAsync()]);
    if (!available || status !== BackgroundTask.BackgroundTaskStatus.Available || !TaskManager.isTaskDefined(DIGEST_TASK_NAME)) {
      return 'unavailable';
    }
    // Registered once per launch even if already registered, so an older, longer interval is replaced.
    if (!registered || !registeredThisLaunch) {
      if (registered) await BackgroundTask.unregisterTaskAsync(DIGEST_TASK_NAME);
      await BackgroundTask.registerTaskAsync(DIGEST_TASK_NAME, { minimumInterval: BACKGROUND_INTERVAL_MINUTES });
      registeredThisLaunch = true;
    }
    return 'on';
  } catch (e) {
    console.warn('Background refresh for the daily digest is unavailable', e);
    return 'unavailable';
  }
}
