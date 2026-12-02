import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSelect, CategoryPicker } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { listCategories } from '@/db/repository';
import { deleteSplit, getSplit, listPeople, savePerson, saveSplit, type Person } from '@/db/splits-repository';
import { OTHER_EXPENSE_ID } from '@/domain/categories';
import { todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { equalShares, validateSplit } from '@/domain/splits';
import type { Account, Category } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { Button, Chip, Segmented, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

type Method = 'equal' | 'custom';

export default function SplitFormScreen() {
  const params = useLocalSearchParams<{ id?: string; personId?: string }>();
  const id = params.id;
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();
  const money = useFormatMoney();

  const [people, setPeople] = useState<Person[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [title, setTitle] = useState('');
  const [totalText, setTotalText] = useState('');
  const [occurredOn, setOccurredOn] = useState(todayIso);
  const [paidBy, setPaidBy] = useState<string>('me');
  const [selected, setSelected] = useState<string[]>(params.personId ? [params.personId] : []);
  const [method, setMethod] = useState<Method>('equal');
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [categoryId, setCategoryId] = useState<string | null>(OTHER_EXPENSE_ID);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [newPerson, setNewPerson] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [ppl, cats, accs, existing] = await Promise.all([
        listPeople(db),
        listCategories(db),
        listAccounts(db, todayIso()),
        id ? getSplit(db, id) : null,
      ]);
      setPeople(ppl);
      setCategories(cats.filter((c) => c.kind === 'expense'));
      setAccounts(accs);
      if (existing) {
        setTitle(existing.title);
        setTotalText(minorToPlain(existing.totalMinor));
        setOccurredOn(existing.occurredOn);
        setPaidBy(existing.paidBy);
        setSelected([...existing.shares.keys()]);
        setCategoryId(existing.categoryId);
        setAccountId(existing.accountId);
        // Show saved amounts exactly as they were, as custom shares.
        setMethod('custom');
        setCustom({ me: minorToPlain(existing.myShareMinor), ...Object.fromEntries([...existing.shares].map(([p, v]) => [p, minorToPlain(v)])) });
      } else {
        setAccountId(accs.find((a) => a.type === 'bank')?.id ?? accs[0]?.id ?? null);
      }
    })();
  }, [db, id]);

  const total = parseAmountToMinor(totalText) ?? 0;
  const shares = useMemo(() => {
    const map = new Map<string, number>();
    if (method === 'equal') {
      const parts = equalShares(total, selected.length + 1);
      selected.forEach((p, i) => map.set(p, parts[i + 1] ?? 0));
      return { mine: parts[0] ?? 0, others: map };
    }
    selected.forEach((p) => map.set(p, parseAmountToMinor(custom[p] ?? '') ?? 0));
    return { mine: parseAmountToMinor(custom.me ?? '') ?? 0, others: map };
  }, [method, total, selected, custom]);

  const effectivePaidBy = paidBy !== 'me' && !selected.includes(paidBy) ? 'me' : paidBy;
  const input = {
    title,
    occurredOn,
    totalMinor: total,
    myShareMinor: shares.mine,
    paidBy: effectivePaidBy,
    categoryId,
    accountId: effectivePaidBy === 'me' ? accountId : null,
    shares: shares.others,
  };
  const problem = title.trim() === '' ? 'Add what it was for.' : validateSplit(input);
  const customSum = shares.mine + [...shares.others.values()].reduce((s, v) => s + v, 0);

  async function addPerson() {
    const name = newPerson.trim();
    if (!name) return;
    const pid = await savePerson(db, name);
    setPeople(await listPeople(db));
    setSelected((s) => [...s, pid]);
    setNewPerson('');
  }

  function toggle(pid: string) {
    setSelected((s) => (s.includes(pid) ? s.filter((x) => x !== pid) : [...s, pid]));
  }

  async function save() {
    if (problem) return;
    setSaving(true);
    try {
      await saveSplit(db, input, id);
      toast({ message: id ? 'Split updated' : 'Split saved' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save split', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!id) return;
    Alert.alert('Delete this split?', 'Its transactions are removed and balances with these people are updated.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteSplit(db, id);
          toast({ message: 'Split deleted' });
          router.back();
        },
      },
    ]);
  }

  // Any account can pay a shared bill, including a credit card.
  const payers = accounts;

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: t.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: id ? 'Edit split' : 'Split a bill' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TextField label="What was it for?" value={title} onChangeText={setTitle} placeholder="e.g. Dinner at Toit" maxLength={120} autoFocus={!id} />
        <TextField label="Total bill" large prefix={currencySymbol(currency)} value={totalText} onChangeText={setTotalText} placeholder="0" keyboardType="decimal-pad" />

        <View style={styles.field}>
          <Text variant="caption" tone="muted">
            Split with
          </Text>
          <View style={styles.chips}>
            {people.map((p) => (
              <Chip key={p.id} label={p.name} selected={selected.includes(p.id)} onPress={() => toggle(p.id)} />
            ))}
          </View>
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextField value={newPerson} onChangeText={setNewPerson} placeholder="Add a person" onSubmitEditing={addPerson} returnKeyType="done" />
            </View>
            <Button title="Add" variant="secondary" size="md" onPress={addPerson} disabled={newPerson.trim() === ''} />
          </View>
        </View>

        {selected.length > 0 && (
          <>
            <View style={styles.field}>
              <Text variant="caption" tone="muted">
                Who paid?
              </Text>
              <View style={styles.chips}>
                <Chip label="You" selected={effectivePaidBy === 'me'} onPress={() => setPaidBy('me')} />
                {selected.map((pid) => (
                  <Chip key={pid} label={people.find((p) => p.id === pid)?.name ?? 'Someone'} selected={effectivePaidBy === pid} onPress={() => setPaidBy(pid)} />
                ))}
              </View>
            </View>

            <Segmented
              options={[
                { value: 'equal', label: 'Split equally' },
                { value: 'custom', label: 'Custom amounts' },
              ]}
              value={method}
              onChange={setMethod}
            />

            {method === 'equal' ? (
              <Text variant="label" tone="muted">
                {money(shares.mine, currency)} each, for you and {selected.length} other{selected.length === 1 ? '' : 's'}.
              </Text>
            ) : (
              <View style={styles.field}>
                <TextField label="Your share" prefix={currencySymbol(currency)} value={custom.me ?? ''} onChangeText={(v) => setCustom((c) => ({ ...c, me: v }))} placeholder="0" keyboardType="decimal-pad" />
                {selected.map((pid) => (
                  <TextField
                    key={pid}
                    label={people.find((p) => p.id === pid)?.name ?? 'Someone'}
                    prefix={currencySymbol(currency)}
                    value={custom[pid] ?? ''}
                    onChangeText={(v) => setCustom((c) => ({ ...c, [pid]: v }))}
                    placeholder="0"
                    keyboardType="decimal-pad"
                  />
                ))}
                <Text variant="caption" tone={customSum === total ? 'muted' : 'expense'} tabular>
                  {customSum === total ? 'Shares add up to the total.' : `Shares add up to ${money(customSum, currency)} of ${money(total, currency)}.`}
                </Text>
              </View>
            )}

            <CategoryPicker label="Category (your share)" categories={categories} value={categoryId} onChange={setCategoryId} />
            {effectivePaidBy === 'me' && payers.length > 0 && (
              <AccountSelect label="You paid from" accounts={payers} value={accountId} onChange={setAccountId} noneLabel="No account" />
            )}
          </>
        )}

        <DateField label="Date" value={occurredOn} onChange={setOccurredOn} />

        <Text variant="caption" tone="subtle">
          Only your share counts as your spending.{' '}
          {effectivePaidBy === 'me'
            ? 'The rest is recorded as money you lent, which comes back when friends settle up.'
            : 'Your share is recorded as an expense you owe them, until you settle up.'}
        </Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {id && <Button title="Delete" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.side} />}
        <Button title={id ? 'Save' : 'Save split'} onPress={save} disabled={problem !== null} loading={saving} style={styles.flex} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  field: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  side: { paddingHorizontal: space.lg },
});
