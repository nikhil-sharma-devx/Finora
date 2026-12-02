import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { listCategories } from '@/db/repository';
import { formatDay } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import {
  answerCounts,
  answerReview,
  getWorthThreshold,
  listDueReviews,
  listRegrets,
  regretTotal,
  setWorthThreshold,
  type ReviewItem,
  type WorthAnswer,
} from '@/features/worth-it/reviews';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, Screen, SectionHeader, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function WorthItScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const { data } = useLiveQuery(async (database) => {
    const [due, regrets, counts, threshold, categories] = await Promise.all([
      listDueReviews(database),
      listRegrets(database),
      answerCounts(database),
      getWorthThreshold(database),
      listCategories(database, { includeArchived: true }),
    ]);
    return { due, regrets, counts, threshold, categoryNames: new Map(categories.map((c) => [c.id, c.name])) };
  }, []);

  const label = (item: ReviewItem) => item.note || (item.categoryId ? data?.categoryNames.get(item.categoryId) : null) || 'Expense';

  async function answer(item: ReviewItem, value: WorthAnswer) {
    await answerReview(db, item.transactionId, value);
    toast({ message: value === 'no' ? 'Added to your regret list' : value === 'yes' ? 'Good spend' : 'Noted' });
  }

  const answered = data ? data.counts.yes + data.counts.meh + data.counts.no : 0;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Was it worth it?' }} />
      <Text tone="muted">Two days after a bigger spend, look back on it. Over time you see what is really worth your money.</Text>

      <SectionHeader title={data && data.due.length > 0 ? `Waiting for your answer (${data.due.length})` : 'Waiting for your answer'} />
      {data && data.due.length === 0 ? (
        <EmptyState
          icon="scale"
          title="Nothing to look back on"
          message={`Spends of ${money(data.threshold)} or more show up here two days later, for 30 days.`}
        />
      ) : (
        <Card padded={false} style={styles.list}>
          {data?.due.map((item, i) => (
            <View key={item.transactionId}>
              {i > 0 && <Divider />}
              <View style={styles.item}>
                <View style={styles.row}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {label(item)}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {formatDay(item.occurredOn)}
                    </Text>
                  </View>
                  <Text variant="bodyStrong" tabular>
                    {money(item.amountMinor)}
                  </Text>
                </View>
                <View style={styles.row}>
                  <Button title="Worth it" size="md" onPress={() => void answer(item, 'yes')} style={styles.flex} />
                  <Button title="Meh" size="md" variant="secondary" onPress={() => void answer(item, 'meh')} style={styles.flex} />
                  <Button title="Not worth it" size="md" variant="danger" onPress={() => void answer(item, 'no')} style={styles.flex} />
                </View>
              </View>
            </View>
          ))}
        </Card>
      )}

      <SectionHeader title="Regret list" />
      {data && data.regrets.length === 0 ? (
        <Card>
          <Text tone="muted">
            {answered === 0 ? 'Nothing here yet. Spends you call "not worth it" collect here.' : 'No regrets so far. Nice.'}
          </Text>
        </Card>
      ) : (
        <>
          <Card>
            <Text variant="caption" tone="muted">
              Spent on things that were not worth it
            </Text>
            <Text variant="headline" tabular color={t.expense}>
              {money(regretTotal(data?.regrets ?? []))}
            </Text>
            {data && answered > 0 && (
              <Text variant="caption" tone="muted">
                {data.counts.yes} worth it · {data.counts.meh} meh · {data.counts.no} not worth it
              </Text>
            )}
          </Card>
          <Card padded={false} style={styles.list}>
            {data?.regrets.map((item, i) => (
              <View key={item.transactionId}>
                {i > 0 && <Divider />}
                <View style={[styles.item, styles.row]}>
                  <View style={styles.flex}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {label(item)}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {formatDay(item.occurredOn)}
                    </Text>
                  </View>
                  <Text variant="bodyStrong" tabular>
                    {money(item.amountMinor)}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      )}

      <SectionHeader title="Settings" />
      {data && <ThresholdCard initialMinor={data.threshold} />}
    </Screen>
  );
}

function ThresholdCard({ initialMinor }: { initialMinor: number }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const [text, setText] = useState(minorToPlain(initialMinor));

  async function save() {
    const minor = parseAmountToMinor(text);
    try {
      if (minor === null) throw new Error('Enter an amount greater than zero.');
      await setWorthThreshold(db, minor);
      toast({ message: 'Saved' });
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Card>
      <TextField
        label="Ask me about spends of at least"
        value={text}
        onChangeText={setText}
        prefix={currencySymbol(currency)}
        keyboardType="decimal-pad"
        helper="Only expenses at or above this amount are looked back on."
      />
      <Button title="Save" variant="secondary" size="md" onPress={() => void save()} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.lg, gap: 0 },
  item: { paddingVertical: space.md, gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
