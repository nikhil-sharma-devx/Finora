import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

import { formatDay, todayIso } from '@/domain/dates';
import { DateField } from '@/ui/date-field';
import { Button, Card, Divider, EmptyState, IconButton, ListRow, Pill, SectionHeader, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { BAND_LABEL, latestChange, scoreBand, sortByDate, trendPoints, type CreditScoreEntry, type ScoreBand } from './cibil';
import { setCibilReminder } from './cibil-reminder';
import { deleteCreditScore, REASON_MAX, restoreCreditScore, saveCreditScore, validateCreditScore } from './credit-scores-repository';

const BAND_TONE: Record<ScoreBand, 'success' | 'warning' | 'danger' | 'neutral'> = { excellent: 'success', good: 'success', fair: 'warning', poor: 'danger' };

function TrendChart({ scores }: { scores: readonly CreditScoreEntry[] }) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const height = 90;
  const points = width > 0 ? trendPoints(scores, width, height) : [];
  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {width > 0 && points.length > 0 && (
        <Svg width={width} height={height}>
          {points.length > 1 && <Polyline points={points.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={t.primary} strokeWidth={2} strokeLinejoin="round" />}
          {points.map((p, i) => (
            <Circle key={i} cx={p.x} cy={p.y} r={i === points.length - 1 ? 4.5 : 3} fill={i === points.length - 1 ? t.primary : t.surface} stroke={t.primary} strokeWidth={2} />
          ))}
        </Svg>
      )}
    </View>
  );
}

export function CibilSection({ scores, reminderOn }: { scores: CreditScoreEntry[]; reminderOn: boolean }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const [scoreText, setScoreText] = useState('');
  const [recordedOn, setRecordedOn] = useState(todayIso);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reminder, setReminder] = useState(reminderOn);

  const sorted = sortByDate(scores);
  const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const change = latestChange(scores);

  async function save() {
    const input = { score: Number(scoreText), recordedOn, reason };
    const problem = scoreText.trim() === '' ? 'Enter your score.' : validateCreditScore(input);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveCreditScore(db, input);
      setScoreText('');
      setReason('');
      toast({ message: 'Score saved' });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function toggleReminder(next: boolean) {
    setReminder(next);
    try {
      const ok = await setCibilReminder(db, next);
      if (!ok) {
        setReminder(false);
        Alert.alert('Notifications are off', 'Allow notifications for Finora in your phone settings to get the monthly reminder.');
      } else {
        toast({ message: next ? 'Reminder set for the 1st of every month' : 'Reminder turned off', tone: 'info' });
      }
    } catch (e) {
      setReminder(!next);
      Alert.alert('Could not change the reminder', e instanceof Error ? e.message : String(e));
    }
  }

  async function remove(entry: CreditScoreEntry) {
    await deleteCreditScore(db, entry.id);
    toast({ message: 'Reading deleted', action: { label: 'Undo', onPress: () => void restoreCreditScore(db, entry.id) } });
  }

  return (
    <View style={styles.stack}>
      <Text tone="muted">
        Check your score for free on the CIBIL, Experian, CRIF or your bank&apos;s app, then note it here to watch the trend. Finora never reads your credit report.
      </Text>

      {latest ? (
        <Card>
          <View style={styles.head}>
            <Text variant="caption" tone="muted" style={styles.flex}>
              Latest · {formatDay(latest.recordedOn)}
            </Text>
            <Pill label={BAND_LABEL[scoreBand(latest.score)]} tone={BAND_TONE[scoreBand(latest.score)]} />
          </View>
          <Text variant="display" tabular>
            {latest.score}
          </Text>
          {change && (
            <Text variant="label" color={change.delta > 0 ? t.income : change.delta < 0 ? t.expense : t.textMuted}>
              {change.delta === 0 ? 'No change since the last reading' : `${change.delta > 0 ? '+' : '−'}${Math.abs(change.delta)} since ${formatDay(change.from.recordedOn)}`}
            </Text>
          )}
          {latest.reason !== '' && <Text tone="muted">{latest.reason}</Text>}
          {sorted.length > 1 && <TrendChart scores={sorted} />}
        </Card>
      ) : (
        <Card>
          <EmptyState icon="chart-line" title="No score noted yet" message="Add your first reading below. A few months of readings show whether you are improving." />
        </Card>
      )}

      <SectionHeader title="Add a reading" />
      <Card>
        <TextField label="Score (300 to 900)" value={scoreText} onChangeText={setScoreText} keyboardType="number-pad" maxLength={3} placeholder="e.g. 742" />
        <DateField label="Checked on" value={recordedOn} onChange={setRecordedOn} maximumDate={todayIso()} />
        <TextField label="Why did it move? (optional)" value={reason} onChangeText={setReason} maxLength={REASON_MAX} placeholder="e.g. Paid the card in full" />
        {error && (
          <Text variant="caption" tone="expense">
            {error}
          </Text>
        )}
        <Button title="Save reading" onPress={save} loading={saving} />
      </Card>

      <Card>
        <ListRow
          title="Monthly reminder"
          subtitle="On the 1st, late morning. Never during your quiet hours."
          onPress={() => void toggleReminder(!reminder)}
          right={<Switch value={reminder} onValueChange={(v) => void toggleReminder(v)} trackColor={{ true: t.primary, false: t.borderStrong }} thumbColor="#FFFFFF" accessibilityLabel="Monthly credit score reminder" />}
        />
      </Card>

      {scores.length > 0 && (
        <>
          <SectionHeader title="History" />
          <Card padded={false} style={styles.list}>
            {scores.map((entry, i) => (
              <View key={entry.id}>
                {i > 0 && <Divider />}
                <ListRow
                  title={`${entry.score} · ${BAND_LABEL[scoreBand(entry.score)]}`}
                  subtitle={[formatDay(entry.recordedOn), entry.reason].filter(Boolean).join(' · ')}
                  right={<IconButton icon="trash-2" label={`Delete the ${entry.score} reading`} size={36} onPress={() => void remove(entry)} />}
                />
              </View>
            ))}
          </Card>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  list: { paddingHorizontal: space.lg, gap: 0 },
});
