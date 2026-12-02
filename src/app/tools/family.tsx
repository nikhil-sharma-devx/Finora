import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AccountSelect } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { deleteTransaction, getSetting, setSetting } from '@/db/repository';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { FamilyGoalCard } from '@/features/family/family-goal-card';
import { FESTIVALS, HOMETOWN_COLOR, nextFestivalDate, PARENT_PRESETS } from '@/features/family/family-logic';
import { addSentHome, loadFamilyGoals, recentSentHome, sentHomeTotals } from '@/features/family/family-repository';
import { GoalPlanSheet, type PlanOption } from '@/features/family/goal-plan-sheet';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, ListRow, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const LAST_ACCOUNT_KEY = 'last_account_id';

export default function FamilyScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState<string | null | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const [plan, setPlan] = useState<'hometown' | 'parents' | null>(null);

  const { data, loading } = useLiveQuery(async (database) => {
    const today = todayIso();
    const [totals, recent, goals, accounts, lastAccount] = await Promise.all([
      sentHomeTotals(database, today),
      recentSentHome(database),
      loadFamilyGoals(database),
      listAccounts(database, today),
      getSetting(database, LAST_ACCOUNT_KEY),
    ]);
    return { totals, recent, goals, accounts, lastAccount };
  }, []);

  if (loading || !data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Family & home' }} />
        <Skeleton height={140} radius={radius.lg} />
      </Screen>
    );
  }

  const { totals, recent, goals, accounts, lastAccount } = data;
  const chosenAccount =
    accountId !== undefined ? accountId : (accounts.find((a) => a.id === lastAccount)?.id ?? accounts.find((a) => a.type !== 'credit_card')?.id ?? null);
  const amount = parseAmountToMinor(amountText);
  const today = todayIso();

  const hometownOptions: PlanOption[] = FESTIVALS.map((f) => ({ name: `Trip home for ${f.name}`, icon: 'plane', color: HOMETOWN_COLOR, date: nextFestivalDate(f, today) }));

  async function send() {
    if (!amount || amount <= 0) return;
    setSending(true);
    try {
      const id = await addSentHome(db, { amountMinor: amount, accountId: chosenAccount, note, occurredOn: todayIso() });
      if (chosenAccount) await setSetting(db, LAST_ACCOUNT_KEY, chosenAccount);
      setAmountText('');
      setNote('');
      toast({ message: `${money(amount, currency)} sent home`, action: { label: 'Undo', onPress: () => void deleteTransaction(db, id) } });
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Family & home' }} />

      <SectionHeader title="Sent home" />
      <View style={[styles.hero, { backgroundColor: t.hero }]}>
        <Text variant="caption" color={t.heroMuted}>
          Sent home this year
        </Text>
        <Text variant="display" color={t.heroText} tabular>
          {money(totals.ytdMinor, currency)}
        </Text>
        <Text variant="caption" color={t.heroMuted}>
          Financial year {totals.fyLabel}: {money(totals.fyMinor, currency)}
        </Text>
      </View>
      <Card>
        <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} placeholder="0" keyboardType="decimal-pad" />
        <TextField label="For (optional)" value={note} onChangeText={setNote} placeholder="e.g. Papa, groceries" maxLength={60} />
        {accounts.length > 0 && <AccountSelect label="Paid from" accounts={accounts} value={chosenAccount} onChange={setAccountId} noneLabel="No account" />}
        <Button title="Sent home" icon="heart" onPress={() => void send()} disabled={!amount || amount <= 0} loading={sending} />
        <Text variant="caption" tone="muted">
          Saved as an expense in the “Sent home” category. Money you move to your own accounts is a transfer and is not counted here.
        </Text>
      </Card>
      {recent.length > 0 && (
        <Card padded={false} style={styles.list}>
          {recent.map((r, i) => (
            <View key={r.id}>
              {i > 0 && <Divider />}
              <ListRow title={r.note || 'Sent home'} subtitle={formatDay(r.occurredOn)} right={<Text variant="bodyStrong" tabular>{money(r.amountMinor, currency)}</Text>} />
            </View>
          ))}
        </Card>
      )}

      <SectionHeader title="Hometown trips" action="Plan a trip" onAction={() => setPlan('hometown')} />
      {goals.hometown.length === 0 ? (
        <Card>
          <EmptyState
            icon="plane"
            title="Going home for a festival?"
            message="Flights, gifts and cabs add up. Plan the trip and see how much to save each month."
            action="Plan a trip"
            onAction={() => setPlan('hometown')}
          />
        </Card>
      ) : (
        goals.hometown.map((g) => <FamilyGoalCard key={g.id} goal={g} />)
      )}

      <SectionHeader title="Parents gift fund" action="New fund" onAction={() => setPlan('parents')} />
      {goals.parents.length === 0 ? (
        <Card>
          <EmptyState
            icon="gift"
            title="Something special for mom and dad"
            message="A trip together or a watch for dad. Kept separate from the money you send home every month."
            action="Start a fund"
            onAction={() => setPlan('parents')}
          />
        </Card>
      ) : (
        goals.parents.map((g) => <FamilyGoalCard key={g.id} goal={g} />)
      )}

      <GoalPlanSheet
        visible={plan === 'hometown'}
        onClose={() => setPlan(null)}
        role="hometown"
        title="Plan a trip home"
        options={hometownOptions}
        hint="Festival dates change every year, so the date is a guess. Change it to the date you plan to travel."
      />
      <GoalPlanSheet
        visible={plan === 'parents'}
        onClose={() => setPlan(null)}
        role="parents"
        title="Parents gift fund"
        options={PARENT_PRESETS}
        hint="Add money to it whenever you can. It is a note of what you have set aside and does not move money."
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  list: { paddingHorizontal: space.lg, gap: 0 },
});
