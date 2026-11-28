import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Alert, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/features/auth/auth-context';
import { Button, IconButton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

import { receiptUri } from './receipts';

/** What the editor should do with the receipt when the transaction is saved. */
export interface ReceiptValue {
  /** The receipt already saved with the transaction (file name), if any. */
  existing: string | null;
  /** A newly taken or chosen photo, to attach on save. */
  pendingUri: string | null;
  /** True when the user removed the existing receipt. */
  removed: boolean;
}

export const NO_RECEIPT: ReceiptValue = { existing: null, pendingUri: null, removed: false };

/** Attach, view and remove a receipt photo. Nothing is saved until the transaction is. */
export function ReceiptField({ value, onChange }: { value: ReceiptValue; onChange: (next: ReceiptValue) => void }) {
  const t = useTheme();
  const { user } = useAuth();
  const [viewing, setViewing] = useState(false);
  /** The saved receipt's local file, once found or downloaded. */
  const [loaded, setLoaded] = useState<{ name: string; uri: string | null } | null>(null);

  const current = value.pendingUri ?? (value.removed ? null : value.existing);
  const showingSaved = !value.pendingUri && !value.removed && value.existing !== null;

  useEffect(() => {
    if (!showingSaved || !value.existing) return;
    let active = true;
    const name = value.existing;
    receiptUri(name, user?.id ?? null).then((uri) => {
      if (active) setLoaded({ name, uri });
    });
    return () => {
      active = false;
    };
  }, [showingSaved, value.existing, user?.id]);

  const savedUri = showingSaved && loaded?.name === value.existing ? loaded.uri : null;
  const shownUri = value.pendingUri ?? savedUri;
  const unavailable = showingSaved && loaded?.name === value.existing && loaded.uri === null;

  async function pick(source: 'camera' | 'library') {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera access is off', 'Allow camera access for Finora in your phone settings to photograph receipts.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => Linking.openSettings() },
        ]);
        return;
      }
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.9, allowsEditing: false };
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (!result.canceled && result.assets[0]) onChange({ ...value, pendingUri: result.assets[0].uri, removed: false });
  }

  if (!current) {
    return (
      <View style={styles.field}>
        <Text variant="caption" tone="muted">
          Receipt (optional)
        </Text>
        <View style={styles.row}>
          <Button title="Take photo" icon="plus" variant="secondary" size="md" onPress={() => void pick('camera')} style={styles.flex} />
          <Button title="Choose photo" variant="secondary" size="md" onPress={() => void pick('library')} style={styles.flex} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.field}>
      <Text variant="caption" tone="muted">
        Receipt
      </Text>
      <View style={[styles.preview, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Pressable accessibilityRole="imagebutton" accessibilityLabel="View receipt" disabled={!shownUri} onPress={() => setViewing(true)}>
          {shownUri ? (
            <Image source={{ uri: shownUri }} style={styles.thumb} contentFit="cover" />
          ) : (
            <View style={[styles.thumb, styles.placeholder, { backgroundColor: t.surfaceAlt }]} />
          )}
        </Pressable>
        <View style={styles.flex}>
          <Text variant="label">{value.pendingUri ? 'New photo' : 'Receipt attached'}</Text>
          <Text variant="caption" tone="muted">
            {unavailable ? 'Saved in your account. Connect to the internet to view it.' : 'Tap the photo to view it.'}
          </Text>
        </View>
        <IconButton
          icon="trash-2"
          label="Remove receipt"
          variant="plain"
          onPress={() => onChange(value.pendingUri ? { ...value, pendingUri: null } : { ...value, removed: true })}
        />
      </View>

      <Modal visible={viewing} animationType="fade" onRequestClose={() => setViewing(false)} statusBarTranslucent>
        <SafeAreaView style={styles.viewer}>
          <View style={styles.viewerBar}>
            <IconButton icon="x" label="Close" onPress={() => setViewing(false)} />
          </View>
          {shownUri && <Image source={{ uri: shownUri }} style={styles.flex} contentFit="contain" />}
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { gap: space.xs + 2 },
  row: { flexDirection: 'row', gap: space.sm },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm, borderWidth: 1, borderRadius: radius.md },
  thumb: { width: 56, height: 56, borderRadius: radius.sm },
  placeholder: {},
  viewer: { flex: 1, backgroundColor: '#000' },
  viewerBar: { flexDirection: 'row', justifyContent: 'flex-end', padding: space.md },
});
