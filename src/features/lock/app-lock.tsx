import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';

import { useSettings } from '@/features/settings/settings-context';
import { Icon } from '@/ui/icon';
import { Button, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** Lock again if the app was in the background for longer than this. */
const RELOCK_AFTER_MS = 30_000;

/** Whether this phone has a fingerprint, face or screen lock that can protect the app. */
export async function canUseAppLock(): Promise<boolean> {
  // Any enrolled method counts: biometrics, or the phone's PIN / pattern / password.
  return (await LocalAuthentication.getEnrolledLevelAsync()) !== LocalAuthentication.SecurityLevel.NONE;
}

export async function authenticate(reason: string): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: reason, disableDeviceFallback: false });
  return result.success;
}

/**
 * Covers the app with a lock screen when app lock is on: at launch, and when
 * returning after more than 30 seconds away.
 */
export function AppLockGate({ children }: { children: ReactNode }) {
  const { appLock } = useSettings();
  const t = useTheme();
  const [locked, setLocked] = useState(appLock);
  const backgroundedAt = useRef<number | null>(null);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    try {
      if (await authenticate('Unlock Finora')) setLocked(false);
    } finally {
      prompting.current = false;
    }
  }, []);

  useEffect(() => {
    if (!appLock) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') backgroundedAt.current = Date.now();
      if (state === 'active' && backgroundedAt.current && Date.now() - backgroundedAt.current > RELOCK_AFTER_MS) {
        setLocked(true);
      }
    });
    return () => sub.remove();
  }, [appLock]);

  useEffect(() => {
    if (appLock && locked) unlock();
  }, [appLock, locked, unlock]);

  return (
    <View style={styles.flex}>
      {children}
      {appLock && locked && (
        <View style={[StyleSheet.absoluteFill, styles.lock, { backgroundColor: t.background }]} accessibilityViewIsModal>
          <View style={[styles.badge, { backgroundColor: t.primarySoft }]}>
            <Icon name="lock" size={30} color={t.primary} />
          </View>
          <Text variant="title" center>
            Finora is locked
          </Text>
          <Text tone="muted" center>
            Unlock with your fingerprint, face or phone PIN.
          </Text>
          <Button title="Unlock" icon="fingerprint" onPress={unlock} style={styles.button} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  lock: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  badge: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  button: { alignSelf: 'stretch', marginTop: space.lg },
});
