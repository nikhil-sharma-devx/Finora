import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { contributeToGoal, listGoals, type Goal } from '@/db/planning-repository';
import { daysBetween } from '@/domain/credit-card';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, EmptyState, IconBadge, ProgressBar, Segmented, Skeleton, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

/** How much to put aside each month to reach the goal on time. */
function monthlyNeeded(goal: Goal): number | null {
  if (!goal.targetDate) return null;
  const months = Math.max(Math.ceil(daysBetween(todayIso(), goal.targetDate) / 30.44), 1);
  return Math.ceil(Math.max(goal.targetMinor - goal.savedMinor, 0) / months);
}

export function GoalsView() {
  const formatMinor = useFormatMoney();
  const t = useTheme();
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const { data } = useLiveQuery(listGoals, []);
  const [active, setActive] = useState<Goal | null>(null);
  const [direction, setDirection] = useState<'add' | 'withdraw'>('add');
  const [amountText, setAmountText] = useState('');

  const amountMinor = parseAmountToMinor(amountText);

  async function applyContribution() {
    if (!active || !amountMinor || amountMinor <= 0) return;
    await contributeToGoal(db, active.id, direction === 'add' ? amountMinor : -amountMinor);
    toast({ message: direction === 'add' ? `Added to ${active.name}` : `Withdrawn from ${active.name}` });
    setActive(null);
    setAmountText('');
  }

  if (!data) return <Skeleton height={160} radius={radius.lg} />;
  if (data.length === 0) {
    return (
      <Card>
        <EmptyState
          icon="piggy-bank"
          title="Save for what matters"
          message="A trip, a gadget, an emergency fund. Set a target and a date, and Finora shows how much to put aside each month."
          action="Create a goal"
          onAction={() => router.push('/goal-form')}
        />
      </Card>
    );
  }

  return (
    <>
      {data.map((goal) => {
        const ratio = goal.savedMinor / goal.targetMinor;
        const done = ratio >= 1;
        const perMonth = monthlyNeeded(goal);
        return (
          <Card key={goal.id} onPress={() => router.push({ pathname: '/goal-form', params: { id: goal.id } })} accessibilityLabel={goal.name}>
            <View style={styles.row}>
              <IconBadge icon={goal.icon} color={goal.color} />
              <View style={styles.flex}>
                <Text variant="bodyStrong">{goal.name}</Text>
                <Text variant="caption" tone="muted">
                  {done ? 'Goal reached 🎉' : goal.targetDate ? `By ${formatDay(goal.targetDate)}` : 'No deadline'}
                </Text>
              </View>
              <Text variant="label" tone="muted" tabular>
                {Math.min(Math.round(ratio * 100), 100)}%
              </Text>
            </View>
            <ProgressBar value={ratio} color={done ? t.income : goal.color} height={8} />
            <View style={styles.row}>
              <Text variant="caption" tone="muted" style={styles.flex} tabular>
                {formatMinor(goal.savedMinor, currency)} of {formatMinor(goal.targetMinor, currency)}
              </Text>
              {!done && perMonth !== null && (
                <Text variant="caption" tone="muted" tabular>
                  {formatMinor(perMonth, currency)} / month
                </Text>
              )}
            </View>
            <Button
              title="Add money"
              icon="plus"
              size="md"
              variant="secondary"
              onPress={() => {
                setDirection('add');
                setActive(goal);
              }}
            />
          </Card>
        );
      })}
      <Button title="Create a goal" icon="plus" variant="secondary" onPress={() => router.push('/goal-form')} />

      <Sheet visible={active !== null} title={active?.name ?? ''} onClose={() => setActive(null)}>
        <Segmented
          options={[
            { value: 'add', label: 'Add money' },
            { value: 'withdraw', label: 'Withdraw' },
          ]}
          value={direction}
          onChange={setDirection}
        />
        <TextField large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} placeholder="0" keyboardType="decimal-pad" autoFocus />
        <Button title={direction === 'add' ? 'Add to goal' : 'Withdraw'} onPress={applyContribution} disabled={!amountMinor || amountMinor <= 0} />
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
