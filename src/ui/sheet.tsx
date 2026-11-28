import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SHEET_MAX_WIDTH, useIsWide } from './layout';
import { IconButton, Text } from './primitives';
import { elevation, radius, space, useTheme } from './theme';

/**
 * Bottom sheet for pickers (category, account, filters). Tapping outside
 * closes it. On tablets and wide windows it becomes a centred dialog, since a
 * full-width sheet would stretch rows across the whole screen.
 */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const wide = useIsWide();
  return (
    <Modal visible={visible} transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={[styles.backdrop, { backgroundColor: t.overlay }]} onPress={onClose} accessibilityLabel="Close" />
      {/* Edge-to-edge Android does not resize for the keyboard, so the sheet lifts itself above it. */}
      <KeyboardAvoidingView behavior="padding" style={wide ? styles.dialogHost : styles.sheetHost} pointerEvents="box-none">
        <View
          accessibilityViewIsModal
          style={[
            wide ? [styles.dialog, elevation.raised] : styles.sheet,
            { backgroundColor: t.background, paddingBottom: wide ? space.lg : insets.bottom + space.lg },
          ]}>
          {!wide && <View style={[styles.handle, { backgroundColor: t.borderStrong }]} />}
          <View style={styles.header}>
            <Text variant="headline" style={styles.flex} accessibilityRole="header">
              {title}
            </Text>
            <IconButton icon="x" label="Close" onPress={onClose} size={36} />
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: StyleSheet.absoluteFill,
  sheetHost: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '85%', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  dialogHost: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  dialog: { width: '100%', maxWidth: SHEET_MAX_WIDTH, maxHeight: '80%', borderRadius: radius.xl, paddingTop: space.sm },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: space.sm },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.sm },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, gap: space.md, paddingBottom: space.lg },
});
