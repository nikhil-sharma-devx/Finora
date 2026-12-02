import { router, Stack, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { contributeToGoal, listGoals, type Goal } from '@/db/planning-repository';
import { todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import {
  countdownLabel,
  createPresetGoal,
  escapeFundTarget,
  ESCAPE_MONTHS,
  GOAL_PRESETS,
  loadAverageMonthlyExpense,
  monthlyNeeded,
  monthsToGoal,
  monthsUntil,
  STUDY_TARGETS_MINOR,
  STUDY_YEARS,
  studyPlan,
  type GoalPreset,
} from '@/features/life-goals/life-goals';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Chip, Divider, IconBadge, ListRow, Screen, SectionHeader, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function LifeGoalsScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const today = todayIso();

  const { data } = useLiveQuery(async (database) => ({ goals: await listGoals(database), averageExpense: await loadAverageMonthlyExpense(database) }), []);
  const [preset, setPreset] = useState<GoalPreset | null>(null);
  const [topUp, setTopUp] = useState<Goal | null>(null);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Life goals' }} />
      <Text tone="muted">Pick a goal, say how much you can put away each month, and see how long it takes.</Text>

      <SectionHeader title="Start a goal" />
      <Card padded={false} style={styles.list}>
        {GOAL_PRESETS.map((p, i) => (
          <View key={p.id}>
            {i > 0 && <Divider inset={52} />}
            <ListRow left={<IconBadge icon={p.icon} color={p.color} />} title={p.label} subtitle={p.hint} chevron onPress={() => setPreset(p)} />
          </View>
        ))}
      </Card>

      <SectionHeader title="Your goals" action="Custom goal" onAction={() => router.push('/goal-form' as Href)} />
      {data && data.goals.length === 0 ? (
        <Card>
          <Text tone="muted">No goals yet. Start one above and it will show here with a countdown.</Text>
        </Card>
      ) : (
        data?.goals.map((goal) => {
          const reached = goal.savedMinor >= goal.targetMinor;
          const months = reached ? 0 : goal.targetDate ? monthsUntil(today, goal.targetDate) : null;
          const perMonth = !reached && months !== null && months > 0 ? monthlyNeeded(goal.targetMinor, goal.savedMinor, months) : null;
          const pct = Math.min(Math.round((goal.savedMinor / goal.targetMinor) * 100), 100);
          return (
            <Card key={goal.id}>
              <View style={styles.row}>
                <IconBadge icon={goal.icon} color={goal.color} />
                <View style={styles.flex}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {goal.name}
                  </Text>
                  <Text variant="caption" tone={reached ? 'income' : 'muted'}>
                    {goal.targetDate || reached ? countdownLabel(goal.name, months) : 'No target date'}
                  </Text>
                </View>
                <Text variant="caption" tone="muted" tabular>
                  {pct}%
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: t.surfaceAlt }]} accessibilityLabel={`${pct} percent saved`}>
                <View style={[styles.fill, { width: `${pct}%`, backgroundColor: goal.color }]} />
              </View>
              <Text variant="caption" tone="muted" tabular>
                {money(goal.savedMinor)} of {money(goal.targetMinor)}
                {perMonth !== null ? ` · ${money(perMonth)} a month` : ''}
              </Text>
              <View style={styles.row}>
                <Button title="Add money" size="md" variant="secondary" onPress={() => setTopUp(goal)} style={styles.flex} />
                <Button title="Edit" size="md" variant="ghost" onPress={() => router.push({ pathname: '/goal-form', params: { id: goal.id } } as Href)} />
              </View>
            </Card>
          );
        })
      )}

      <Sheet visible={preset !== null} title={preset ? `${preset.label} goal` : ''} onClose={() => setPreset(null)}>
        {preset && <PresetForm key={preset.id} preset={preset} averageExpense={data?.averageExpense ?? null} onDone={() => setPreset(null)} />}
      </Sheet>
      <Sheet visible={topUp !== null} title={topUp ? `Add to ${topUp.name}` : ''} onClose={() => setTopUp(null)}>
        {topUp && <TopUpForm key={topUp.id} goal={topUp} onDone={() => setTopUp(null)} />}
      </Sheet>
    </Screen>
  );
}

