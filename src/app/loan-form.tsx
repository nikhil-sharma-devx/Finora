import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { deleteLoan, listLoans, saveLoan } from '@/db/planning-repository';
import { formatDay, todayIso } from '@/domain/dates';
import { amortisation, emiMinor, loanStatus } from '@/domain/loans';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Account } from '@/domain/types';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { useSettings } from '@/features/settings/settings-context';
import { useFormatMoney } from '@/features/privacy/privacy';
import { KeyboardView } from '@/ui/keyboard-view';
import { DateField } from '@/ui/date-field';
import { Button, Card, Chip, ListRow, Text, TextField } from '@/ui/primitives';
import { fonts, radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function LoanFormScreen() {
  const formatMinor = useFormatMoney();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [principalText, setPrincipalText] = useState('');
  const [rateText, setRateText] = useState('');
  const [tenureText, setTenureText] = useState('');
  const [firstEmiDate, setFirstEmiDate] = useState(todayIso);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Some months have their own amount (e.g. a credit line that bills differently each month). */
  const [byMonth, setByMonth] = useState(false);
  /** Months the user typed an amount for: instalment number -> text as typed. */
  const [edited, setEdited] = useState<Record<number, string>>({});
  const [feeText, setFeeText] = useState('');
  const [feeMode, setFeeMode] = useState<'first' | 'spread'>('first');

  useEffect(() => {
    (async () => {
      const today = todayIso();
      const [accs, loans] = await Promise.all([listAccounts(db, today), id ? listLoans(db, today) : []]);
      const payFrom = accs.filter((a) => a.type !== 'credit_card');
      setAccounts(payFrom);
      const loan = loans.find((l) => l.id === id);
      if (loan) {
        setName(loan.name);
        setLender(loan.lender);
        setPrincipalText(minorToPlain(loan.principalMinor));
        setRateText(String(loan.annualRateBp / 100));
        setTenureText(String(loan.tenureMonths));
        setFirstEmiDate(loan.firstEmiDate);
        setAccountId(loan.accountId);
        if (loan.processingFeeMinor > 0) setFeeText(minorToPlain(loan.processingFeeMinor));
        setFeeMode(loan.processingFeeMode);
        const overrides = loan.emiOverrides ?? {};
        if (Object.keys(overrides).length > 0) {
          setByMonth(true);
          setEdited(Object.fromEntries(Object.entries(overrides).map(([n, v]) => [Number(n), minorToPlain(v)])));
        }
      } else {
        setAccountId(payFrom.find((a) => a.type === 'bank')?.id ?? null);
      }
    })();
  }, [db, id]);

  const principal = parseAmountToMinor(principalText);
  const rate = Number(rateText.replace(',', '.'));
  const tenure = Number(tenureText);
  const rateValid = rateText.trim() !== '' && Number.isFinite(rate) && rate >= 0 && rate <= 100;
  const tenureValid = Number.isInteger(tenure) && tenure >= 1 && tenure <= 600;
  const feeMinor = feeText.trim() === '' ? 0 : (parseAmountToMinor(feeText) ?? -1);
  const feeValid = feeMinor >= 0;
  const valid = name.trim() !== '' && principal !== null && principal > 0 && rateValid && tenureValid && feeValid;
  // Months the user changed (within the tenure), as amounts. Unreadable entries block saving.
  const overrides: Record<number, number> = {};
  let badMonth: number | null = null;
  if (byMonth) {
    for (const [n, text] of Object.entries(edited)) {
      const number = Number(n);
      if (number > tenure || text.trim() === '') continue;
      const amount = parseAmountToMinor(text);
      if (amount === null || amount < 0) badMonth ??= number;
      else overrides[number] = amount;
    }
  }
  const terms = valid
    ? {
        principalMinor: principal!,
        annualRateBp: Math.round(rate * 100),
        tenureMonths: tenure,
        firstEmiDate,
        emiOverrides: overrides,
        processingFeeMinor: feeMinor,
        processingFeeMode: feeMode,
      }
    : null;
  const preview = terms ? loanStatus(terms, todayIso()) : null;
  const schedule = terms ? amortisation(terms) : [];
  const totalPayable = schedule.reduce((s, row) => s + row.emiMinor, 0);
  const extraMonths = terms ? schedule.length - terms.tenureMonths : 0;

  async function save() {
    if (!terms) return;
    if (badMonth !== null) {
      Alert.alert('Check the amounts', `Month ${badMonth} does not have a valid amount.`);
      return;
    }
    setSaving(true);
    try {
      // Turning "amounts differ by month" off goes back to the regular EMI every month.
      await saveLoan(
        db,
        { ...terms, emiOverrides: byMonth ? overrides : {}, name, lender, accountId, processingFeeMinor: feeMinor, processingFeeMode: feeMode },
        todayIso(),
        id,
      );
      await ensureNotificationPermission();
      toast({ message: id ? 'Loan updated' : 'Loan added with EMI reminders' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save loan', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!id) return;
    Alert.alert('Delete this loan?', 'Its EMI reminder is removed too. EMIs already recorded are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteLoan(db, id);
          toast({ message: 'Loan deleted' });
          router.dismissTo('/accounts');
        },
      },
    ]);
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: id ? 'Edit loan' : 'Add loan' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Home loan" maxLength={60} />
        <TextField label="Lender (optional)" value={lender} onChangeText={setLender} placeholder="e.g. SBI" maxLength={60} />
        <TextField label="Loan amount" large prefix={currencySymbol(currency)} value={principalText} onChangeText={setPrincipalText} placeholder="0" keyboardType="decimal-pad" />
        <View style={styles.row}>
          <View style={styles.flex}>
            <TextField
              label="Interest rate (% a year)"
              value={rateText}
              onChangeText={setRateText}
              placeholder="8.5"
              keyboardType="decimal-pad"
              error={rateText !== '' && !rateValid ? 'Enter a rate between 0 and 100.' : null}
            />
          </View>
          <View style={styles.flex}>
            <TextField
              label="Tenure (months)"
              value={tenureText}
              onChangeText={(v) => setTenureText(v.replace(/\D/g, ''))}
              placeholder="240"
              keyboardType="number-pad"
              helper={tenureValid ? `${Math.floor(tenure / 12)} yr ${tenure % 12} mo` : undefined}
              error={tenureText !== '' && !tenureValid ? '1 to 600 months.' : null}
            />
          </View>
        </View>
        <DateField label="First EMI date" value={firstEmiDate} onChange={setFirstEmiDate} quickPicks={false} />
        {accounts.length > 0 && <AccountSelect label="EMI paid from" accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="No account" />}

        <TextField
          label="Processing fee (optional)"
          prefix={currencySymbol(currency)}
          value={feeText}
          onChangeText={setFeeText}
          placeholder="0"
          keyboardType="decimal-pad"
          helper="Many Indian lenders charge 1–2% of the loan amount up-front."
          error={feeText !== '' && !feeValid ? 'Enter an amount of zero or more.' : null}
        />
        {feeMinor > 0 && (
          <>
            <Text variant="caption" tone="muted">
              Processing fee charged
            </Text>
            <View style={styles.row}>
              <Chip label="Once with first EMI" selected={feeMode === 'first'} onPress={() => setFeeMode('first')} />
              <Chip label="Spread across tenure" selected={feeMode === 'spread'} onPress={() => setFeeMode('spread')} />
            </View>
          </>
        )}

        <Card>
          <ListRow
            title="Amounts differ by month"
            subtitle="Enter each month's EMI if you already know it"
            onPress={() => setByMonth(!byMonth)}
            right={
              <Switch
                value={byMonth}
                onValueChange={setByMonth}
                trackColor={{ true: t.primary, false: t.borderStrong }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Amounts differ by month"
              />
            }
          />
          {byMonth && terms && (
            <View style={styles.months}>
              <Text variant="caption" tone="muted">
                Each month starts at the regular EMI. Change the ones you know; the last month adjusts so the loan is fully paid.
              </Text>
              {schedule.slice(0, Math.min(terms.tenureMonths, 120)).map((row, i) => {
                const number = i + 1;
                const isEdited = edited[number] !== undefined;
                return (
                  <View key={row.date} style={styles.monthRow}>
                    <Text variant="label" style={styles.flex}>
                      {number}. {formatDay(row.date)}
                    </Text>
                    <TextInput
                      value={isEdited ? edited[number] : minorToPlain(row.emiMinor)}
                      onChangeText={(text) => setEdited((e) => ({ ...e, [number]: text }))}
                      keyboardType="decimal-pad"
                      accessibilityLabel={`EMI ${number} amount`}
                      style={[
                        styles.monthInput,
                        { color: t.text, borderColor: isEdited ? t.primary : t.border, backgroundColor: t.surface, fontFamily: fonts.medium },
                      ]}
                    />
                  </View>
                );
              })}
              {terms.tenureMonths > 120 && (
                <Text variant="caption" tone="muted">
                  For longer loans, change individual months later on the loan&apos;s page.
                </Text>
              )}
              {Object.keys(edited).length > 0 && (
                <Button title="Reset all to the regular EMI" variant="ghost" size="md" onPress={() => setEdited({})} />
              )}
            </View>
          )}
        </Card>

        {preview && terms && (
          <Card style={{ backgroundColor: t.primarySoft, borderColor: t.primarySoft }}>
            <Text variant="caption" tone="primary">
              {byMonth && Object.keys(overrides).length > 0 ? 'Regular EMI (other months as you entered)' : 'Monthly EMI'}
            </Text>
            <Text variant="title" tone="primary" tabular>
              {formatMinor(emiMinor(terms.principalMinor, terms.annualRateBp, terms.tenureMonths), currency)}
            </Text>
            <Text variant="caption" tone="primary">
              Total payable {formatMinor(totalPayable, currency)} · interest {formatMinor(preview.totalInterestMinor, currency)}
              {feeMinor > 0 ? ` · fee ${formatMinor(feeMinor, currency)}` : ''} · ends {formatDay(preview.endDate)}
              {preview.paidInstallments > 0 ? ` · ${preview.paidInstallments} EMIs already paid` : ''}
            </Text>
            {feeMinor > 0 && schedule[0] && (
              <Text variant="caption" tone="primary">
                First EMI {formatMinor(schedule[0].emiMinor, currency)} (EMI {formatMinor(schedule[0].emiMinor - schedule[0].feeMinor, currency)} + fee {formatMinor(schedule[0].feeMinor, currency)}).
              </Text>
            )}
            {feeMinor > 0 && (
              <Text variant="caption" tone="primary">
                {feeMode === 'spread'
                  ? `Fee split evenly across ${terms.tenureMonths} EMIs (~${formatMinor(Math.round(feeMinor / terms.tenureMonths), currency)} each).`
                  : `Fee paid once with the first EMI.`}
              </Text>
            )}
            {extraMonths > 0 && (
              <Text variant="caption" tone="primary">
                The amounts you entered leave something unpaid, so {extraMonths} more {extraMonths === 1 ? 'month is' : 'months are'} added.
              </Text>
            )}
          </Card>
        )}
        <Text variant="caption" tone="subtle">
          Finora reminds you before each EMI and records it when you tap Paid. Figures assume a reducing-balance loan and EMIs paid on
          time.
        </Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {id && <Button title="Delete" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.deleteButton} />}
        <Button title={id ? 'Save' : 'Add loan'} onPress={save} disabled={!valid} loading={saving} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  months: { gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  monthInput: { width: 130, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, fontSize: 16, textAlign: 'right' },
  deleteButton: { paddingHorizontal: space.lg },
});
