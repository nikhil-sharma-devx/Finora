import { router, Stack, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { listRecurring } from '@/db/planning-repository';
import { getSetting, setSetting } from '@/db/repository';
import { currentPeriod, formatPeriod } from '@/domain/dates';
import { recurringMonthlyMinor, RENT_NAME, SIP_NAME } from '@/domain/known-amounts';
import { minorToPlain } from '@/domain/money';
import { getFlavour, type FlavourLanguage } from '@/features/ai/flavour';
import {
  isPaydayToday,
  loadPaydayProgress,
  parseLanguage,
  PAYDAY_LANGUAGE_KEY,
  PAYDAY_STEPS,
  togglePaydayStep,
  type PaydayStep,
  type PaydayStepId,
} from '@/features/payday-ritual/payday';
import { useLiveQuery } from '@/lib/use-live-query';
import { Icon } from '@/ui/icon';
import { Button, Card, Chip, Divider, Screen, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const LANGUAGES: { id: FlavourLanguage; label: string }[] = [
  { id: 'hinglish', label: 'Hinglish' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिंदी' },
];

export default function PaydayScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const period = currentPeriod();

  const { data, reload } = useLiveQuery(
    async (database) => ({
      done: await loadPaydayProgress(database, period),
      payday: await isPaydayToday(database),
      language: parseLanguage(await getSetting(database, PAYDAY_LANGUAGE_KEY)),
      // Rent and SIP amounts already set up under Plan, so the buttons below do not ask for them again.
      amounts: await listRecurring(database).then((rules) => ({ rent: recurringMonthlyMinor(rules, RENT_NAME), sip: recurringMonthlyMinor(rules, SIP_NAME) })),
    }),
    [period],
  );
  const done = data?.done ?? [];
  const language = data?.language ?? 'hinglish';

  async function toggle(step: PaydayStepId) {
    await togglePaydayStep(db, step, period);
    reload();
  }

  async function chooseLanguage(next: FlavourLanguage) {
    await setSetting(db, PAYDAY_LANGUAGE_KEY, next);
    reload();
  }

  function open(step: PaydayStep) {
    const { pathname, params, tab } = step.route;
    const known = step.id === 'rent' ? data?.amounts.rent : step.id === 'sip' ? data?.amounts.sip : null;
    const withAmount = params && known ? { ...params, amount: minorToPlain(known) } : params;
    const href = (withAmount ? { pathname, params: withAmount } : pathname) as Href;
    if (tab) router.navigate(href);
    else router.push(href);
  }

  const allDone = done.length === PAYDAY_STEPS.length;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Payday ritual' }} />
      <Text tone="muted">
        {data?.payday ? 'Salary day. ' : ''}
        Four quick steps for {formatPeriod(period)} so the money lands where you want it, before it gets spent.
      </Text>

      <Card>
        <View style={styles.progressHead}>
          <Text variant="bodyStrong">
            {done.length} of {PAYDAY_STEPS.length} done
          </Text>
          {allDone && <Icon name="party-popper" size={20} color={t.income} />}
        </View>
        <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
          <View style={[styles.fill, { width: `${(done.length / PAYDAY_STEPS.length) * 100}%`, backgroundColor: t.primary }]} />
        </View>
        {allDone && <Text tone="income">All set for this month. Go enjoy it.</Text>}
      </Card>

      <Card padded={false} style={styles.list}>
        {PAYDAY_STEPS.map((step, i) => {
          const isDone = done.includes(step.id);
          return (
            <View key={step.id}>
              {i > 0 && <Divider />}
              <View style={styles.step}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isDone }}
                  accessibilityLabel={step.title}
                  onPress={() => void toggle(step.id)}
                  style={[styles.check, { borderColor: isDone ? t.primary : t.borderStrong, backgroundColor: isDone ? t.primary : 'transparent' }]}>
                  {isDone && <Icon name="check" size={16} color={t.onPrimary} />}
                </Pressable>
                <View style={styles.flex}>
                  <Text variant="bodyStrong" style={isDone ? styles.struck : undefined}>
                    {i + 1}. {step.title}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {step.detail}
                  </Text>
                  <Button title={step.action} variant="secondary" size="md" onPress={() => open(step)} style={styles.stepButton} />
                </View>
              </View>
            </View>
          );
        })}
      </Card>

      {data && <TipCard language={language} stepsTotal={PAYDAY_STEPS.length} onLanguage={(next) => void chooseLanguage(next)} />}
    </Screen>
  );
}

/** A tip in the chosen language: from Gemini when it answers, otherwise a ready-made line. Counts only, never amounts. */
function TipCard({ language, stepsTotal, onLanguage }: { language: FlavourLanguage; stepsTotal: number; onLanguage: (language: FlavourLanguage) => void }) {
  const [round, setRound] = useState(0);
  const key = `${language}:${round}`;
  const [tip, setTip] = useState<{ key: string; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    getFlavour({ kind: 'payday-tip', language, facts: { stepsTotal } }).then((text) => {
      if (active) setTip({ key, text });
    });
    return () => {
      active = false;
    };
  }, [key, language, stepsTotal]);

  const loading = tip?.key !== key;
  return (
    <Card>
      <View style={styles.chips}>
        {LANGUAGES.map((l) => (
          <Chip key={l.id} label={l.label} selected={language === l.id} onPress={() => onLanguage(l.id)} />
        ))}
      </View>
      <Text style={styles.tip}>{tip?.text ?? ' '}</Text>
      <Button title="Another tip" variant="ghost" size="md" icon="sparkles" loading={loading} onPress={() => setRound((r) => r + 1)} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.lg, gap: 0 },
  progressHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
  step: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingVertical: space.md },
  check: { width: 28, height: 28, borderRadius: radius.sm, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  stepButton: { alignSelf: 'flex-start', marginTop: space.sm },
  struck: { textDecorationLine: 'line-through', opacity: 0.6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tip: { minHeight: 44 },
});