function PresetForm({ preset, averageExpense, onDone }: { preset: GoalPreset; averageExpense: number | null; onDone: () => void }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const symbol = currencySymbol(currency);
  const isStudy = preset.id === 'study';
  const isEscape = preset.id === 'escape';

  const suggestedTarget = isEscape && averageExpense !== null ? escapeFundTarget(averageExpense) : null;
  const [name, setName] = useState(preset.goalName);
  const [targetText, setTargetText] = useState(suggestedTarget !== null ? minorToPlain(suggestedTarget) : '');
  const [savedText, setSavedText] = useState('');
  const [monthlyText, setMonthlyText] = useState('');
  const [years, setYears] = useState<number>(STUDY_YEARS[1]);
  const [saving, setSaving] = useState(false);

  const target = parseAmountToMinor(targetText);
  const saved = savedText.trim() === '' ? 0 : parseAmountToMinor(savedText);
  const monthly = isStudy ? (target !== null && saved !== null ? studyPlan(target, saved, years).monthlyMinor : null) : parseAmountToMinor(monthlyText);
  const months = target !== null && saved !== null && monthly !== null ? monthsToGoal(target, saved, monthly) : null;
  const valid = target !== null && target > 0 && saved !== null && monthly !== null && months !== null;

  async function create() {
    if (!valid) return;
    setSaving(true);
    try {
      await createPresetGoal(db, { name, preset, targetMinor: target!, savedMinor: saved!, monthlyMinor: monthly! }, todayIso());
      toast({ message: 'Goal created' });
      onDone();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not create the goal', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <TextField label="Name" value={name} onChangeText={setName} placeholder={preset.goalName} maxLength={40} />
      {isStudy && (
        <View style={styles.chips}>
          {STUDY_TARGETS_MINOR.map((minor) => (
            <Chip key={minor} label={`${minor / 10_000_000} lakh`} selected={target === minor} onPress={() => setTargetText(minorToPlain(minor))} />
          ))}
        </View>
      )}
      <TextField label="Target" value={targetText} onChangeText={setTargetText} prefix={symbol} keyboardType="decimal-pad" placeholder="0" />
      {isEscape &&
        (averageExpense !== null ? (
          <Text variant="caption" tone="muted">
            {ESCAPE_MONTHS} months of your average spending ({money(averageExpense)} a month over the last 3 months). Change it if you like.
          </Text>
        ) : (
          <Text variant="caption" tone="muted">
            Enter {ESCAPE_MONTHS} times your monthly expenses. Once you have a few months of spending logged, Finora suggests it for you.
          </Text>
        ))}
      <TextField label="Already saved (optional)" value={savedText} onChangeText={setSavedText} prefix={symbol} keyboardType="decimal-pad" placeholder="0" />
      {isStudy ? (
        <>
          <Text variant="caption" tone="muted">
            Years until you need it
          </Text>
          <View style={styles.chips}>
            {STUDY_YEARS.map((y) => (
              <Chip key={y} label={`${y} years`} selected={years === y} onPress={() => setYears(y)} />
            ))}
          </View>
        </>
      ) : (
        <TextField label="You can save each month" value={monthlyText} onChangeText={setMonthlyText} prefix={symbol} keyboardType="decimal-pad" placeholder="0" />
      )}
      {valid && (
        <Card>
          <Text variant="bodyStrong">{countdownLabel(name.trim() || preset.goalName, months)}</Text>
          {isStudy && (
            <Text variant="caption" tone="muted">
              Saving {money(monthly!)} a month for {years} years. Savings only, no returns counted: investing it could lower this.
            </Text>
          )}
        </Card>
      )}
      <Button title="Create goal" onPress={() => void create()} disabled={!valid} loading={saving} />
    </>
  );
}

function TopUpForm({ goal, onDone }: { goal: Goal; onDone: () => void }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const [text, setText] = useState('');
  const amount = parseAmountToMinor(text);

  async function add() {
    if (amount === null || amount <= 0) return;
    await contributeToGoal(db, goal.id, amount);
    toast({ message: `Added to ${goal.name}` });
    onDone();
  }

  return (
    <>
      <TextField label="Amount" value={text} onChangeText={setText} prefix={currencySymbol(currency)} keyboardType="decimal-pad" placeholder="0" autoFocus large />
      <Button title="Add to goal" onPress={() => void add()} disabled={amount === null || amount <= 0} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.lg, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
});
