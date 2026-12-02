import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { deleteLoan, listLoans, saveLoan } from '@/db/planning-repository';
import { formatDay, todayIso } from '@/domain/dates';
import { emiMinor, loanStatus } from '@/domain/loans';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Account } from '@/domain/types';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { useSettings } from '@/features/settings/settings-context';
import { useFormatMoney } from '@/features/privacy/privacy';
import { DateField } from '@/ui/date-field';
import { Button, Card, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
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
  const valid = name.trim() !== '' && principal !== null && principal > 0 && rateValid && tenureValid;
  const terms = valid ? { principalMinor: principal!, annualRateBp: Math.round(rate * 100), tenureMonths: tenure, firstEmiDate } : null;
  const preview = terms ? loanStatus(terms, todayIso()) : null;

  async function save() {
    if (!terms) return;
    setSaving(true);
    try {
      await saveLoan(db, { ...terms, name, lender, accountId }, todayIso(), id);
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
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: t.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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

        {preview && terms && (
          <Card style={{ backgroundColor: t.primarySoft, borderColor: t.primarySoft }}>
            <Text variant="caption" tone="primary">
              Monthly EMI
            </Text>
            <Text variant="title" tone="primary" tabular>
              {formatMinor(emiMinor(terms.principalMinor, terms.annualRateBp, terms.tenureMonths), currency)}
            </Text>
            <Text variant="caption" tone="primary">
              Total interest {formatMinor(preview.totalInterestMinor, currency)} · ends {formatDay(preview.endDate)}
              {preview.paidInstallments > 0 ? ` · ${preview.paidInstallments} EMIs already paid` : ''}
            </Text>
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
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  deleteButton: { paddingHorizontal: space.lg },
});
