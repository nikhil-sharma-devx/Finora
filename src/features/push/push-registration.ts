/**
 * Registers this install for the server-sent daily digest.
 *
 * Signed-in users with cloud sync and the daily digest on get their summary
 * from Finora's server (supabase/functions/daily-digest), worked out from the
 * synced data at send time, so it is always current, which a local
 * notification with fixed text cannot be. This module keeps the install's
 * push_devices row in step with its settings (time zone, digest time,
 * privacy, currency) and switches the local digest off while the server sends,
 * or back on whenever registration is not possible.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { getSetting } from '@/db/repository';
import type { CurrencyCode } from '@/domain/money';
import { DAILY_DIGEST_TIME_KEY, isDailyDigestOn, rescheduleDailyDigest } from '@/features/digest/daily-digest';
import { isServerDigestActive, setServerDigestActive } from '@/features/digest/digest-delivery';
import { parseDigestTime } from '@/features/digest/digest-text';
import { supabase } from '@/lib/supabase';

import { deliveryAfter, needsUpsert, pushDeviceRow, resolveTimeZone, wantsServerDigest, type DigestDelivery, type RegistrationOutcome } from './push-decision';

const TABLE = 'push_devices';
/** Kept in AsyncStorage, not the app database, so it survives sign-out (which wipes the database). */
const DEVICE_ID_KEY = 'finora.push.device_id';
/** Sign-out waits at most this long for the row to be removed. */
const SIGN_OUT_TIMEOUT_MS = 4000;

export interface PushRefreshInput {
  userId: string | null;
  syncEnabled: boolean;
  currency: CurrencyCode;
  hideAmounts: boolean;
}

/** null until the first refresh, 'off' while the daily digest is off. */
export type PushDigestStatus = DigestDelivery | 'off' | null;

// ------------------------------------------------------------------ status store (for Settings)

let status: PushDigestStatus = null;
const statusListeners = new Set<() => void>();

function setStatus(next: PushDigestStatus): void {
  if (next === status) return;
  status = next;
  statusListeners.forEach((l) => l());
}

export function getPushDigestStatus(): PushDigestStatus {
  return status;
}

export function subscribePushDigestStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

// ------------------------------------------------------------------ refresh requests (digest on/off, time)

const refreshListeners = new Set<() => void>();

/** Call after the daily digest is switched on or off or its time changes, so the server row follows. */
export function requestPushDigestRefresh(): void {
  refreshListeners.forEach((l) => l());
}

export function onPushDigestRefreshRequested(listener: () => void): () => void {
  refreshListeners.add(listener);
  return () => refreshListeners.delete(listener);
}

// ------------------------------------------------------------------ device id and token

let deviceIdPromise: Promise<string> | null = null;

/** A random id made once per install. */
export function getDeviceId(): Promise<string> {
  deviceIdPromise ??= (async () => {
    const saved = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (saved) return saved;
    const id = Crypto.randomUUID();
    await AsyncStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  })().catch((e) => {
    deviceIdPromise = null;
    throw e;
  });
  return deviceIdPromise;
}

let warnedNoToken = false;

/**
 * This install's Expo push token, or null when push is unavailable. Never
 * asks for permission (turning the digest on already did) and never throws:
 * Android builds without FCM credentials (google-services.json) and Expo Go
 * on Android reject getExpoPushTokenAsync, and then the local digest is used.
 */
export async function getPushToken(): Promise<string | null> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return null;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return data || null;
  } catch (e) {
    if (!warnedNoToken) {
      warnedNoToken = true;
      // The message, not the token: it says what is missing (e.g. Firebase not set up in this build).
      console.warn('Push notifications are not available in this build; the daily summary is worked out on the phone.', e instanceof Error ? e.message : e);
    }
    return null;
  }
}

// ------------------------------------------------------------------ server row

let lastUpsert: { key: string; at: number } | null = null;

async function removeRow(userId: string): Promise<boolean> {
  const deviceId = await getDeviceId();
  const { error } = await supabase.from(TABLE).delete().eq('user_id', userId).eq('device_id', deviceId);
  if (error) return false;
  lastUpsert = null;
  return true;
}

