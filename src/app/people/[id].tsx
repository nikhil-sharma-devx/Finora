import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AccountSelect } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { deletePerson, deleteSettlement, listPeople, personActivity, recordSettlement } from '@/db/splits-repository';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { UdhaarReminderButton } from '@/features/splits/udhaar-reminder';
import { useLiveQuery } from '@/lib/use-live-query';
import { DateField } from '@/ui/date-field';
import { Button, Card, Divider, EmptyState, IconButton, ListRow, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();
  const money = useFormatMoney();

  const { data, loading } = useLiveQuery(
    async (database) => {
      const [people, activity, accounts] = await Promise.all([listPeople(database), personActivity(database, id), listAccounts(database, todayIso())]);
      const person = people.find((p) => p.id === id) ?? null;
      return person ? { person, activity, accounts } : null;
    },
    [id],
  );

  const [settling, setSettling] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso);
  // A plain udhar entry: money you gave or took with no bill behind it.
  const [udhar, setUdhar] = useState<'gave' | 'took' | null>(null);
  const [udharNote, setUdharNote] = useState('');

  if (loading) {
    return (
      <Screen edges={[]}>
        <Skeleton height={120} radius={radius.lg} />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen edges={[]}>
        <EmptyState icon="user" title="Person not found" message="They may have been removed on another device." />
      </Screen>
    );
  }

  const { person, activity, accounts } = data;
  const owesYou = person.balanceMinor > 0;
  const amount = parseAmountToMinor(amountText);

  function openSettle() {
    setAmountText(person.balanceMinor !== 0 ? minorToPlain(Math.abs(person.balanceMinor)) : '');
    setAccountId(accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? null);
    setDate(todayIso());
    setSettling(true);
  }

  async function settle() {
    if (!amount || amount <= 0) return;
    try {
      // If they owed you, they're paying you (+); otherwise you're paying them (−).
      await recordSettlement(db, { personId: person.id, amountMinor: owesYou ? amount : -amount, occurredOn: date, accountId });
      setSettling(false);
      toast({ message: 'Settlement recorded' });
    } catch (e) {
      Alert.alert('Could not record', e instanceof Error ? e.message : String(e));
    }
  }

  function openUdhar(kind: 'gave' | 'took') {
    setAmountText('');
    setUdharNote('');
    setAccountId(null);
    setDate(todayIso());
    setUdhar(kind);
  }

  async function saveUdhar() {
    if (!udhar || !amount || amount <= 0) return;
    try {
      // Giving money is "you paid them" (−), so they owe you more; taking it is "they paid you" (+).
      await recordSettlement(db, { personId: person.id, amountMinor: udhar === 'gave' ? -amount : amount, occurredOn: date, accountId, note: udharNote });
      setUdhar(null);
      toast({ message: udhar === 'gave' ? 'Udhar given noted' : 'Udhar taken noted' });
    } catch (e) {
      Alert.alert('Could not record', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmRemove() {
    Alert.alert(`Remove ${person.name}?`, 'Their past splits stay in your history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await deletePerson(db, person.id);
            router.back();
          } catch (e) {
            Alert.alert('Could not remove', e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen
        options={{ title: person.name, headerRight: () => <IconButton icon="trash-2" label={`Remove ${person.name}`} variant="plain" onPress={confirmRemove} /> }}
      />
      <View style={[styles.hero, { backgroundColor: t.hero }]}>
        <Text variant="caption" color={t.heroMuted}>
          {person.balanceMinor === 0 ? 'All settled up' : owesYou ? `${person.name} owes you` : `You owe ${person.name}`}
        </Text>
        <Text variant="display" color={t.heroText} tabular>
          {money(Math.abs(person.balanceMinor), currency)}
        </Text>
      </View>

      <View style={styles.actions}>
        <Button title="Split a bill" icon="plus" variant="secondary" onPress={() => router.push({ pathname: '/split-form', params: { personId: person.id } })} style={styles.flex} />
        <Button title="Settle up" icon="circle-check" onPress={openSettle} disabled={person.balanceMinor === 0} style={styles.flex} />
      </View>
      <View style={styles.actions}>
        <Button title="I gave udhar" icon="arrow-up-right" variant="secondary" onPress={() => openUdhar('gave')} style={styles.flex} />
        <Button title="I took udhar" icon="arrow-down-left" variant="secondary" onPress={() => openUdhar('took')} style={styles.flex} />
      </View>
      {owesYou && <UdhaarReminderButton personName={person.name} amountMinor={person.balanceMinor} currency={currency} />}

      <SectionHeader title="History" />
      <Card padded={false} style={styles.list}>
        {activity.length === 0 ? (
          <EmptyState icon="receipt" title="Nothing yet" message={`Bills you split and udhar you give or take with ${person.name} appear here.`} />
        ) : (
          activity.map((a, i) => (
            <View key={`${a.type}-${a.id}`}>
              {i > 0 && <Divider />}
              <ListRow
                title={a.title}
                subtitle={formatDay(a.occurredOn)}
                right={
                  <Text variant="bodyStrong" tabular color={a.deltaMinor > 0 ? t.income : t.expense}>
                    {a.deltaMinor > 0 ? '+' : '−'}
                    {money(Math.abs(a.deltaMinor), currency)}
                  </Text>
                }
                onPress={() => {
                  if (a.type === 'split') router.push({ pathname: '/split-form', params: { id: a.id } });
                  else
                    Alert.alert('Delete this settlement?', 'Its transfer is removed too.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Delete', style: 'destructive', onPress: () => void deleteSettlement(db, a.id) },
                    ]);
                }}
              />
            </View>
          ))
        )}
      </Card>
      <Text variant="caption" tone="subtle" center>
        + means {person.name} owes you more, − means less (or that you owe them).
      </Text>

      <Sheet visible={udhar !== null} title={udhar === 'gave' ? `You gave ${person.name}` : `You took from ${person.name}`} onClose={() => setUdhar(null)}>
        <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" />
        <TextField label="What for? (optional)" value={udharNote} onChangeText={setUdharNote} placeholder="e.g. Cash for tickets" maxLength={80} />
        <AccountSelect label={udhar === 'gave' ? 'Paid from' : 'Received in'} accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="Cash / not tracked" />
        <DateField label="Date" value={date} onChange={setDate} maximumDate={todayIso()} />
        <Button title="Save udhar" onPress={saveUdhar} disabled={!amount || amount <= 0} />
      </Sheet>

      <Sheet visible={settling} title={owesYou ? `${person.name} paid you` : `You paid ${person.name}`} onClose={() => setSettling(false)}>
        <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" />
        <AccountSelect label={owesYou ? 'Received in' : 'Paid from'} accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="Cash / not tracked" />
        <DateField label="Date" value={date} onChange={setDate} maximumDate={todayIso()} />
        <Button title="Record settlement" onPress={settle} disabled={!amount || amount <= 0} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  actions: { flexDirection: 'row', gap: space.md },
  list: { paddingHorizontal: space.lg, gap: 0 },
});
