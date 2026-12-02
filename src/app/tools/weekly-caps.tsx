import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { formatDay, formatTime, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { capMessage, capTone, DEFAULT_FOOD_KEYWORDS, daysLeftInWeek, dedupeKeywords, normalizeKeyword, type FoodCap } from '@/features/weekly-caps/food-cap';
import { clearFoodCap, loadFoodCap, saveFoodCap, weekStatus, type WeekStatus } from '@/features/weekly-caps/food-cap-repository';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Chip, Divider, ListRow, ProgressBar, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function WeeklyCapScreen() {
  const { data, loading } = useLiveQuery(async (database) => ({ cap: await loadFoodCap(database), status: await weekStatus(database, todayIso()) }), []);

  if (loading || !data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Food delivery cap' }} />
        <Skeleton height={140} radius={radius.lg} />
      </Screen>
    );
  }
  return <CapEditor data={data} />;
}

function CapEditor({ data }: { data: { cap: FoodCap | null; status: WeekStatus | null } }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  // Starts from what is saved; later changes are the user's own edits.
  const [capText, setCapText] = useState(() => (data.cap ? minorToPlain(data.cap.capMinor) : ''));
  const [keywords, setKeywords] = useState<string[]>(() => data.cap?.keywords ?? [...DEFAULT_FOOD_KEYWORDS]);
  const [newWord, setNewWord] = useState('');
  const [saving, setSaving] = useState(false);

  const capMinor = parseAmountToMinor(capText);
  const valid = capMinor !== null && capMinor > 0 && keywords.length > 0;
  const format = (minor: number) => money(minor, currency);
  const status = data.status;
  const tone = status ? capTone(status.ratio) : 'ok';
  const color = tone === 'over' ? t.expense : tone === 'warning' ? t.warning : t.primary;

  function addWord() {
    const word = normalizeKeyword(newWord);
    if (word === '') return;
    setKeywords((k) => dedupeKeywords([...k, word]));
    setNewWord('');
  }

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      await saveFoodCap(db, { capMinor: capMinor!, keywords });
      toast({ message: 'Weekly cap saved' });
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function confirmClear() {
    Alert.alert('Remove the weekly cap?', 'Your transactions are not changed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await clearFoodCap(db);
          setCapText('');
          setKeywords([...DEFAULT_FOOD_KEYWORDS]);
          toast({ message: 'Cap removed' });
        },
      },
    ]);
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Food delivery cap' }} />
      <Text tone="muted">
        Set a weekly limit for food delivery (Monday to Sunday). Finora counts any expense whose note mentions one of the apps below, and nudges you at 70% and when you hit the cap.
      </Text>

      {status && (
        <Card>
          <Text variant="caption" tone="muted">
            This week
          </Text>
          <Text variant="headline" tabular>
            {format(status.spentMinor)} <Text tone="muted">of {format(status.cap.capMinor)}</Text>
          </Text>
          <ProgressBar value={status.ratio} color={color} />
          <Text variant="caption" tone={tone === 'over' ? 'expense' : 'muted'}>
            {capMessage(status.spentMinor, status.cap.capMinor, daysLeftInWeek(todayIso()), format)}
          </Text>
        </Card>
      )}

      <TextField label="Weekly limit" large prefix={currencySymbol(currency)} value={capText} onChangeText={setCapText} placeholder="0" keyboardType="decimal-pad" />

      <View style={styles.block}>
        <Text variant="caption" tone="muted">
          Counts a spend when its note mentions
        </Text>
        <View style={styles.wrap}>
          {keywords.map((k) => (
            <Chip key={k} label={`${k}  ✕`} selected onPress={() => setKeywords((all) => all.filter((x) => x !== k))} />
          ))}
        </View>
        <View style={styles.addRow}>
          <View style={styles.flex}>
            <TextField value={newWord} onChangeText={setNewWord} placeholder="Add an app or word" maxLength={30} onSubmitEditing={addWord} />
          </View>
          <Button title="Add" size="md" variant="secondary" onPress={addWord} disabled={newWord.trim() === ''} />
        </View>
      </View>

      <Button title={data.cap ? 'Save changes' : 'Set weekly cap'} onPress={() => void save()} disabled={!valid} loading={saving} />
      {data.cap && <Button title="Remove cap" variant="ghost" onPress={confirmClear} />}

      {status && (
        <>
          <SectionHeader title="This week's orders" />
          <Card padded={false} style={styles.list}>
            {status.orders.length === 0 ? (
              <Text tone="muted" style={styles.empty}>
                No food delivery logged this week.
              </Text>
            ) : (
              status.orders.map((o, i) => (
                <View key={o.id}>
                  {i > 0 && <Divider />}
                  <ListRow
                    title={o.note}
                    subtitle={`${formatDay(o.occurredOn)}${o.occurredTime ? ` · ${formatTime(o.occurredTime)}` : ''}`}
                    right={
                      <Text variant="bodyStrong" tabular>
                        {format(o.amountMinor)}
                      </Text>
                    }
                  />
                </View>
              ))
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  addRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  list: { paddingHorizontal: space.lg, gap: 0 },
  empty: { padding: space.lg },
});
