import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getAccount } from '@/db/accounts-repository';
import { deleteEmi, getEmi, getEmiForPurchase, saveEmi } from '@/db/emi-repository';
import { getTransaction } from '@/db/repository';
import { nextStatementDate } from '@/domain/credit-card';
import { formatDay, todayIso, type IsoDate } from '@/domain/dates';
import { EMI_TENURES, emiProgress, firstBillDateFor, validateEmi, type CardEmi } from '@/domain/emi';
import { currencySymbol, formatMinor, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { EmiFeeMode } from '@/domain/pay-options';
import type { AccountWithBalance } from '@/domain/types';
import { useSettings } from '@/features/settings/settings-context';
import { KeyboardView } from '@/ui/keyboard-view';
import { Button, Card, Chip, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

/** "15" -> 1500 basis points; accepts decimals like "13.5". */
function parseRateBp(text: string): number | null {
  const t = text.trim();
  if (t === '') return 0;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t) || Number(t) > 100) return null;
  return Math.round(Number(t) * 100);
}

/**
 * Adds or edits a credit card EMI. Three ways in:
 * - `txId`: a card purchase just recorded (or opened) is converted to EMI;
 * - `accountId`: an EMI already running on the card when it was added to Finora;
 * - `id`: editing an existing EMI.
 */
