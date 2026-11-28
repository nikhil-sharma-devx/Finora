import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { Button, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { describeAiKey, GEMINI_KEY_URL, removeAiKey, saveAiKey, type AiKeyInfo } from './ai-key';
import { withAppLockPaused } from '@/features/lock/lock-pause';

/** Add, replace or remove the user's own Gemini API key. */
export function AiKeySheet({
  visible,
  info,
  onClose,
  onChange,
}: {
  visible: boolean;
  info: AiKeyInfo | null;
  onClose: () => void;
  onChange: (next: AiKeyInfo | null) => void;
}) {
  const toast = useToast();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);

  function close() {
    setKey('');
    setError(null);
    onClose();
  }

  async function save() {
    if (!key.trim()) {
      setError('Paste your Gemini API key.');
      return;
    }
    setBusy('save');
    setError(null);
    try {
      const saved = await saveAiKey(key);
      onChange(saved);
      toast({ message: saved.status === 'quota' ? "Key saved. It's out of quota, so Finora's key is used for now" : 'Your Gemini key is in use' });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function confirmRemove() {
    Alert.alert('Remove your key?', "It is deleted from Finora's servers. AI features keep working with Finora's key.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setBusy('remove');
          try {
            await removeAiKey();
            onChange(null);
            toast({ message: 'Your key was removed' });
            close();
          } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  }

  return (
    <Sheet visible={visible} title="Your Gemini API key" onClose={close}>
      <View style={styles.body}>
        <Text tone="muted">
          Voice entry, questions and AI statement detection use your own key first. If you remove it, or it stops working or runs out of
          quota, Finora uses its own key instead, so nothing breaks.
        </Text>
        <Text tone="muted">
          Your key is checked with Google, stored encrypted on Finora&apos;s server, used only for your requests, and deleted when you remove
          it or delete your account. It is never shown again; only its last four characters.
        </Text>
        {info && (
          <Text variant="label" accessibilityLiveRegion="polite">
            {describeAiKey(info)}
          </Text>
        )}
        <TextField
          label={info ? 'Replace with a new key' : 'Paste your key'}
          placeholder="AIza…"
          value={key}
          onChangeText={(v) => {
            setKey(v);
            setError(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          secureTextEntry
          error={error}
          helper="Create one for free in Google AI Studio."
        />
        <Button title={busy === 'save' ? 'Checking with Google…' : 'Save key'} loading={busy === 'save'} disabled={busy !== null} onPress={save} />
        <Button title="Get a key in Google AI Studio" variant="secondary" icon="external-link" onPress={() => withAppLockPaused(() => WebBrowser.openBrowserAsync(GEMINI_KEY_URL))} />
        {info && (
          <Button title="Remove my key" variant="danger" icon="trash-2" loading={busy === 'remove'} disabled={busy !== null} onPress={confirmRemove} />
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md },
});
