import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, View } from 'react-native';

import { isAppLockPaused, withAppLockPaused } from '@/features/lock/lock-pause';
import { useSettings } from '@/features/settings/settings-context';
import { useTheme } from '@/ui/theme';

/** Whether this phone has a fingerprint, face or screen lock that can protect the app. */
export async function canUseAppLock(): Promise<boolean> {
  // Any enrolled method counts: biometrics, or the phone's PIN / pattern / password.
  return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
}

export async function authenticate(reason: string): Promise<boolean> {
  const result = await withAppLockPaused(() => LocalAuthentication.authenticateAsync({ promptMessage: reason, disableDeviceFallback: false }));
  return result.success;
}

/**
 * Covers the app with a lock screen when app lock is on: at launch, and when
 * returning after being away longer than the chosen time ("Immediately" locks
 * on every return). While it is on, Finora's screen can also be hidden in
 * recent apps.
 */
export function AppLockGate({ children }: { children: ReactNode }) {
  const { appLock, appLockAfterMs, hideInRecents } = useSettings();
  const t = useTheme();
  const [locked, setLocked] = useState(appLock);
  const backgroundedAt = useRef<number | null>(null);
  const prompting = useRef(false);

  const lockedRef = useRef(locked);
  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);

  // Straight to the fingerprint / face / PIN prompt, like WhatsApp. Cancelling it leaves the app (nothing of
  // it is shown); opening Finora again asks again.
  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      if (await authenticate('Unlock Finora')) setLocked(false);
      else BackHandler.exitApp();
    } finally {
      prompting.current = false;
    }
  }, []);

  useEffect(() => {
    if (!appLock) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') backgroundedAt.current = isAppLockPaused() || prompting.current ? null : Date.now();
      if (state === 'active') {
        const away = backgroundedAt.current;
        backgroundedAt.current = null;
        if (away !== null && !isAppLockPaused() && Date.now() - away >= appLockAfterMs) setLocked(true);
        // Came back while still locked (the prompt was cancelled): ask again.
        else if (lockedRef.current) void unlock();
      }
    });
    return () => sub.remove();
  }, [appLock, appLockAfterMs, unlock]);

  // FLAG_SECURE on Android: recent apps shows a blank card instead of your money (screenshots are blocked too).
  const secure = appLock && hideInRecents;
  useEffect(() => {
    const key = 'finora-app-lock';
    (secure ? ScreenCapture.preventScreenCaptureAsync(key) : ScreenCapture.allowScreenCaptureAsync(key)).catch(() => {});
  }, [secure]);

  useEffect(() => {
    if (appLock && locked) unlock();
  }, [appLock, locked, unlock]);

  return (
    <View style={styles.flex}>
      {children}
      {appLock && locked && (
        // A plain cover so no amounts show behind the system prompt. Tapping it asks again.
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: t.background }]}
          accessibilityViewIsModal
          accessibilityLabel="Finora is locked. Tap to unlock."
          onPress={() => void unlock()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
