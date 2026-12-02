import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';

import { todayIso } from '@/domain/dates';
import { formatWeek, isMood, MOODS, weekStartOf, type JournalEntry } from '@/features/journal/journal';
import { isJournalReminderOn, setJournalReminder } from '@/features/journal/reminder';
import { deleteJournalEntry, JOURNAL_FIELD_MAX, listJournalEntries, saveJournalEntry } from '@/features/journal/repository';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Chip, Divider, EmptyState, IconButton, ListRow, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const moodLabel = (id: string) => MOODS.find((m) => m.id === id)?.label ?? '';

export default function JournalScreen() {
  const weekStart = weekStartOf(todayIso());
  const { data } = useLiveQuery(async (database) => ({ entries: await listJournalEntries(database), reminder: await isJournalReminderOn(database) }), []);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Weekly journal' }} />
      <Text tone="muted">One line a week about money and how it made you feel. After six months it tells you a lot.</Text>
      {data ? <JournalBody weekStart={weekStart} entries={data.entries} reminderOn={data.reminder} /> : <Skeleton height={220} />}
    </Screen>
  );
}

function JournalBody({ weekStart, entries, reminderOn }: { weekStart: string; entries: JournalEntry[]; reminderOn: boolean }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const thisWeek = entries.find((e) => e.weekStart === weekStart);
  const past = entries.filter((e) => e.weekStart !== weekStart);

  // Mounted once the entries have loaded, so the form starts from this week's saved entry.
  const [spentOn, setSpentOn] = useState(thisWeek?.spentOn ?? '');
  const [feeling, setFeeling] = useState(thisWeek?.feeling ?? '');
  const [mood, setMood] = useState(thisWeek?.mood ?? '');
  const [saving, setSaving] = useState(false);
  const [reminder, setReminder] = useState(reminderOn);

  async function save() {
    setSaving(true);
    try {
      await saveJournalEntry(db, { weekStart, spentOn, feeling, mood });
      toast({ message: thisWeek ? 'Entry updated' : 'Entry saved' });
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleReminder(on: boolean) {
    const result = await setJournalReminder(db, on);
    setReminder(result);
    if (on && !result) Alert.alert('Notifications are off', 'Allow notifications for Finora in your phone settings to get the Sunday reminder.');
  }

  function remove(entry: JournalEntry) {
    Alert.alert('Delete this entry?', formatWeek(entry.weekStart), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteJournalEntry(db, entry.id) },
    ]);
  }

  return (
    <>
      <Card>
        <Text variant="caption" tone="muted">
          This week · {formatWeek(weekStart)}
        </Text>
        <TextField label="This week I spent on" value={spentOn} onChangeText={setSpentOn} placeholder="e.g. a trip home and too much food delivery" maxLength={JOURNAL_FIELD_MAX} multiline />
        <TextField label="and I feel" value={feeling} onChangeText={setFeeling} placeholder="e.g. okay, but I want to save more" maxLength={JOURNAL_FIELD_MAX} multiline />
        <View style={styles.chips}>
          {MOODS.map((m) => (
            <Chip key={m.id} label={m.label} selected={mood === m.id} onPress={() => setMood(mood === m.id ? '' : m.id)} />
          ))}
        </View>
        <Button title={thisWeek ? 'Update entry' : 'Save entry'} onPress={() => void save()} loading={saving} />
      </Card>

      <Card padded={false} style={styles.list}>
        <ListRow
          title="Sunday reminder"
          subtitle="A nudge at 8 pm every Sunday, outside your quiet hours"
          right={
            <Switch
              value={reminder}
              onValueChange={(on) => void toggleReminder(on)}
              trackColor={{ true: t.primary, false: t.borderStrong }}
              thumbColor="#FFFFFF"
              accessibilityLabel="Sunday reminder"
            />
          }
        />
      </Card>

      <SectionHeader title="Past weeks" />
      {past.length === 0 ? (
        <EmptyState icon="notebook-pen" title="No past entries yet" message="Your earlier weeks will collect here." />
      ) : (
        <Card padded={false} style={styles.list}>
          {past.map((entry, i) => (
            <View key={entry.id}>
              {i > 0 && <Divider />}
              <View style={styles.entry}>
                <View style={styles.flex}>
                  <Text variant="caption" tone="muted">
                    {formatWeek(entry.weekStart)}
                    {isMood(entry.mood) ? ` · ${moodLabel(entry.mood)}` : ''}
                  </Text>
                  {entry.spentOn !== '' && <Text>I spent on {entry.spentOn}</Text>}
                  {entry.feeling !== '' && <Text tone="muted">I feel {entry.feeling}</Text>}
                </View>
                <IconButton icon="trash-2" label="Delete entry" variant="plain" size={32} onPress={() => remove(entry)} />
              </View>
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  list: { paddingHorizontal: space.lg, gap: 0 },
  entry: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, paddingVertical: space.md },
});
