/**
 * A card that can be shared as a picture (the roast card, Finora Wrapped). The card is an ordinary view that
 * is captured to a PNG and handed to the system share sheet; if capturing or sharing is not possible it falls
 * back to sharing the plain text, so a share never silently does nothing.
 */
import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { withAppLockPaused } from '@/features/lock/lock-pause';
import { Text } from '@/ui/primitives';
import { radius, space } from '@/ui/theme';

/** The ref a card view is captured from: `useRef<ComponentRef<typeof View>>(null)`. */
export type CardRef = RefObject<ComponentRef<typeof View> | null>;

/** Fixed colours: a shared picture should look the same whatever theme the sender uses. */
export const CARD_COLORS = { background: '#0F3D3A', accent: '#7EE2C9', text: '#FFFFFF', muted: '#A9CFC8' } as const;

export function ShareCard({
  cardRef,
  eyebrow,
  headline,
  lines = [],
  footer = 'Finora · my money, my way',
}: {
  cardRef: CardRef;
  eyebrow?: string;
  headline: string;
  lines?: readonly string[];
  footer?: string;
}) {
  return (
    <View ref={cardRef} collapsable={false} style={styles.card}>
      {eyebrow && (
        <Text variant="caption" color={CARD_COLORS.accent} style={styles.eyebrow}>
          {eyebrow}
        </Text>
      )}
      <Text variant="title" color={CARD_COLORS.text} style={styles.headline}>
        {headline}
      </Text>
      {lines.map((line) => (
        <Text key={line} color={CARD_COLORS.muted}>
          {line}
        </Text>
      ))}
      <Text variant="caption" color={CARD_COLORS.accent} style={styles.footer}>
        {footer}
      </Text>
    </View>
  );
}

/** Shares the card as a PNG, or `fallbackText` as plain text when a picture cannot be made. Returns whether a picture was shared. */
export async function shareCard(cardRef: CardRef, fallbackText: string): Promise<boolean> {
  try {
    const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
    if (await Sharing.isAvailableAsync()) {
      await withAppLockPaused(() => Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share from Finora' }));
      return true;
    }
  } catch {
    // Fall through to text.
  }
  await withAppLockPaused(() => Share.share({ message: fallbackText }));
  return false;
}

const styles = StyleSheet.create({
  card: { backgroundColor: CARD_COLORS.background, borderRadius: radius.xl, padding: space.xxl, gap: space.md },
  eyebrow: { letterSpacing: 1.2, textTransform: 'uppercase' },
  headline: { lineHeight: 32 },
  footer: { marginTop: space.lg },
});
