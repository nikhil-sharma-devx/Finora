/**
 * Gate in front of every AI call: signed-out users are offered sign-in, and
 * the first use of each AI feature asks for consent once (remembered in the
 * settings table).
 */
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { getSetting, setSetting } from '@/db/repository';
import { useAuth } from '@/features/auth/auth-context';
import { Icon, type IconName } from '@/ui/icon';
import { Button, IconBadge, Text } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space, useTheme } from '@/ui/theme';

export type AiFeature = 'voice' | 'query';

const CONSENT_KEY: Record<AiFeature, string> = { voice: 'ai_consent_voice', query: 'ai_consent_query' };

const COPY: Record<AiFeature, { title: string; sign: string; points: { icon: IconName; text: string }[] }> = {
  voice: {
    title: 'Add by voice',
    sign: 'Sign in to add transactions by voice. Voice entry uses Finora’s server, which needs an account.',
    points: [
      { icon: 'send', text: 'Your recording is sent to Google Gemini through Finora’s server to turn it into transactions.' },
      { icon: 'shield-check', text: 'The audio is not stored by Finora, and it is deleted from your phone right after.' },
      { icon: 'tags', text: 'Your category and account names are sent with it, so the right ones can be picked. Balances and history are not.' },
      { icon: 'circle-check', text: 'Nothing is saved until you check and confirm each entry.' },
    ],
  },
  query: {
    title: 'Ask with AI',
    sign: 'Sign in to ask questions in your own words. Simple questions still work offline without an account.',
    points: [
      { icon: 'send', text: 'Your question is sent to Google Gemini through Finora’s server to turn it into a search.' },
      { icon: 'shield-check', text: 'The question is not stored. Your transactions and amounts never leave your phone: the search runs on it.' },
      { icon: 'tags', text: 'Your category and account names are sent with it, so the right ones can be matched.' },
    ],
  },
};

export function useAiGate(): { ensure: (feature: AiFeature) => Promise<boolean>; element: ReactNode } {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const t = useTheme();
  const [asking, setAsking] = useState<AiFeature | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ensure = useCallback(
    async (feature: AiFeature): Promise<boolean> => {
      if (!user) {
        Alert.alert('Sign in to use AI', COPY[feature].sign, [
          { text: 'Not now', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/sign-in') },
        ]);
        return false;
      }
      if ((await getSetting(db, CONSENT_KEY[feature])) === '1') return true;
      resolver.current?.(false);
      return new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setAsking(feature);
      });
    },
    [db, user],
  );

  const finish = useCallback(
    async (ok: boolean) => {
      const feature = asking;
      setAsking(null);
      if (ok && feature) await setSetting(db, CONSENT_KEY[feature], '1').catch(() => {});
      resolver.current?.(ok);
      resolver.current = null;
    },
    [asking, db],
  );

  const copy = asking ? COPY[asking] : null;
  const element = (
    <Sheet visible={asking !== null} title={copy?.title ?? ''} onClose={() => void finish(false)}>
      <View style={styles.hero}>
        <IconBadge icon="sparkles" color={t.primary} size={52} />
        <Text variant="headline" center>
          Before you start
        </Text>
      </View>
      {copy?.points.map((p) => (
        <View key={p.text} style={styles.point}>
          <Icon name={p.icon} size={18} color={t.primary} />
          <Text tone="muted" style={styles.flex}>
            {p.text}
          </Text>
        </View>
      ))}
      <Button title="Continue" onPress={() => void finish(true)} style={styles.button} />
      <Button title="Not now" variant="ghost" onPress={() => void finish(false)} />
    </Sheet>
  );

  return { ensure, element };
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { alignItems: 'center', gap: space.sm, paddingBottom: space.sm },
  point: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  button: { marginTop: space.sm },
});