export default function EmiFormScreen() {
  const params = useLocalSearchParams<{ id?: string; txId?: string; accountId?: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { currency } = useSettings();

  const [loaded, setLoaded] = useState(false);
  const [existing, setExisting] = useState<CardEmi | null>(null);
  const [card, setCard] = useState<AccountWithBalance | null>(null);
  const [purchase, setPurchase] = useState<{ id: string; date: IsoDate } | null>(null);
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [tenure, setTenure] = useState(6);
  const [tenureText, setTenureText] = useState('');
  const [rateText, setRateText] = useState('');
  const [feeText, setFeeText] = useState('');
  const [feeMode, setFeeMode] = useState<EmiFeeMode>('first');
  const [firstBill, setFirstBill] = useState<IsoDate | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const today = todayIso();
      let emi = params.id ? await getEmi(db, params.id) : null;
      // A purchase already converted opens its EMI rather than creating a second one.
      if (!emi && params.txId) emi = await getEmiForPurchase(db, params.txId);
      const tx = params.txId ? await getTransaction(db, params.txId) : emi?.purchaseTxId ? await getTransaction(db, emi.purchaseTxId) : null;
      const accountId = emi?.accountId ?? tx?.accountId ?? params.accountId;
      const account = accountId ? await getAccount(db, accountId, today) : null;
      if (!active) return;
      setCard(account);
      if (emi) {
        setExisting(emi);
        setName(emi.name);
        setAmountText(minorToPlain(emi.principalMinor));
        setTenure(emi.tenureMonths);
        if (!(EMI_TENURES as readonly number[]).includes(emi.tenureMonths)) setTenureText(String(emi.tenureMonths));
        setRateText(emi.annualRateBp ? String(emi.annualRateBp / 100) : '');
        setFeeText(emi.processingFeeMinor ? minorToPlain(emi.processingFeeMinor) : '');
        setFeeMode(emi.processingFeeMode);
        setFirstBill(emi.firstBillDate);
      } else if (tx && account?.statementDay) {
        setName(tx.note || 'Purchase');
        setAmountText(minorToPlain(tx.amountMinor));
        setFirstBill(firstBillDateFor(tx.occurredOn, account.statementDay));
      } else if (account?.statementDay) {
        setFirstBill(nextStatementDate(today, account.statementDay));
      }
      if (tx) setPurchase({ id: tx.id, date: tx.occurredOn });
      setLoaded(true);
    })();
    return () => {
      active = false;
    };
    // Loads once for the screen's params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statementDay = card?.statementDay ?? null;
  const running = !purchase; // an EMI that was already going when the card was added
  const principalMinor = parseAmountToMinor(amountText) ?? 0;
  const annualRateBp = parseRateBp(rateText);
  const feeMinor = feeText.trim() === '' ? 0 : (parseAmountToMinor(feeText) ?? -1);
  const tenureMonths = tenureText.trim() ? Number(tenureText) : tenure;
  const problem =
    annualRateBp === null
      ? 'Enter the interest as a yearly percentage from 0 to 100, e.g. 15 or 13.5.'
      : validateEmi({ name, principalMinor, tenureMonths, annualRateBp, processingFeeMinor: feeMinor });
  const startDate: IsoDate = purchase?.date ?? existing?.startDate ?? card?.balanceAsOf ?? todayIso();

  const preview =
    statementDay && firstBill && !problem
      ? emiProgress(
          {
            id: '',
            accountId: '',
            name,
            principalMinor,
            tenureMonths,
            annualRateBp: annualRateBp ?? 0,
            processingFeeMinor: feeMinor,
            processingFeeMode: feeMode,
            firstBillDate: firstBill,
            startDate,
            purchaseTxId: null,
            completedNotified: false,
          },
          statementDay,
          // Progress as of the first bill's eve: shows the whole plan ahead.
          startDate,
        )
      : null;

  // The next few statements, for choosing when the first instalment is billed.
  const billChoices: IsoDate[] = [];
  if (statementDay) {
    let d = firstBillDateFor(running ? todayIso() : startDate, statementDay);
    if (existing && existing.firstBillDate < d) billChoices.push(existing.firstBillDate);
    for (let i = 0; i < 3; i++) {
      billChoices.push(d);
      d = nextStatementDate(d, statementDay);
    }
  }

  async function save() {
    if (!card || !statementDay || !firstBill || problem) return;
    setSaving(true);
    try {
      await saveEmi(
        db,
        {
          accountId: card.id,
          name,
          principalMinor,
          tenureMonths,
          annualRateBp: annualRateBp ?? 0,
          processingFeeMinor: feeMinor,
          processingFeeMode: feeMode,
          firstBillDate: firstBill,
          startDate,
          purchaseTxId: purchase?.id ?? null,
        },
        existing?.id,
      );
      toast({ message: existing ? 'EMI updated' : `${name.trim()} added as an EMI` });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!existing) return;
    Alert.alert(
      'Remove this EMI?',
      running
        ? 'Its remaining instalments will no longer be tracked or added to your bills. Instalments already recorded stay.'
        : 'Its remaining instalments will count as due on the card straight away. Interest already recorded stays. The purchase itself is not deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await deleteEmi(db, existing.id);
            toast({ message: 'EMI removed' });
            router.back();
          },
        },
      ],
    );
  }

  if (loaded && (!card || card.type !== 'credit_card' || !statementDay)) {
    return (
      <View style={[styles.content, { flex: 1, backgroundColor: t.background }]}>
        <Stack.Screen options={{ title: 'EMI' }} />
        <Text tone="muted">EMIs can be added to a credit card that has its bill date set. Set the bill date in the card&apos;s settings first.</Text>
      </View>
    );
  }

  const title = existing ? 'Edit EMI' : running ? 'Add a running EMI' : 'Convert to EMI';
  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="caption" tone="muted">
          {running
            ? 'Already paying an EMI on this card? Enter what is still left to be billed and how many instalments remain. It counts towards the card’s used limit, and each instalment is added to the bill that charges it.'
            : 'The purchase stays as one expense on the day you bought it. Your card bills it in monthly instalments, so each bill asks only for that month’s instalment.'}
        </Text>
        <TextField label="What is it for" value={name} onChangeText={setName} placeholder="e.g. Phone" maxLength={80} />
        <TextField
          label={running ? 'Amount still to be billed' : 'Amount converted to EMI'}
          large
          prefix={currencySymbol(currency)}
          value={amountText}
          onChangeText={setAmountText}
          placeholder="0"
          keyboardType="decimal-pad"
        />
        <Text variant="caption" tone="muted">
          {running ? 'Instalments left' : 'Number of instalments'}
        </Text>
        <View style={styles.chips}>
          {EMI_TENURES.map((m) => (
            <Chip
              key={m}
              label={`${m} months`}
              selected={!tenureText.trim() && tenure === m}
              onPress={() => {
                setTenure(m);
                setTenureText('');
              }}
            />
          ))}
        </View>
        <TextField label="Other number of months (optional)" value={tenureText} onChangeText={setTenureText} placeholder="e.g. 10" keyboardType="number-pad" maxLength={2} />
        <TextField
          label="Interest per year (%)"
          value={rateText}
          onChangeText={setRateText}
          placeholder="0 for a no-cost EMI"
          keyboardType="decimal-pad"
          maxLength={5}
        />
        {!running && (
          <>
            <TextField label="Processing fee (optional)" prefix={currencySymbol(currency)} value={feeText} onChangeText={setFeeText} placeholder="0" keyboardType="decimal-pad" />
            {feeMinor > 0 && (
              <>
                <Text variant="caption" tone="muted">
                  Processing fee charged
                </Text>
                <View style={styles.chips}>
                  <Chip label="With first EMI" selected={feeMode === 'first'} onPress={() => setFeeMode('first')} />
                  <Chip label="Spread across tenure" selected={feeMode === 'spread'} onPress={() => setFeeMode('spread')} />
                </View>
              </>
            )}
          </>
        )}
        <Text variant="caption" tone="muted">
          {running ? 'Next instalment is billed on' : 'First instalment is billed on'}
        </Text>
        <View style={styles.chips}>
          {billChoices.map((d) => (
            <Chip key={d} label={formatDay(d)} selected={firstBill === d} onPress={() => setFirstBill(d)} />
          ))}
        </View>

        {preview ? (
          <Card>
            <Text variant="title" tabular>
              {formatMinor(preview.monthlyMinor, currency)} / month
            </Text>
            <Text tone="muted">
              {tenureMonths} instalments, the last billed on {formatDay(preview.lastBillDate)}.
              {preview.totalInterestMinor > 0 ? ` Interest in total: ${formatMinor(preview.totalInterestMinor, currency)}.` : ' No interest.'}
              {feeMinor > 0
                ? feeMode === 'spread'
                  ? ` Processing fee ${formatMinor(feeMinor, currency)} spread across ${tenureMonths} instalments.`
                  : ` Processing fee ${formatMinor(feeMinor, currency)} with the first instalment, so the first bill is ${formatMinor(preview.monthlyMinor + feeMinor, currency)}.`
                : ''}
            </Text>
            <Text variant="caption" tone="subtle">
              Finora reminds you when the last instalment is billed. After that the EMI is kept as a past record.
            </Text>
          </Card>
        ) : (
          problem && amountText.trim() !== '' && (
            <Text variant="caption" tone="expense">
              {problem}
            </Text>
          )
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {existing && <Button title="Remove" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.deleteButton} />}
        <Button title={existing ? 'Save' : 'Add EMI'} onPress={save} disabled={!loaded || !!problem || !firstBill} loading={saving} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  deleteButton: { paddingHorizontal: space.lg },
});
