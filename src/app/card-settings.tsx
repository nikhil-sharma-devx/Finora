import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getAccount } from '@/db/accounts-repository';
import { getCardSettings, saveCardSettings } from '@/db/card-settings-repository';
import { DEFAULT_COMFORT_PCT } from '@/domain/card-rewards';
import { addDays, todayIso, type IsoDate } from '@/domain/dates';
import { formatMinor } from '@/domain/money';
import type { AccountWithBalance } from '@/domain/types';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { KeyboardView } from '@/ui/keyboard-view';
import { Button, Card, Chip, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const COMFORT_CHOICES = [10, 20, 30, 50, 75, 100];

/** "1.5" -> 150 (two decimals kept); "" -> null; invalid -> undefined. */
function parseX100(text: string, max: number): number | null | undefined {
  const s = text.trim();
  if (s === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) > max) return undefined;
  return Math.round(Number(s) * 100);
}

function parseWhole(text: string): number | null | undefined {
  const s = text.replace(/,/g, '').trim();
  if (s === '') return null;
  return /^\d{1,9}$/.test(s) ? Number(s) : undefined;
}

const plainX100 = (n: number | null) => (n === null ? '' : String(n / 100));

/** A credit card's comfort limit (for "Can I afford it?" and "Which card to use") and its reward points. */
export default function CardSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { currency } = useSettings();

  const [card, setCard] = useState<AccountWithBalance | null>(null);
  const [comfort, setComfort] = useState(DEFAULT_COMFORT_PCT);
  const [comfortText, setComfortText] = useState('');
  const [points, setPoints] = useState('');
  const [pointsAsOf, setPointsAsOf] = useState<IsoDate>(todayIso());
  const [rate, setRate] = useState('');
  const [value, setValue] = useState('');
  const [expiring, setExpiring] = useState('');
  const [expiresOn, setExpiresOn] = useState<IsoDate>(addDays(todayIso(), 30));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [account, s] = await Promise.all([getAccount(db, id, todayIso()), getCardSettings(db, id)]);
      setCard(account);
      const pct = s.comfortLimitPct ?? DEFAULT_COMFORT_PCT;
      setComfort(pct);
      if (!COMFORT_CHOICES.includes(pct)) setComfortText(String(pct));
      setPoints(s.rewardPoints === null ? '' : String(s.rewardPoints));
      if (s.rewardPointsAsOf) setPointsAsOf(s.rewardPointsAsOf);
      setRate(plainX100(s.earnRateX100));
      // Point value is stored in paise x 100; shown in rupees: 2500 -> "0.25".
      setValue(s.pointValueX100 === null ? '' : String(s.pointValueX100 / 10000));
      setExpiring(s.expiringPoints === null ? '' : String(s.expiringPoints));
      if (s.pointsExpireOn) setExpiresOn(s.pointsExpireOn);
    })();
  }, [db, id]);

  const comfortPctValue = comfortText.trim() ? Number(comfortText) : comfort;
  const pointsValue = parseWhole(points);
  const rateValue = parseX100(rate, 100);
  // Rupees per point -> paise x 100: "0.25" -> 2500.
  const valueX100 = value.trim() === '' ? null : /^\d+(\.\d{1,4})?$/.test(value.trim()) && Number(value) <= 100 ? Math.round(Number(value) * 10000) : undefined;
  const expiringValue = parseWhole(expiring);
  const problem = !(Number.isInteger(comfortPctValue) && comfortPctValue >= 1 && comfortPctValue <= 100)
    ? 'Choose a comfort limit from 1% to 100%.'
    : pointsValue === undefined || expiringValue === undefined
      ? 'Points must be whole numbers.'
      : rateValue === undefined
        ? 'Enter points per ₹100 as a number, e.g. 1 or 1.5.'
        : valueX100 === undefined
          ? 'Enter what one point is worth in rupees, e.g. 0.25.'
          : null;

  const limit = card?.creditLimitMinor ?? null;

  async function save() {
    if (problem) return;
    setSaving(true);
    try {
      await saveCardSettings(db, id, {
        comfortLimitPct: comfortPctValue,
        rewardPoints: pointsValue ?? null,
        rewardPointsAsOf: pointsValue === null || pointsValue === undefined ? null : pointsAsOf,
        earnRateX100: rateValue ?? null,
        pointValueX100: valueX100 ?? null,
        expiringPoints: expiringValue ?? null,
        pointsExpireOn: expiringValue ? expiresOn : null,
      });
      toast({ message: 'Card settings saved' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: card ? `${card.name} settings` : 'Card settings' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="bodyStrong">How much of the limit are you comfortable using?</Text>
        <Text variant="caption" tone="muted">
          “Can I afford it?” and “Which card to use” warn you before you go past this. Keeping use under 30% also helps your credit score.
        </Text>
        <View style={styles.chips}>
          {COMFORT_CHOICES.map((pct) => (
            <Chip
              key={pct}
              label={`${pct}%`}
              selected={comfortText.trim() === '' && comfort === pct}
              onPress={() => {
                setComfort(pct);
                setComfortText('');
              }}
            />
          ))}
        </View>
        <TextField label="Or type a percentage" value={comfortText} onChangeText={setComfortText} placeholder="e.g. 40" keyboardType="number-pad" maxLength={3} />
        {limit !== null && Number.isFinite(comfortPctValue) && comfortPctValue > 0 && (
          <Text variant="caption" tone="muted" tabular>
            That is up to {formatMinor(Math.round((limit * Math.min(comfortPctValue, 100)) / 100), currency)} of your{' '}
            {formatMinor(limit, currency)} limit.
          </Text>
        )}

        <Card>
          <Text variant="bodyStrong">Reward points</Text>
          <Text variant="caption" tone="muted">
            Copy the balance from your card’s app or statement. Finora adds the points your spending earns after that date.
          </Text>
          <TextField label="Points balance" value={points} onChangeText={setPoints} placeholder="e.g. 2450" keyboardType="number-pad" />
          {pointsValue !== null && pointsValue !== undefined && (
            <DateField label="Balance as on" value={pointsAsOf} onChange={setPointsAsOf} maximumDate={todayIso()} />
          )}
          <TextField
            label="Points earned per ₹100 spent"
            value={rate}
            onChangeText={setRate}
            placeholder="e.g. 1 (SBI SimplyCLICK online: 10)"
            keyboardType="decimal-pad"
          />
          <TextField label="Value of 1 point (₹)" value={value} onChangeText={setValue} placeholder="e.g. 0.25" keyboardType="decimal-pad" />
          <TextField label="Points expiring soon" value={expiring} onChangeText={setExpiring} placeholder="Leave empty if none" keyboardType="number-pad" />
          {expiringValue ? <DateField label="They expire on" value={expiresOn} onChange={setExpiresOn} quickPicks={false} /> : null}
        </Card>

        {problem && (
          <Text variant="caption" color={t.expense}>
            {problem}
          </Text>
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border, backgroundColor: t.background }]}>
        <Button title="Save" onPress={save} disabled={problem !== null || card === null} loading={saving} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
