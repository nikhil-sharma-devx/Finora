import { router, Stack, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { listAccounts } from '@/db/accounts-repository';
import { listPeople } from '@/db/splits-repository';
import { formatMonth, todayIso } from '@/domain/dates';
import { AlreadyLoggedError, loadArrangement, loadUpiMap, logMonth, removeArrangement } from '@/features/flatmates/flatmates-store';
import { RentSetupForm } from '@/features/flatmates/rent-setup-form';
import { flatmateBalances, type FlatmateBalance } from '@/features/flatmates/rent-split';
import { SettleSheet } from '@/features/flatmates/settle-sheet';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, ListRow, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function FlatmatesScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const [editing, setEditing] = useState(false);
  const [settling, setSettling] = useState<FlatmateBalance | null>(null);
  const [logging, setLogging] = useState(false);

  const { data, loading } = useLiveQuery(async (database) => {
    const [arrangement, people, accounts, upi] = await Promise.all([loadArrangement(database), listPeople(database), listAccounts(database, todayIso()), loadUpiMap(database)]);
    return { arrangement, people, accounts, upi };
  }, []);

  if (loading || !data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Rent & flatmates' }} />
        <Skeleton height={140} radius={radius.lg} />
      </Screen>
    );
  }

  const { arrangement, people, accounts, upi } = data;
  const month = todayIso().slice(0, 7);

  if (!arrangement || editing) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: arrangement ? 'Edit shared rent' : 'Rent & flatmates' }} />
        {!arrangement && <Text tone="muted">Split rent or bills with flatmates. Finora reminds you each month and keeps track of who owes whom, using your shared expenses.</Text>}
        <RentSetupForm initial={arrangement} people={people} accounts={accounts} onDone={() => setEditing(false)} />
      </Screen>
    );
  }

  const balances = flatmateBalances(people, arrangement);
  const loggedThisMonth = Boolean(arrangement.logged[month]);
  const payerName = arrangement.paidBy === 'me' ? 'You' : (people.find((p) => p.id === arrangement.paidBy)?.name ?? 'A flatmate');

  async function log() {
    setLogging(true);
    try {
      await logMonth(db, month);
      toast({ message: `${formatMonth(month)} logged` });
    } catch (e) {
      if (!(e instanceof AlreadyLoggedError)) Alert.alert('Could not log', e instanceof Error ? e.message : String(e));
    } finally {
      setLogging(false);
    }
  }

  function confirmRemove() {
    Alert.alert('Stop this shared rent?', 'The monthly reminder is removed. Past shared expenses and balances stay in your history.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => void removeArrangement(db) },
    ]);
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Rent & flatmates' }} />
      <View style={[styles.hero, { backgroundColor: t.hero }]}>
        <Text variant="caption" color={t.heroMuted}>
          {arrangement.title} · due on day {arrangement.dueDay} · {payerName} pay{arrangement.paidBy === 'me' ? '' : 's'} the landlord
        </Text>
        <Text variant="display" color={t.heroText} tabular>
          {money(arrangement.totalMinor, currency)}
        </Text>
        <Text variant="caption" color={t.heroMuted}>
          Your share {money(arrangement.myShareMinor, currency)}
        </Text>
      </View>

      <Button
        title={loggedThisMonth ? `${formatMonth(month)} is logged` : `Log ${formatMonth(month)}`}
        icon={loggedThisMonth ? 'circle-check' : 'plus'}
        onPress={() => void log()}
        disabled={loggedThisMonth}
        loading={logging}
      />
      {!loggedThisMonth && (
        <Text variant="caption" tone="muted">
          {arrangement.paidBy === 'me'
            ? 'Log it once you have paid the landlord. This records what you paid for your flatmates; your own share comes from the monthly reminder.'
            : 'Log it to record your share and what you owe whoever paid.'}
        </Text>
      )}

      <SectionHeader title="Who owes whom" />
      <Card padded={false} style={styles.list}>
        {balances.length === 0 ? (
          <EmptyState icon="users" title="No flatmates" message="Edit the arrangement to add some." />
        ) : (
          balances.map((b, i) => (
            <View key={b.personId}>
              {i > 0 && <Divider />}
              <ListRow
                title={b.name}
                subtitle={b.balanceMinor === 0 ? 'All settled' : b.balanceMinor > 0 ? 'Owes you' : 'You owe'}
                onPress={() => router.push({ pathname: '/people/[id]', params: { id: b.personId } } as Href)}
                right={
                  <View style={styles.settle}>
                    <Text variant="bodyStrong" tabular color={b.balanceMinor > 0 ? t.income : b.balanceMinor < 0 ? t.expense : undefined}>
                      {money(Math.abs(b.balanceMinor), currency)}
                    </Text>
                    {b.balanceMinor !== 0 && <Button title="Settle" size="md" variant="secondary" onPress={() => setSettling(b)} />}
                  </View>
                }
              />
            </View>
          ))
        )}
      </Card>

      <View style={styles.actions}>
        <Button title="Edit" icon="pencil" variant="secondary" onPress={() => setEditing(true)} style={styles.flex} />
        <Button title="Stop" icon="trash-2" variant="danger" onPress={confirmRemove} style={styles.flex} />
      </View>

      <SettleSheet visible={settling !== null} onClose={() => setSettling(null)} flatmate={settling} upiId={settling ? (upi[settling.personId] ?? null) : null} accounts={accounts} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  list: { paddingHorizontal: space.lg, gap: 0 },
  settle: { alignItems: 'flex-end', gap: space.xs },
  actions: { flexDirection: 'row', gap: space.md },
});
