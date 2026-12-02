import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';

import { formatPeriod, currentPeriod, shiftMonth } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { TargetMeter } from '@/features/insights/ui';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Card, ListRow, Pill, Segmented, SectionHeader, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { planRaise, splitIsValid, type RaiseSplit } from './appraisal';
import { setAppraisalReminder } from './appraisal-reminder';
import type { RowStatus } from './scorecard';
import type { WealthData } from './wealth-data';
import { saveSplit } from './wealth-settings';

const STATUS_PILL: Record<RowStatus, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  ok: { label: 'On track', tone: 'success' },
  high: { label: 'Above target', tone: 'warning' },
  low: { label: 'Below target', tone: 'danger' },
};

export function PlanTab({ data, onChanged }: { data: WealthData; onChanged: () => void }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const { settings } = data;

  const [mode, setMode] = useState<'hike' | 'pay'>('hike');
  const [currentText, setCurrentText] = useState(data.avgIncome ? minorToPlain(data.avgIncome.averageMinor).replace(/\.00$/, '') : '');
  const [hikeText, setHikeText] = useState('10');
  const [newPayText, setNewPayText] = useState('');
  const [splitText, setSplitText] = useState({ invest: String(settings.split.investPct), lifestyle: String(settings.split.lifestylePct), goal: String(settings.split.goalPct) });
  const [reminder, setReminder] = useState(settings.appraisalReminderOn);

  const split: RaiseSplit = { investPct: Number(splitText.invest), lifestylePct: Number(splitText.lifestyle), goalPct: Number(splitText.goal) };
  const splitOk = [splitText.invest, splitText.lifestyle, splitText.goal].every((v) => v.trim() !== '') && splitIsValid(split);
  const splitTotal = split.investPct + split.lifestylePct + split.goalPct;

  const current = parseAmountToMinor(currentText);
  const change = mode === 'hike' ? { hikePct: Number(hikeText) } : { newMonthlyMinor: parseAmountToMinor(newPayText) ?? 0 };
  const plan = current && current > 0 && splitOk && (mode === 'pay' || (hikeText.trim() !== '' && Number.isFinite(change && 'hikePct' in change ? change.hikePct : 0))) ? planRaise(current, change, split) : null;

  async function persistSplit() {
    if (!splitOk) return;
    await saveSplit(db, split);
    onChanged();
  }

  async function toggleReminder(next: boolean) {
    setReminder(next);
    try {
      const ok = await setAppraisalReminder(db, next);
      if (!ok) {
        setReminder(false);
        Alert.alert('Notifications are off', 'Allow notifications for Finora in your phone settings to get the March reminder.');
      } else {
        toast({ message: next ? 'We will remind you on 1 March' : 'Reminder turned off', tone: 'info' });
      }
    } catch (e) {
      setReminder(!next);
      Alert.alert('Could not change the reminder', e instanceof Error ? e.message : String(e));
    }
  }

  const lastMonth = formatPeriod(shiftMonth(currentPeriod(), -1));

  return (
    <View style={styles.stack}>
      <SectionHeader title={`50 / 30 / 20 scorecard · ${lastMonth}`} />
      <Card>
        {data.scorecard === null ? (
          <Text tone="muted">Finora needs income recorded in {lastMonth} to compare your needs, wants and savings with the 50 / 30 / 20 rule.</Text>
        ) : (
          <>
            <Text variant="bodyStrong">{data.scorecard.verdict}</Text>
            {data.scorecard.rows.map((row) => (
              <View key={row.bucket} style={styles.scoreRow}>
                <View style={styles.scoreHead}>
                  <Text variant="label" style={styles.flex}>
                    {row.label}
                  </Text>
                  <Text variant="caption" tone="muted" tabular>
                    {row.pct}% · target {row.bucket === 'savings' ? 'at least ' : 'up to '}
                    {row.targetPct}%
                  </Text>
                  <Pill label={STATUS_PILL[row.status].label} tone={STATUS_PILL[row.status].tone} />
                </View>
                <TargetMeter value={row.pct / 100} target={row.targetPct / 100} color={row.status === 'ok' ? t.income : row.status === 'high' ? t.warning : t.expense} />
              </View>
            ))}
            <Text variant="caption" tone="muted">
              Savings counts money put into savings categories plus whatever was left unspent. Change a category&apos;s bucket from the reports screen.
            </Text>
          </>
        )}
      </Card>

      <SectionHeader title="Raise & bonus planner" />
      <Card>
        <Text tone="muted">Decide what a raise is for before it arrives, so it does not quietly turn into a bigger lifestyle.</Text>
        <TextField label="Your monthly pay now" prefix={currencySymbol(currency)} value={currentText} onChangeText={setCurrentText} keyboardType="decimal-pad" placeholder="0" helper={data.avgIncome ? `Filled from your average income of the last ${data.avgIncome.months} full month${data.avgIncome.months === 1 ? '' : 's'}. Edit it if needed.` : undefined} />
        <Segmented
          options={[
            { value: 'hike', label: 'Hike %' },
            { value: 'pay', label: 'New monthly pay' },
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'hike' ? (
          <TextField label="Expected hike (%)" value={hikeText} onChangeText={setHikeText} keyboardType="decimal-pad" placeholder="e.g. 10" />
        ) : (
          <TextField label="New monthly pay" prefix={currencySymbol(currency)} value={newPayText} onChangeText={setNewPayText} keyboardType="decimal-pad" placeholder="0" />
        )}

        <Text variant="label">How to split the raise (adds up to 100%)</Text>
        <View style={styles.splitRow}>
          <View style={styles.flex}>
            <TextField label="Invest %" value={splitText.invest} onChangeText={(v) => setSplitText((s) => ({ ...s, invest: v }))} onEndEditing={() => void persistSplit()} keyboardType="number-pad" maxLength={3} />
          </View>
          <View style={styles.flex}>
            <TextField label="Lifestyle %" value={splitText.lifestyle} onChangeText={(v) => setSplitText((s) => ({ ...s, lifestyle: v }))} onEndEditing={() => void persistSplit()} keyboardType="number-pad" maxLength={3} />
          </View>
          <View style={styles.flex}>
            <TextField label="One goal %" value={splitText.goal} onChangeText={(v) => setSplitText((s) => ({ ...s, goal: v }))} onEndEditing={() => void persistSplit()} keyboardType="number-pad" maxLength={3} />
          </View>
        </View>
        {!splitOk && (
          <Text variant="caption" tone="expense">
            The three add up to {Number.isFinite(splitTotal) ? Math.round(splitTotal) : '?'}%. Make them add up to 100%.
          </Text>
        )}

        {plan ? (
          <View style={[styles.result, { backgroundColor: t.surfaceAlt }]}>
            <Text variant="caption" tone="muted">
              Your raise
            </Text>
            <Text variant="headline" tabular>
              {money(plan.raiseMonthlyMinor)} a month · {money(plan.raiseYearlyMinor)} a year
            </Text>
            <Text tabular>
              Invest {money(plan.investMonthlyMinor)} a month ({split.investPct}%)
            </Text>
            <Text tabular>
              Lifestyle {money(plan.lifestyleMonthlyMinor)} a month ({split.lifestylePct}%)
            </Text>
            <Text tabular>
              One goal {money(plan.goalMonthlyMinor)} a month, {money(plan.goalYearlyMinor)} in a year ({split.goalPct}%)
            </Text>
            <Text variant="caption" tone="muted">
              Before any change in tax. Your new monthly pay would be {money(plan.newMonthlyMinor)}.
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="muted">
            Enter your pay and a raise bigger than zero to see the split.
          </Text>
        )}
      </Card>

      <Card>
        <ListRow
          title="March reminder"
          subtitle="A nudge on 1 March, a month before the April appraisals. Never during your quiet hours."
          onPress={() => void toggleReminder(!reminder)}
          right={<Switch value={reminder} onValueChange={(v) => void toggleReminder(v)} trackColor={{ true: t.primary, false: t.borderStrong }} thumbColor="#FFFFFF" accessibilityLabel="March appraisal reminder" />}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  flex: { flex: 1 },
  scoreRow: { gap: space.sm },
  scoreHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  splitRow: { flexDirection: 'row', gap: space.sm },
  result: { padding: space.md, borderRadius: 12, gap: space.xs },
});
