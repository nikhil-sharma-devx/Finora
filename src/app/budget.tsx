import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CategoryPicker } from '@/components/finance';
import { budgetId } from '@/db/ids';
import { deleteBudget, listBudgets, listCategories, saveBudget } from '@/db/repository';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Budget, Category } from '@/domain/types';
import { checkBudgetAlerts } from '@/features/budgets/budget-alerts';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { useSettings } from '@/features/settings/settings-context';
import { KeyboardView } from '@/ui/keyboard-view';
import { Button, Segmented, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const OVERALL = 'overall';

export default function BudgetEditorScreen() {
  const params = useLocalSearchParams<{ categoryId?: string }>();
  const editing = params.categoryId !== undefined;
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();

  const [categories, setCategories] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [scope, setScope] = useState<'overall' | 'category'>(params.categoryId && params.categoryId !== OVERALL ? 'category' : 'overall');
  const [categoryId, setCategoryId] = useState<string | null>(params.categoryId && params.categoryId !== OVERALL ? params.categoryId : null);
  const [amountText, setAmountText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([listCategories(db), listBudgets(db)]).then(([all, existing]) => {
      setCategories(all.filter((c) => c.kind === 'expense'));
      setBudgets(existing);
      const current = existing.find((b) => (b.categoryId ?? OVERALL) === params.categoryId);
      if (current) setAmountText(minorToPlain(current.amountMinor));
    });
  }, [db, params.categoryId]);

  const taken = useMemo(() => new Set(budgets.map((b) => b.categoryId ?? OVERALL)), [budgets]);
  const target = scope === 'overall' ? OVERALL : categoryId;
  const amountMinor = parseAmountToMinor(amountText);
  const alreadyExists = !editing && target !== null && taken.has(target);
  const valid = amountMinor !== null && amountMinor > 0 && target !== null && !alreadyExists;

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      await saveBudget(db, target === OVERALL ? null : target, amountMinor!);
      // Ask for permission here, where the user has just opted into alerts.
      await ensureNotificationPermission();
      await checkBudgetAlerts(db, currency);
      toast({ message: 'Budget saved' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save budget', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    Alert.alert('Remove this budget?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await deleteBudget(db, budgetId(target === OVERALL ? null : target));
          toast({ message: 'Budget removed' });
          router.back();
        },
      },
    ]);
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: editing ? 'Edit budget' : 'New budget' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!editing && (
          <Segmented
            options={[
              { value: 'overall', label: 'All spending' },
              { value: 'category', label: 'One category' },
            ]}
            value={scope}
            onChange={setScope}
          />
        )}
        {scope === 'category' && (
          <CategoryPicker
            categories={editing ? categories : categories.filter((c) => !taken.has(c.id))}
            value={categoryId}
            onChange={setCategoryId}
          />
        )}
        <TextField
          label="Monthly limit"
          large
          prefix={currencySymbol(currency)}
          value={amountText}
          onChangeText={setAmountText}
          placeholder="0"
          keyboardType="decimal-pad"
          autoFocus={editing}
          error={alreadyExists ? 'You already have a budget for this. Edit it from the Budgets tab.' : null}
        />
        <Text variant="caption" tone="subtle">
          Finora alerts you when you reach 80% of this limit and when you go over. Budgets reset at the start of each month.
        </Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {editing && <Button title="Remove" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.deleteButton} />}
        <Button title="Save budget" onPress={save} disabled={!valid} loading={saving} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  deleteButton: { paddingHorizontal: space.lg },
});