async function register(db: SQLiteDatabase, input: PushRefreshInput & { userId: string }): Promise<RegistrationOutcome> {
  const token = await getPushToken();
  if (!token) {
    // The server could not reach this phone anyway; the local digest takes over.
    await removeRow(input.userId).catch(() => false);
    return 'no-token';
  }
  const row = pushDeviceRow({
    userId: input.userId,
    deviceId: await getDeviceId(),
    token,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    timeZone: resolveTimeZone(() => Intl.DateTimeFormat().resolvedOptions().timeZone),
    digestTime: parseDigestTime(await getSetting(db, DAILY_DIGEST_TIME_KEY)),
    hideAmounts: input.hideAmounts,
    currency: input.currency,
  });
  const now = Date.now();
  if (!needsUpsert(row, lastUpsert, now)) return 'registered';
  const { error } = await supabase.from(TABLE).upsert(row, { onConflict: 'user_id,device_id' });
  if (error) {
    console.warn('Could not register for the server daily summary', error.message);
    return 'save-failed';
  }
  lastUpsert = { key: JSON.stringify(row), at: now };
  return 'registered';
}

async function refresh(db: SQLiteDatabase, input: PushRefreshInput): Promise<void> {
  const digestOn = await isDailyDigestOn(db);
  const wasServer = await isServerDigestActive(db);
  const ctx = {
    userId: input.userId,
    syncEnabled: input.syncEnabled,
    digestOn,
    platformSupported: Platform.OS === 'android' || Platform.OS === 'ios',
  };

  let outcome: RegistrationOutcome;
  if (wantsServerDigest(ctx) && input.userId) {
    outcome = await register(db, { ...input, userId: input.userId });
  } else if (input.userId && wasServer) {
    outcome = (await removeRow(input.userId).catch(() => false)) ? 'removed' : 'remove-failed';
  } else {
    // Signed out (the row went with sign-out or account deletion) or never registered.
    outcome = 'removed';
  }

  const delivery = deliveryAfter(outcome, wasServer);
  const nextStatus: PushDigestStatus = digestOn ? delivery : 'off';
  const flagChanged = (delivery === 'server') !== wasServer;
  if (flagChanged) await setServerDigestActive(db, delivery === 'server');
  // Cancels the local digest when the server took over, or schedules it again when it did not.
  if (flagChanged || nextStatus !== status) await rescheduleDailyDigest(db);
  setStatus(nextStatus);
}

// Refreshes run one at a time; calls made while one waits to start share it and use the newest input.
let tail: Promise<void> = Promise.resolve();
let waiting: Promise<void> | null = null;
let pendingInput: { db: SQLiteDatabase; input: PushRefreshInput } | null = null;

/** Brings this install's server registration and the local digest in line with the current state. Never throws. */
export function refreshPushDigest(db: SQLiteDatabase, input: PushRefreshInput): Promise<void> {
  pendingInput = { db, input };
  if (waiting) return waiting;
  const run = tail.then(async () => {
    waiting = null;
    const next = pendingInput;
    pendingInput = null;
    if (!next) return;
    try {
      await refresh(next.db, next.input);
    } catch (e) {
      console.warn('Could not update the server daily summary', e instanceof Error ? e.message : e);
    }
  });
  waiting = run;
  tail = run;
  return run;
}

/**
 * Call before signing out, while the session still exists: removes this
 * install's row so the server stops sending this account's summary here.
 * Waits a few seconds at most and never throws, so sign-out also works
 * offline. Returns false when the row may still exist; the caller then
 * finishes the job later (see features/auth/pending-sign-out).
 */
export async function unregisterPushDigestForSignOut(db: SQLiteDatabase): Promise<boolean> {
  let removed = false;
  try {
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (userId) {
      removed = await Promise.race([
        removeRow(userId).catch(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), SIGN_OUT_TIMEOUT_MS)),
      ]);
    } else {
      removed = true;
    }
  } catch {
    // Signing out must not fail because of this.
  }
  lastUpsert = null;
  await setServerDigestActive(db, false).catch(() => {});
  setStatus(null);
  return removed;
}
