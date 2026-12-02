import { router, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { contributeToGoal, type Goal } from '@/db/planning-repository';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Button, Card, IconBadge, ProgressBar, Segmented, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { monthlyNeeded, progressRatio } from './family-logic';

/** A goal with its progress, the monthly amount still needed, and "Add money" (a virtual envelope: no transaction is made). */
export function FamilyGoalCard({ goal }: { goal: Goal }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<'add' | 'withdraw'>('add');
  const [amountText, setAmountText] = useState('');

  const ratio = progressRatio(goal);
  const done = ratio >= 1;
  const perMonth = monthlyNeeded(goal, todayIso());
  const amount = parseAmountToMinor(amountText);

  async function apply() {
    if (!amount || amount <= 0) return;
    try {
      await contributeToGoal(db, goal.id, direction === 'add' ? amount : -amount);
      toast({ message: direction === 'add' ? `Added to ${goal.name}` : `Withdrawn from ${goal.name}` });
      setOpen(false);
      setAmountText('');
    } catch (e) {
      Alert.alert('Could not update', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Card onPress={() => router.push({ pathname: '/goal-form', params: { id: goal.id } } as Href)} accessibilityLabel={goal.name}>
      <View style={styles.row}>
        <IconBadge icon={goal.icon} color={goal.color} />
        <View style={styles.flex}>
          <Text variant="bodyStrong">{goal.name}</Text>
          <Text variant="caption" tone="muted">
            {done ? 'Goal reached' : goal.targetDate ? `By ${formatDay(goal.targetDate)}` : 'No deadline'}
          </Text>
        </View>
        <Text variant="label" tone="muted" tabular>
          {Math.round(ratio * 100)}%
        </Text>
      </View>
      <ProgressBar value={ratio} color={goal.color} />
      <View style={styles.row}>
        <Text variant="caption" tone="muted" tabular style={styles.flex}>
          {money(goal.savedMinor, currency)} of {money(goal.targetMinor, currency)}
          {!done && perMonth !== null ? ` · ${money(perMonth, currency)} a month` : ''}
        </Text>
        <Button title="Add money" size="md" variant="secondary" onPress={() => setOpen(true)} />
      </View>
      <Sheet visible={open} title={goal.name} onClose={() => setOpen(false)}>
        <Segmented
          options={[
            { value: 'add', label: 'Add' },
            { value: 'withdraw', label: 'Withdraw' },
          ]}
          value={direction}
          onChange={setDirection}
        />
        <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" placeholder="0" autoFocus />
        <Text variant="caption" tone="muted">
          This keeps track of money you have set aside. It does not move money between your accounts.
        </Text>
        <Button title={direction === 'add' ? 'Add to goal' : 'Withdraw'} onPress={() => void apply()} disabled={!amount || amount <= 0} />
      </Sheet>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
