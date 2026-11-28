import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { getAccount, getCardBill, saveCardStatement, type CardBill } from '@/db/accounts-repository';
import { accountLabel } from '@/domain/accounts';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { AccountWithBalance } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { KeyboardView } from '@/ui/keyboard-view';
import { Button, Card, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

/** Lets the user enter the bill amount exactly as printed on the bank's statement. */
export default function CardBillScreen() {
  const formatMinor = useFormatMoney();
  const { accountId, statementDate } = useLocalSearchParams<{ accountId: string; statementDate: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();

  const [card, setCard] = useState<AccountWithBalance | null>(null);
  const [bill, setBill] = useState<CardBill | null>(null);
  const [amountText, setAmountText] = useState('');
  const [minText, setMinText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const theCard = await getAccount(db, accountId, todayIso());
      if (!theCard) return;
      const theBill = await getCardBill(db, theCard, statementDate, todayIso());
      setCard(theCard);
      setBill(theBill);
      if (theBill.confirmed) setAmountText(minorToPlain(theBill.totalDueMinor));
      if (theBill.minDueMinor !== null) setMinText(minorToPlain(theBill.minDueMinor));
    })();
  }, [db, accountId, statementDate]);

  const amountMinor = parseAmountToMinor(amountText);
  const minMinor = minText.trim() === '' ? null : parseAmountToMinor(minText);
  const minError = minMinor !== null && amountMinor !== null && minMinor > amountMinor ? 'The minimum due cannot be more than the total due.' : null;
  const valid = amountMinor !== null && amountMinor >= 0 && (minText.trim() === '' || (minMinor !== null && minMinor >= 0)) && !minError;

  async function save(amount: number | null, min: number | null) {
    setSaving(true);
    try {
      await saveCardStatement(db, accountId, statementDate, amount, min);
      toast({ message: amount === null ? 'Using the calculated amount' : 'Bill amount saved' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save bill', e instanceof Error ? e.message : String(e));
    }
  }

  if (!card || !bill) {
    return (
      <View style={[styles.content, { flex: 1, backgroundColor: t.background }]}>
        <Skeleton height={110} radius={radius.lg} />
      </View>
    );
  }

  return (
    <KeyboardView style={{ flex: 1, backgroundColor: t.background }}>
    <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Bill amount' }} />
      <Card>
        <Text variant="bodyStrong">{accountLabel(card)}</Text>
        <Text variant="caption" tone="muted">
          Generated {formatDay(bill.statementDate)} for {formatDay(bill.cycleStart)} – {formatDay(bill.statementDate)} · due {formatDay(bill.dueDate)}
        </Text>
        <Text variant="caption" tone="muted" tabular>
          Calculated from your transactions: {formatMinor(bill.computedDueMinor, currency)}
        </Text>
      </Card>

      <TextField
        label="Total amount due (from your statement)"
        large
        prefix={currencySymbol(currency)}
        value={amountText}
        onChangeText={setAmountText}
        placeholder={minorToPlain(bill.computedDueMinor)}
        keyboardType="decimal-pad"
        autoFocus
      />
      <TextField
        label="Minimum amount due (optional)"
        prefix={currencySymbol(currency)}
        value={minText}
        onChangeText={setMinText}
        placeholder="0"
        keyboardType="decimal-pad"
        error={minError}
      />

      <Button title="Save bill amount" onPress={() => save(amountMinor, minMinor)} disabled={!valid} loading={saving} />
      {bill.confirmed && <Button title="Use the calculated amount" variant="ghost" onPress={() => save(null, null)} disabled={saving} />}
    </ScrollView>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
});
