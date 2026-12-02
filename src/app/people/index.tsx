import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { listPeople, savePerson } from '@/db/splits-repository';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, IconBadge, ListRow, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';

export default function PeopleScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const { currency } = useSettings();
  const money = useFormatMoney();
  const { data } = useLiveQuery(listPeople, []);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const owedToYou = (data ?? []).filter((p) => p.balanceMinor > 0).reduce((s, p) => s + p.balanceMinor, 0);
  const youOwe = (data ?? []).filter((p) => p.balanceMinor < 0).reduce((s, p) => s - p.balanceMinor, 0);

  async function add() {
    try {
      await savePerson(db, name);
      setName('');
      setAdding(false);
    } catch (e) {
      Alert.alert('Could not add', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Screen edges={[]}>
      {!data ? (
        <Skeleton height={120} radius={radius.lg} />
      ) : data.length === 0 ? (
        <Card>
          <EmptyState
            icon="users"
            title="Split bills with friends"
            message="Record shared dinners, trips and rent. Finora counts only your share as spending and keeps track of who owes whom."
            action="Split a bill"
            onAction={() => router.push('/split-form')}
          />
        </Card>
      ) : (
        <>
          <View style={styles.totals}>
            <Card style={styles.flex}>
              <Text variant="caption" tone="muted">
                You are owed
              </Text>
              <Text variant="title" tone="income" tabular>
                {money(owedToYou, currency)}
              </Text>
            </Card>
            <Card style={styles.flex}>
              <Text variant="caption" tone="muted">
                You owe
              </Text>
              <Text variant="title" tabular color={youOwe > 0 ? t.expense : undefined}>
                {money(youOwe, currency)}
              </Text>
            </Card>
          </View>

          <Button title="Split a bill" icon="plus" onPress={() => router.push('/split-form')} />

          <SectionHeader title="People" action="Add person" onAction={() => setAdding(true)} />
          <Card padded={false} style={styles.list}>
            {data.map((p, i) => (
              <View key={p.id}>
                {i > 0 && <Divider inset={52} />}
                <ListRow
                  left={<IconBadge icon="user" color={p.balanceMinor > 0 ? t.income : p.balanceMinor < 0 ? t.expense : t.textMuted} />}
                  title={p.name}
                  subtitle={p.balanceMinor > 0 ? 'Owes you' : p.balanceMinor < 0 ? 'You owe' : 'Settled up'}
                  right={
                    p.balanceMinor !== 0 ? (
                      <Text variant="bodyStrong" tabular color={p.balanceMinor > 0 ? t.income : t.expense}>
                        {money(Math.abs(p.balanceMinor), currency)}
                      </Text>
                    ) : undefined
                  }
                  chevron
                  onPress={() => router.push({ pathname: '/people/[id]', params: { id: p.id } })}
                />
              </View>
            ))}
          </Card>
        </>
      )}

      <Sheet visible={adding} title="Add a person" onClose={() => setAdding(false)}>
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Rahul" autoFocus maxLength={80} onSubmitEditing={add} />
        <Button title="Add" onPress={add} disabled={name.trim() === ''} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  totals: { flexDirection: 'row', gap: space.md },
  list: { paddingHorizontal: space.lg, gap: 0 },
});
