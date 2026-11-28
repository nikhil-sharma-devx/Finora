/**
 * "Auto-capture payments" row for the Settings screen. Tapping it opens
 * Android's notification access switch for Finora; when payments are waiting,
 * a link on the right opens the "To confirm" list. Android only.
 */
import { router } from 'expo-router';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { useLiveQuery } from '@/lib/use-live-query';
import { IconBadge, ListRow, Pill, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import { countPendingCaptures } from './captures-repository';
import { useCapturePermission } from './use-capture-permission';

export function CaptureSettingsRow() {
  const t = useTheme();
  const permission = useCapturePermission();
  const { data: pending } = useLiveQuery((db) => countPendingCaptures(db), []);

  if (Platform.OS !== 'android') return null;

  const status = !permission.available ? 'Needs the latest version of the app' : permission.granted ? 'On' : 'Off';
  return (
    <ListRow
      left={<IconBadge icon="bell-ring" color={t.primary} size={36} />}
      title="Auto-capture payments"
      // ListRow shows one subtitle line, so the privacy note stays short.
      subtitle={`${status} · Read on this phone only, never uploaded`}
      onPress={permission.available ? permission.openSettings : undefined}
      right={
        <View style={styles.right}>
          {permission.granted && (pending ?? 0) > 0 ? (
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push('/capture-inbox')}>
              <Text variant="label" tone="primary">
                {pending} to confirm
              </Text>
            </Pressable>
          ) : (
            <Pill label={permission.granted ? 'On' : 'Off'} tone={permission.granted ? 'success' : 'neutral'} />
          )}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
