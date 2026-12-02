import * as Notifications from 'expo-notifications';
import { AndroidImportance, SchedulableTriggerInputTypes } from 'expo-notifications';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { getSetting, setSetting } from '@/db/repository';
import { getFlavourLines } from '@/features/ai/flavour';
import { localLine } from '@/features/ai/local-lines';
import { loadQuietHours } from '@/features/notifications/quiet-hours';

import { planMemeSlots } from './meme-slots';
import { loadRoastSettings, ROAST_KEYS } from './roast-settings';

const MEME_CHANNEL_ID = 'memes';
const ID_PREFIX = 'meme-';
const DAYS_AHEAD = 7;
/** The server returns at most this many lines per call, so more are fetched in several calls. */
const LINES_PER_CALL = 8;
/** At most this many calls per refresh (24 fresh lines); the rest of the week uses ready-made lines. */
const MAX_CALLS = 3;
const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;

async function cancelScheduledMemes(): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled.filter((n) => n.identifier.startsWith(ID_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

/** Replaces the week's scheduled memes with fresh ones (or removes them when memes are off). */
export async function scheduleMemes(db: SQLiteDatabase): Promise<void> {
  await cancelScheduledMemes();
  const settings = await loadRoastSettings(db);
  if (!settings.memes) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(MEME_CHANNEL_ID, { name: 'Money memes', description: 'A funny nudge now and then', importance: AndroidImportance.DEFAULT });
  }
  const slots = planMemeSlots(new Date(), await loadQuietHours(db), settings.memesPerDay, DAYS_AHEAD);
  if (slots.length === 0) return;
  const calls = Math.min(MAX_CALLS, Math.ceil(slots.length / LINES_PER_CALL));
  const batches = await Promise.all(Array.from({ length: calls }, () => getFlavourLines({ kind: 'meme', language: settings.language }, LINES_PER_CALL)));
  const remote = [...new Set(batches.flat())];
  const used = new Set(remote);
  for (let i = 0; i < slots.length; i++) {
    let body = remote[i];
    for (let attempt = 0; !body && attempt < 8; attempt++) {
      const candidate = localLine('meme', settings.language);
      if (!used.has(candidate) || attempt === 7) body = candidate;
    }
    used.add(body);
    await Notifications.scheduleNotificationAsync({
      identifier: `${ID_PREFIX}${slots[i].getTime()}`,
      content: { title: 'Finora', body, data: { url: '/tools/roast' } },
      trigger: { type: SchedulableTriggerInputTypes.DATE, date: slots[i], ...(Platform.OS === 'android' ? { channelId: MEME_CHANNEL_ID } : {}) },
    });
  }
  await setSetting(db, ROAST_KEYS.scheduledAt, new Date().toISOString());
}

/** Re-plans only when the last plan is old, so opening the app often does not reshuffle the week. */
export async function refreshMemesIfStale(db: SQLiteDatabase): Promise<void> {
  const last = Date.parse((await getSetting(db, ROAST_KEYS.scheduledAt)) ?? '');
  if (Number.isFinite(last) && Date.now() - last < REFRESH_AFTER_MS) return;
  await scheduleMemes(db);
}

/** Keeps the week of memes topped up while the app is used. Renders nothing. */
export function MemeScheduler(): null {
  const db = useSQLiteContext();
  useEffect(() => {
    refreshMemesIfStale(db).catch((e) => console.warn('Could not schedule memes', e));
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshMemesIfStale(db).catch(() => {});
    });
    return () => sub.remove();
  }, [db]);
  return null;
}
