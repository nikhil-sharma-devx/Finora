import * as Notifications from 'expo-notifications';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { usePrivacy } from '@/features/privacy/privacy';
import { useIsPro } from '@/features/pro/use-is-pro';
import { useSettings } from '@/features/settings/settings-context';
import { useSync } from '@/sync/sync-provider';

import { hideAmountsFor } from './push-decision';
import {
  getPushDigestStatus,
  onPushDigestRefreshRequested,
  refreshPushDigest,
  subscribePushDigestStatus,
  type PushDigestStatus,
} from './push-registration';

/**
 * Keeps the server-sent daily digest registered with current settings. Mount
 * once inside the auth, sync, settings and privacy providers (the root
 * layout's CardRemindersScheduler does).
 *
 * Re-registers on app start, sign-in, and whenever the currency, privacy
 * mode, digest switch or time (via requestPushDigestRefresh), the push token
 * or, on returning to the app, the time zone changes.
 *
 * While the server sends the digest, it also asks for a sync as the app goes
 * to the background: SyncProvider uploads edits 3 s after the last one and on
 * returning to the app, so an expense added just before leaving would
 * otherwise wait until the next launch to reach the server's summary.
 */
export function usePushDigest(): void {
  const db = useSQLiteContext();
  const { user, ready } = useAuth();
  const isPro = useIsPro();
  const { currency } = useSettings();
  const privacy = usePrivacy();
  const { requestSync } = useSync();
  const requestSyncRef = useRef(requestSync);

  useEffect(() => {
    requestSyncRef.current = requestSync;
  }, [requestSync]);

  const userId = user?.id ?? null;
  // Same rule as SyncProvider: sync runs for signed-in Pro users.
  const syncEnabled = userId !== null && isPro;
  const hideAmounts = hideAmountsFor(privacy);

  useEffect(() => {
    if (!ready) return; // the stored session is not read yet: wait rather than flip to the local digest and back
    const run = () => void refreshPushDigest(db, { userId, syncEnabled, currency, hideAmounts });
    run();
    const unsubscribeRequests = onPushDigestRefreshRequested(run);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') run(); // picks up a new time zone after travel
      else if (state === 'background' && getPushDigestStatus() === 'server') requestSyncRef.current();
    });
    const tokenSub = Platform.OS === 'android' || Platform.OS === 'ios' ? Notifications.addPushTokenListener(run) : null;
    return () => {
      unsubscribeRequests();
      appState.remove();
      tokenSub?.remove();
    };
  }, [db, ready, userId, syncEnabled, currency, hideAmounts]);
}

/** Who sends the daily digest on this install, for Settings. */
export function usePushDigestStatus(): PushDigestStatus {
  return useSyncExternalStore(subscribePushDigestStatus, getPushDigestStatus, getPushDigestStatus);
}
