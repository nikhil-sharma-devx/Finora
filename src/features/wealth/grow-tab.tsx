import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Animated, Easing, StyleSheet, View } from 'react-native';

import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useCompactMoney } from '@/features/insights/format';
import { Sparkbars } from '@/features/insights/ui';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Card, Pill, SectionHeader, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

import { MILESTONES_MINOR } from './milestones';
import { isValidAge, sipProjection, TARGET_AGE, yearsToTarget } from './sip';
import type { WealthData } from './wealth-data';
import { saveAge, saveSipSettings } from './wealth-settings';

/** A progress bar that fills smoothly when it first appears and whenever the value changes. */
function AnimatedBar({ value, color, track }: { value: number; color: string; track: string }) {
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(progress, { toValue: Math.max(0, Math.min(value, 1)), duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [progress, value]);
  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={[styles.track, { backgroundColor: track }]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}>
      <Animated.View style={[styles.fill, { width, backgroundColor: color }]} />
    </View>
  );
}

export function GrowTab({ data, onChanged }: { data: WealthData; onChanged: () => void }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const compact = useCompactMoney();
  const money = (minor: number) => format(minor, currency);
  const { milestone, settings } = data;

  const [ageText, setAgeText] = useState(settings.age === null ? '' : String(settings.age));
  const [monthlyText, setMonthlyText] = useState(() => {
    // What the user saved here, else the SIP they already set up under Plan, so it is never typed twice.
    const known = settings.sip.monthlyMinor ?? data.recurringSipMinor;
    return known === null ? '' : minorToPlain(known).replace(/\.00$/, '');
  });
  const [returnText, setReturnText] = useState(String(settings.sip.returnPct));

  const age = Number(ageText);
  const ageValid = ageText.trim() !== '' && isValidAge(age);
  const monthly = parseAmountToMinor(monthlyText);
  const returnPct = Number(returnText);
  const returnValid = returnText.trim() !== '' && Number.isFinite(returnPct) && returnPct >= 0 && returnPct <= 50;
  const years = ageValid ? yearsToTarget(age) : 0;
  const projection = ageValid && monthly && monthly > 0 && returnValid && years >= 1 ? sipProjection(monthly, years, returnPct) : null;

  async function persist() {
    try {
      if (ageValid) await saveAge(db, age);
      if (returnValid) await saveSipSettings(db, { monthlyMinor: monthly && monthly > 0 ? monthly : null, returnPct });
      onChanged();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  const isFirstLakh = milestone.reachedCount === 0;

  return (
    <View style={styles.stack}>
      <SectionHeader title={isFirstLakh ? 'Your first ₹1 lakh' : 'Savings milestones'} />
      <Card>
        <Text variant="caption" tone="muted">
          Your bank, cash and wallet money together
        </Text>
        <Text variant="display" tabular>
          {money(data.liquidMinor)}
        </Text>
        {milestone.nextMinor !== null ? (
          <>
            <AnimatedBar value={milestone.progress} color={t.primary} track={t.surfaceAlt} />
            <Text variant="label">
              {Math.round(milestone.progress * 100)}% of the way to {compact(milestone.nextMinor, currency, true)}. {money(milestone.remainingMinor)} to go.
            </Text>
          </>
        ) : (
          <Text variant="label" tone="income">
            Every milestone reached. Remarkable.
          </Text>
        )}
        <View style={styles.pills}>
          {MILESTONES_MINOR.map((m) => (
            <Pill key={m} label={compact(m, currency, true)} tone={data.liquidMinor >= m ? 'success' : 'neutral'} />
          ))}
        </View>
        <Text variant="caption" tone="muted">
          Counts money in your accounts, not investments or property.
        </Text>
      </Card>

      <SectionHeader title="First SIP wizard" />
      <Card>
        <Text tone="muted">See how a small monthly investment could grow by the time you are {TARGET_AGE}. This is a habit builder, not advice.</Text>
        <TextField label="Your age" value={ageText} onChangeText={setAgeText} onEndEditing={() => void persist()} keyboardType="number-pad" maxLength={2} placeholder="e.g. 24" error={ageText !== '' && !ageValid ? 'Enter an age from 18 to 70.' : null} />
        <TextField
          label="Invest every month"
          prefix={currencySymbol(currency)}
          value={monthlyText}
          onChangeText={setMonthlyText}
          onEndEditing={() => void persist()}
          keyboardType="decimal-pad"
          placeholder="e.g. 5000"
        />
        <TextField
          label="Assumed yearly return (%)"
          value={returnText}
          onChangeText={setReturnText}
          onEndEditing={() => void persist()}
          keyboardType="decimal-pad"
          helper="12% is a common long-run assumption for equity. It is not a promise."
          error={returnText !== '' && !returnValid ? 'Enter a number from 0 to 50.' : null}
        />
        {ageValid && years < 1 && <Text tone="muted">You are already {TARGET_AGE} or older, so there is no time left to project to {TARGET_AGE}.</Text>}
        {projection ? (
          <>
            <Text variant="caption" tone="muted">
              In {projection.years} years, at {returnPct}% a year
            </Text>
            <Text variant="title" tabular>
              {money(projection.futureValueMinor)}
            </Text>
            <Text>
              You put in {money(projection.investedMinor)}. The rest, {money(projection.gainsMinor)}, would be growth.
            </Text>
            <Sparkbars values={projection.byYear.map((y) => y.valueMinor)} color={t.primary} height={44} />
          </>
        ) : (
          <Text variant="caption" tone="muted">
            Fill in your age and a monthly amount to see the projection.
          </Text>
        )}
        <View style={[styles.note, { backgroundColor: t.warningSoft }]}>
          <Text variant="caption" color={t.warning}>
            Illustrative only. Real returns change every year and can be negative; nothing here is guaranteed. Finora does not recommend any fund or product.
          </Text>
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  track: { height: 12, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 12, borderRadius: radius.pill },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  note: { padding: space.md, borderRadius: radius.md },
});
