import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect } from '@/components/finance';
import { getCardBill, listAccounts, type CardBill } from '@/db/accounts-repository';
import { createTransaction } from '@/db/repository';
import { accountLabel } from '@/domain/accounts';
import { formatDay, todayIso } from '@/domain/dates';
import { estimateCardInterestMinor } from '@/domain/loans';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { AccountWithBalance } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { Icon } from '@/ui/icon';
import { Button, Card, Chip, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

/** Records a credit card bill payment as a transfer into the card, so it reduces what's owed without counting as spending. */
export default function CardPaymentScreen() {
  const formatMinor = useFormatMoney();
  const { accountId, statementDate } = useLocalSearchParams<{ accountId: string; statementDate: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();

  const [card, setCard] = useState<AccountWithBalance | null>(null);
  const [sources, setSources] = useState<AccountWithBalance[]>([]);
  const [bill, setBill] = useState<CardBill | null>(null);
  const [amountText, setAmountText] = useState('');
  const [fromId, setFromId] = useState<string | null>(null);
  const [paidOn, setPaidOn] = useState(todayIso);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const today = todayIso();
      const accounts = await listAccounts(db, today);
      const theCard = accounts.find((a) => a.id === accountId);
      if (!theCard) return;
      const theBill = await getCardBill(db, theCard, statementDate, today);
      const payFrom = accounts.filter((a) => a.type !== 'credit_card');
      setCard(theCard);
      setBill(theBill);
      setSources(payFrom);
      setFromId(payFrom.find((a) => a.type === 'bank')?.id ?? payFrom[0]?.id ?? null);
      const left = Math.max(theBill.totalDueMinor - theBill.paidMinor, 0);
      if (left > 0) setAmountText(minorToPlain(left));
    })();
  }, [db, accountId, statementDate]);

  const amountMinor = parseAmountToMinor(amountText);
  const valid = amountMinor !== null && amountMinor > 0;

  async function save() {
    if (!valid || !card) return;
    setSaving(true);
    try {
      await createTransaction(db, {
        kind: 'transfer',
        amountMinor: amountMinor!,
        categoryId: null,
        accountId: fromId,
        toAccountId: card.id,
        note: `${accountLabel(card)} bill payment`,
        occurredOn: paidOn,
      });
      toast({ message: 'Payment recorded' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not record payment', e instanceof Error ? e.message : String(e));
    }
  }

  if (!card || !bill) {
    return (
      <View style={[styles.content, { flex: 1, backgroundColor: t.background }]}>
        <Skeleton height={110} radius={radius.lg} />
        <Skeleton height={72} />
      </View>
    );
  }
  const remaining = Math.max(bill.totalDueMinor - bill.paidMinor, 0);

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: t.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: 'Pay card bill' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card>
          <Text variant="bodyStrong">{accountLabel(card)}</Text>
          <Text variant="caption" tone="muted">
            Bill of {formatDay(bill.statementDate)} · due {formatDay(bill.dueDate)}
          </Text>
          <View style={styles.summary}>
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                Total due
              </Text>
              <Text variant="bodyStrong" tabular>
                {formatMinor(bill.totalDueMinor, currency)}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                Paid so far
              </Text>
              <Text variant="bodyStrong" tabular tone="income">
                {formatMinor(bill.paidMinor, currency)}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                Left
              </Text>
              <Text variant="bodyStrong" tabular>
                {formatMinor(remaining, currency)}
              </Text>
            </View>
          </View>
        </Card>

        <TextField
          label="Amount paid"
          large
          prefix={currencySymbol(currency)}
          value={amountText}
          onChangeText={setAmountText}
          placeholder="0"
          keyboardType="decimal-pad"
        />
        <View style={styles.chips}>
          {remaining > 0 && (
            <Chip label={`Full ${formatMinor(remaining, currency)}`} selected={amountMinor === remaining} onPress={() => setAmountText(minorToPlain(remaining))} />
          )}
          {bill.minDueMinor !== null && bill.minDueMinor > 0 && (
            <Chip
              label={`Minimum ${formatMinor(bill.minDueMinor, currency)}`}
              selected={amountMinor === bill.minDueMinor}
              onPress={() => setAmountText(minorToPlain(bill.minDueMinor!))}
            />
          )}
        </View>
        {amountMinor !== null && amountMinor > 0 && amountMinor < remaining && (
          <View style={[styles.notice, { backgroundColor: t.warningSoft }]}>
            <Icon name="circle-alert" size={16} color={t.warning} />
            <Text variant="caption" tone="warning" style={styles.flex}>
              Paying less than the full amount means interest on the rest: roughly {formatMinor(estimateCardInterestMinor(remaining - amountMinor), currency)} a
              month at the ~3.5% monthly rate typical for Indian cards (check your statement for your card&apos;s rate). Interest can also
              apply to new purchases until the balance is cleared.
            </Text>
          </View>
        )}

        <AccountSelect label="Paid from" accounts={sources} value={fromId} onChange={setFromId} noneLabel="Outside Finora" />
        <DateField label="Paid on" value={paidOn} onChange={setPaidOn} maximumDate={todayIso()} />
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        <Button title="Save payment" onPress={save} disabled={!valid} loading={saving} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  summary: { flexDirection: 'row', gap: space.md, marginTop: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: -space.sm },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, alignItems: 'flex-start' },
  footer: { paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
