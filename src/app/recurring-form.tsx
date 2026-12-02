import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect, CategoryPicker } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { deleteRecurring, getRecurring, processDueRecurring, saveRecurring, type RecurringMode } from '@/db/planning-repository';
import { listCategories } from '@/db/repository';
import { OTHER_EXPENSE_ID, OTHER_INCOME_ID } from '@/domain/categories';
import { todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { FREQUENCY_LABEL, type Frequency } from '@/domain/recurrence';
import type { Account, Category, TxKind } from '@/domain/types';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { useSettings } from '@/features/settings/settings-context';
import { KeyboardView } from '@/ui/keyboard-view';
import { DateField } from '@/ui/date-field';
import { Button, Card, Chip, ListRow, Segmented, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const FREQUENCIES: Frequency[] = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'];

const SUGGESTIONS: { name: string; kind: TxKind; categoryId: string; mode: RecurringMode }[] = [
  { name: 'Rent', kind: 'expense', categoryId: 'cat_rent', mode: 'remind' },
  { name: 'Electricity', kind: 'expense', categoryId: 'cat_bills', mode: 'remind' },
  { name: 'Mobile recharge', kind: 'expense', categoryId: 'cat_bills', mode: 'remind' },
  { name: 'SIP', kind: 'expense', categoryId: 'cat_investments', mode: 'auto' },
  { name: 'Netflix', kind: 'expense', categoryId: 'cat_entertainment', mode: 'auto' },
  { name: 'Salary', kind: 'income', categoryId: 'cat_salary', mode: 'auto' },
];

export default function RecurringFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();

  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TxKind>('expense');
  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(OTHER_EXPENSE_ID);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [toAccountId, setToAccountId] = useState<string | null>(null);
  const [frequency, setFrequency] = useState<Frequency>('monthly');
  const [anchorDate, setAnchorDate] = useState(todayIso);
  const [hasEnd, setHasEnd] = useState(false);
  const [endDate, setEndDate] = useState(todayIso);
  const [mode, setMode] = useState<RecurringMode>('remind');
  const [saving, setSaving] = useState(false);
  const [isLoanEmi, setIsLoanEmi] = useState(false);

  useEffect(() => {
    (async () => {
      const [cats, accs, rule] = await Promise.all([listCategories(db), listAccounts(db, todayIso()), id ? getRecurring(db, id) : null]);
      setCategories(cats);
      setAccounts(accs);
      if (rule) {
        setName(rule.name);
        setKind(rule.kind);
        setAmountText(minorToPlain(rule.amountMinor));
        setCategoryId(rule.categoryId);
        setAccountId(rule.accountId);
        setToAccountId(rule.toAccountId);
        setFrequency(rule.frequency);
        setAnchorDate(rule.anchorDate);
        setHasEnd(rule.endDate !== null);
        if (rule.endDate) setEndDate(rule.endDate);
        setMode(rule.mode);
        setIsLoanEmi(rule.id.startsWith('rec-loan-'));
      } else {
        setAccountId(accs.find((a) => a.type === 'bank')?.id ?? accs[0]?.id ?? null);
      }
    })();
  }, [db, id]);

  const visibleCategories = useMemo(() => categories.filter((c) => c.kind === kind), [categories, kind]);
  const amountMinor = parseAmountToMinor(amountText);
  const valid = name.trim() !== '' && amountMinor !== null && amountMinor > 0 && (kind !== 'transfer' || accountId !== toAccountId);

  function changeKind(next: TxKind) {
    setKind(next);
    if (next !== 'transfer' && !categories.some((c) => c.id === categoryId && c.kind === next)) {
      setCategoryId(next === 'expense' ? OTHER_EXPENSE_ID : OTHER_INCOME_ID);
    }
  }

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      await saveRecurring(
        db,
        {
          name,
          kind,
          amountMinor: amountMinor!,
          categoryId: kind === 'transfer' ? null : categoryId,
          accountId,
          toAccountId: kind === 'transfer' ? toAccountId : null,
          frequency,
          anchorDate,
          endDate: hasEnd ? endDate : null,
          mode,
          note: '',
        },
        id,
        // Never back-fill the past: the schedule starts from today or its start date, whichever is later.
        anchorDate > todayIso() ? anchorDate : todayIso(),
      );
      // An automatic item due today is recorded now, not at the next app launch.
      if (mode === 'auto') await processDueRecurring(db, todayIso());
      if (mode === 'remind') await ensureNotificationPermission();
      toast({ message: id ? 'Saved' : `${name.trim()} added` });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!id) return;
    Alert.alert(`Delete "${name}"?`, 'Transactions it already added are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteRecurring(db, id);
          toast({ message: 'Deleted' });
          router.back();
        },
      },
    ]);
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: id ? 'Edit recurring item' : 'New recurring item' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {isLoanEmi && (
          <Text variant="caption" tone="muted">
            This reminder belongs to a loan. Change the loan itself to change its amount or dates.
          </Text>
        )}
        {!id && (
          <View style={styles.chips}>
            {SUGGESTIONS.map((s) => (
              <Chip
                key={s.name}
                label={s.name}
                selected={name === s.name}
                onPress={() => {
                  setName(s.name);
                  setKind(s.kind);
                  setCategoryId(s.categoryId);
                  setMode(s.mode);
                }}
              />
            ))}
          </View>
        )}
        <Segmented
          options={[
            { value: 'expense', label: 'Expense', color: t.expense },
            { value: 'income', label: 'Income', color: t.income },
            { value: 'transfer', label: 'Transfer', color: t.primary },
          ]}
          value={kind}
          onChange={changeKind}
        />
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Rent" maxLength={80} />
        <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} placeholder="0" keyboardType="decimal-pad" />

        {kind === 'transfer' ? (
          <>
            <AccountSelect label="From" accounts={accounts} value={accountId} onChange={setAccountId} exclude={toAccountId} noneLabel="Outside Finora" />
            <AccountSelect label="To" accounts={accounts} value={toAccountId} onChange={setToAccountId} exclude={accountId} noneLabel="Outside Finora" />
          </>
        ) : (
          <>
            <CategoryPicker categories={visibleCategories} value={categoryId} onChange={setCategoryId} />
            {accounts.length > 0 && (
              <AccountSelect label={kind === 'expense' ? 'Paid from' : 'Received in'} accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="No account" />
            )}
          </>
        )}

        <Text variant="caption" tone="muted">
          Repeats
        </Text>
        <View style={styles.chips}>
          {FREQUENCIES.map((f) => (
            <Chip key={f} label={FREQUENCY_LABEL[f]} selected={frequency === f} onPress={() => setFrequency(f)} />
          ))}
        </View>
        <DateField label="First date" value={anchorDate} onChange={setAnchorDate} quickPicks={false} />

        <Card>
          <ListRow
            title="Ends on a date"
            subtitle={hasEnd ? undefined : 'Repeats until you delete it'}
            right={<Switch value={hasEnd} onValueChange={setHasEnd} trackColor={{ true: t.primary, false: t.borderStrong }} thumbColor="#FFFFFF" accessibilityLabel="Ends on a date" />}
          />
          {hasEnd && <DateField label="Last date" value={endDate} onChange={setEndDate} quickPicks={false} />}
        </Card>

        <Text variant="caption" tone="muted">
          How Finora handles it
        </Text>
        <Segmented
          options={[
            { value: 'remind', label: 'Remind me' },
            { value: 'auto', label: 'Add automatically' },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Text variant="caption" tone="subtle">
          {mode === 'remind'
            ? 'You get a reminder the day before and on the day. Tap Paid to record it (you can change the amount, e.g. for a bill that varies).'
            : 'Finora records it on its date, even if you don’t open the app that day.'}
        </Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {id && <Button title="Delete" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.deleteButton} />}
        <Button title={id ? 'Save' : 'Add'} onPress={save} disabled={!valid} loading={saving} style={styles.flex} />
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
