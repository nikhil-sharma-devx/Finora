import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { formatDay } from '@/domain/dates';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { ShareableCard } from '@/features/share-card/shareable-card';
import { DEFAULT_SNAPSHOT_LABEL, deleteSnapshot, listSnapshots, takeSnapshot, type Snapshot } from '@/features/snapshot/snapshot';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, EmptyState, Screen, Skeleton, Text, TextField } from '@/ui/primitives';
import { space } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function SnapshotScreen() {
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const [label, setLabel] = useState(DEFAULT_SNAPSHOT_LABEL);
  const [busy, setBusy] = useState(false);
  const { data: snapshots, reload } = useLiveQuery(listSnapshots, []);

  async function freeze() {
    setBusy(true);
    try {
      await takeSnapshot(db, label);
      toast({ message: 'Snapshot saved' });
      reload();
    } catch (e) {
      Alert.alert('Could not save the snapshot', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function remove(snapshot: Snapshot) {
    Alert.alert('Delete this snapshot?', `“${snapshot.label}” from ${formatDay(snapshot.takenOn)} will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deleteSnapshot(db, snapshot.id).then(reload),
      },
    ]);
  }

  const oldest = snapshots && snapshots.length > 1 ? snapshots[snapshots.length - 1] : null;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Year 1 snapshot' }} />
      <Text tone="muted">
        Freeze where your money stands today: the last 12 months, your net worth and your top spending. In a few years it shows how far you have come.
      </Text>
      <Card>
        <TextField label="Name this snapshot" value={label} onChangeText={setLabel} maxLength={40} />
        <Button title="Freeze today's picture" icon="flag" onPress={() => void freeze()} loading={busy} />
      </Card>

      {!snapshots ? (
        <Skeleton height={160} />
      ) : snapshots.length === 0 ? (
        <EmptyState icon="flag" title="No snapshots yet" message="Your first one is the most valuable: it marks where you started." />
      ) : (
        snapshots.map((s) => {
          const growth = oldest && s.id !== oldest.id ? s.data.netWorthMinor - oldest.data.netWorthMinor : null;
          return (
            <View key={s.id} style={styles.item}>
              <ShareableCard
                eyebrow={`${s.label} · ${formatDay(s.takenOn)}`}
                headline={`Net worth ${money(s.data.netWorthMinor)}`}
                lines={[
                  `Last 12 months: earned ${money(s.data.earnedMinor)}, spent ${money(s.data.spentMinor)}${s.data.savingsRatePct !== null ? `, saved ${s.data.savingsRatePct}%` : ''}.`,
                  ...(s.data.topCategories.length > 0 ? [`Top spending: ${s.data.topCategories.map((c) => c.name).join(', ')}.`] : []),
                  ...(growth !== null ? [`Since “${oldest!.label}”: net worth ${growth >= 0 ? 'up' : 'down'} ${money(Math.abs(growth))}.`] : []),
                ]}
              />
              <Button title="Delete" icon="trash-2" variant="ghost" size="md" onPress={() => remove(s)} />
            </View>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  item: { gap: space.xs },
});
