import { useSQLiteContext } from 'expo-sqlite';
import { StyleSheet, View } from 'react-native';

import { accountLabel } from '@/domain/accounts';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Card, Chip, EmptyState, Pill, ProgressBar, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import { EMERGENCY_MONTHS } from './emergency-fund';
import { IDLE_DAYS, IDLE_THRESHOLD_MINOR } from './idle-cash';
import { INSURANCE_QUESTIONS, insuranceGaps, type Answer, type InsuranceQuestionId } from './insurance';
import type { WealthData } from './wealth-data';
import { saveEmergencyAccounts, saveInsurance } from './wealth-settings';

export function SafetyTab({ data, onChanged }: { data: WealthData; onChanged: () => void }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const { emergency, idle, settings } = data;

  async function toggleAccount(id: string) {
    const current = new Set(settings.emergencyAccountIds);
    if (current.has(id)) current.delete(id);
    else current.add(id);
    await saveEmergencyAccounts(db, [...current]);
    onChanged();
  }

  async function answer(id: InsuranceQuestionId, value: Answer) {
    await saveInsurance(db, { ...settings.insurance, [id]: value });
    onChanged();
  }

  const gaps = insuranceGaps(settings.insurance);

  return (
    <View style={styles.stack}>
      <SectionHeader title="Emergency fund" />
      <Card>
        {emergency.targetMinor === null ? (
          <Text tone="muted">
            Finora needs a couple of full months of spending to size your emergency fund ({EMERGENCY_MONTHS} months of expenses). Keep logging and it appears here.
          </Text>
        ) : (
          <>
            <Text variant="headline" tabular>
              {(emergency.monthsCovered ?? 0).toFixed(1)} of {EMERGENCY_MONTHS} months covered
            </Text>
            <ProgressBar value={emergency.progress ?? 0} color={(emergency.progress ?? 0) >= 1 ? t.income : t.primary} height={10} />
            <Text variant="caption" tone="muted">
              {money(emergency.currentMinor)} saved of a {money(emergency.targetMinor)} target
              {emergency.shortfallMinor ? `, ${money(emergency.shortfallMinor)} to go` : ''}.
            </Text>
            {data.avgExpense && (
              <Text variant="caption" tone="muted">
                Target is {EMERGENCY_MONTHS} x your usual {money(data.avgExpense.averageMinor)} monthly spending (last {data.avgExpense.months} full month
                {data.avgExpense.months === 1 ? '' : 's'}).
              </Text>
            )}
          </>
        )}
        <Text variant="label">Which accounts hold your emergency money?</Text>
        {data.accounts.length === 0 ? (
          <Text tone="muted">Add a bank or cash account first.</Text>
        ) : (
          <View style={styles.chips}>
            {data.accounts.map((a) => (
              <Chip key={a.id} label={accountLabel(a)} selected={settings.emergencyAccountIds.includes(a.id)} onPress={() => void toggleAccount(a.id)} />
            ))}
          </View>
        )}
      </Card>

      <SectionHeader title="Idle cash" />
      <Card>
        {idle === null ? (
          <EmptyState icon="landmark" title="No bank account yet" message="Add your bank account to see whether money is sitting idle." />
        ) : idle.idle ? (
          <>
            <Pill label={`Above ${money(IDLE_THRESHOLD_MINOR)} for ${IDLE_DAYS}+ days`} tone="warning" />
            <Text>
              Your bank balance (now {money(idle.currentMinor)}) never dropped below {money(IDLE_THRESHOLD_MINOR)} in the last {IDLE_DAYS} days. Money that just sits in a
              savings account often earns less than it could.
            </Text>
            <Text tone="muted">
              Keep your emergency fund and next few months of bills handy, then read up on options for the rest, such as liquid mutual funds or a sweep-in fixed deposit. Compare
              returns, risks and exit rules yourself. Finora does not recommend any product.
            </Text>
          </>
        ) : !idle.derivable ? (
          <>
            <Text>
              Your bank balance is {money(idle.currentMinor)} right now.
              {idle.highNow ? ` That is above ${money(IDLE_THRESHOLD_MINOR)}.` : ''}
            </Text>
            <Text variant="caption" tone="muted">
              Finora cannot tell how long it has been there, because you entered or updated a balance in the last {IDLE_DAYS} days. It can check once that balance is older
              than that.
            </Text>
          </>
        ) : (
          <Text tone="muted">
            Nothing idle: your bank balance dipped to {money(idle.lowestMinor)} at some point in the last {IDLE_DAYS} days, so it is being used. Finora flags it only when it
            stays above {money(IDLE_THRESHOLD_MINOR)} for {IDLE_DAYS} days.
          </Text>
        )}
      </Card>

      <SectionHeader title="Insurance checklist" />
      <Card>
        {INSURANCE_QUESTIONS.map((q) => (
          <View key={q.id} style={styles.question}>
            <Text variant="bodyStrong">{q.question}</Text>
            <View style={styles.chips}>
              <Chip label="Yes" selected={settings.insurance[q.id] === 'yes'} onPress={() => void answer(q.id, 'yes')} />
              <Chip label="No" selected={settings.insurance[q.id] === 'no'} onPress={() => void answer(q.id, 'no')} />
            </View>
            {settings.insurance[q.id] !== 'yes' && (
              <Text variant="caption" tone="muted">
                Why it matters: {q.why}
              </Text>
            )}
          </View>
        ))}
        <Text variant="label" color={gaps.missing.length > 0 ? t.expense : t.income}>
          {gaps.missing.length > 0
            ? `${gaps.missing.length} gap${gaps.missing.length === 1 ? '' : 's'} found. ${gaps.unanswered.length > 0 ? `${gaps.unanswered.length} left to answer.` : ''}`
            : gaps.unanswered.length > 0
              ? `${gaps.unanswered.length} question${gaps.unanswered.length === 1 ? '' : 's'} left to answer.`
              : 'No gaps. Well covered.'}
        </Text>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  question: { gap: space.sm, paddingBottom: space.sm },
});
