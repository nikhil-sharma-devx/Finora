import { useRef, type ComponentRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/ui/primitives';
import { space } from '@/ui/theme';

import { ShareCard, shareCard } from './share-card';

/** A share card with its own Share button, so each card on a screen can be sent on its own. */
export function ShareableCard({ eyebrow, headline, lines }: { eyebrow?: string; headline: string; lines?: readonly string[] }) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const text = [eyebrow, headline, ...(lines ?? []), '— Finora'].filter(Boolean).join('\n');
  return (
    <View style={styles.wrap}>
      <ShareCard cardRef={ref} eyebrow={eyebrow} headline={headline} lines={lines} />
      <Button title="Share" icon="share-2" variant="secondary" size="md" onPress={() => void shareCard(ref, text)} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
});
