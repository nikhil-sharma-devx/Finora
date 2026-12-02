import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton } from '@/ui/primitives';
import { space } from '@/ui/theme';

import { usePrivacy } from './privacy';

/**
 * The hide/show amounts button. Every tab that shows money has it in the same
 * place (top right, first in the header actions) with the same look, so it is
 * always where people expect it.
 */
export function PrivacyToggle() {
  const { hidden, toggle } = usePrivacy();
  return (
    <IconButton
      icon={hidden ? 'eye-off' : 'eye'}
      label={hidden ? 'Show amounts' : 'Hide amounts'}
      variant={hidden ? 'primary' : 'soft'}
      onPress={toggle}
    />
  );
}

/** Header actions with the privacy toggle first, then the screen's own buttons. */
export function HeaderActions({ children }: { children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <PrivacyToggle />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
