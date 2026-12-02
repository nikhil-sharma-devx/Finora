import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Linking, StyleSheet, Switch, View } from 'react-native';

import { getFlavour } from '@/features/ai/flavour';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { scheduleMemes } from '@/features/roast/meme-schedule';
import { DEFAULT_ROAST_SETTINGS, loadRoastSettings, MEMES_PER_DAY_CHOICES, saveRoastSettings, type RoastSettings } from '@/features/roast/roast-settings';
import { ShareCard, shareCard } from '@/features/share-card/share-card';
import { Button, Card, ListRow, Screen, Segmented, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const LANGUAGES = [
  { value: 'hinglish', label: 'Hinglish' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'en', label: 'English' },
] as const;

export default function RoastScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const [settings, setSettings] = useState<RoastSettings>(DEFAULT_ROAST_SETTINGS);
  const [line, setLine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<ComponentRef<typeof View>>(null);

  useEffect(() => {
    loadRoastSettings(db).then(setSettings).catch(() => {});
  }, [db]);

  async function update(next: RoastSettings) {
    setSettings(next);
    await saveRoastSettings(db, next);
    // Memes are scheduled ahead as notifications, so any change re-plans the week.
    await scheduleMemes(db).catch(() => {});
  }

  async function toggleMemes(on: boolean) {
    if (on && !(await ensureNotificationPermission())) {
      toast({ message: 'Allow notifications for Finora in Settings to get memes.', tone: 'error', action: { label: 'Open', onPress: () => void Linking.openSettings() } });
      return;
    }
    await update({ ...settings, memes: on });
  }

  async function another() {
    setBusy(true);
    try {
      setLine(await getFlavour({ kind: 'meme', language: settings.language }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Roast & memes' }} />
      <Text tone="muted">Light-hearted nudges about money. They are friendly, never preachy, and you can turn them off any time.</Text>

      <Card padded={false}>
        <ListRow
          title="Roast mode"
          subtitle="A friendly tease after a spending streak, such as your 4th delivery order of the week"
          right={<Switch value={settings.roast} onValueChange={(on) => void update({ ...settings, roast: on })} trackColor={{ true: t.primary, false: t.borderStrong }} thumbColor="#FFFFFF" accessibilityLabel="Roast mode" />}
        />
        <ListRow
          title="Money memes"
          subtitle={`A funny one-liner ${settings.memesPerDay === 1 ? 'once' : `${settings.memesPerDay} times`} a day at random moments, never in quiet hours`}
          right={<Switch value={settings.memes} onValueChange={(on) => void toggleMemes(on)} trackColor={{ true: t.primary, false: t.borderStrong }} thumbColor="#FFFFFF" accessibilityLabel="Money memes" />}
        />
      </Card>

      <View style={styles.block}>
        <Text variant="caption" tone="muted">
          Language
        </Text>
        <Segmented options={LANGUAGES} value={settings.language} onChange={(language) => void update({ ...settings, language })} />
      </View>

      <View style={styles.block}>
        <Text variant="caption" tone="muted">
          Memes per day
        </Text>
        <Segmented
          options={MEMES_PER_DAY_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
          value={String(settings.memesPerDay)}
          onChange={(v) => void update({ ...settings, memesPerDay: MEMES_PER_DAY_CHOICES.find((n) => String(n) === v) ?? 1 })}
        />
      </View>

      <Text tone="muted" variant="caption">
        Quiet hours from Settings are always respected. When you are signed in, Gemini writes fresh lines; otherwise Finora uses its own collection.
      </Text>

      <Button title={line ? 'Another one' : 'Show me one now'} icon="laugh" variant="secondary" loading={busy} onPress={() => void another()} />
      {line && (
        <>
          <ShareCard cardRef={cardRef} eyebrow="Money meme" headline={line} />
          <Button title="Share this card" icon="share-2" onPress={() => void shareCard(cardRef, `${line}\n\n— Finora`)} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.xs + 2 },
});
