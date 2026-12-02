/**
 * The quick-cash sheet: one-tap cash spend logging.
 *
 * Opens from the home screen. Preselects the last-used cash account and
 * category, offers ₹50/₹100/₹200/₹500/₹1000 chips for the amounts people
 * actually spend in cash, saves, and shows an Undo toast. For anything that
 * needs a different category or account, "More options" takes you to the full
 * transaction form with the amount preserved.
 */
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { listAccounts } from '@/db/accounts-repository';
import { createTransaction, deleteTransaction, listCategories } from '@/db/repository';
import { OTHER_EXPENSE_ID } from '@/domain/categories';
import { todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import type { AccountWithBalance, Category } from '@/domain/types';
import { afterSave, saveMessage } from '@/features/quick-add/after-save';
import { getLastCategoryFor, getPreferredCashAccountId, setLastCategoryFor, setPreferredCashAccountId } from '@/features/quick-add/last-transaction';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Button, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const PRESETS_MINOR = [50_00, 100_00, 200_00, 500_00, 1000_00];

export function QuickCashSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title="Quick cash spend" onClose={onClose}>
      {visible && <QuickCashForm onClose={onClose} />}
    </Sheet>
  );
}

function QuickCashForm({ onClose }: { onClose: () => void }) {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const [amountText, setAmountText] = useState('');
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string>(OTHER_EXPENSE_ID);
  const [saving, setSaving] = useState(false);

  // Loads accounts, categories, and the user's last-used cash preferences so the
  // sheet opens on the most likely answer rather than making them choose first.
  useEffect(() => {
    let active = true;
    (async () => {
      const [allAccounts, allCategories, lastCashId, lastCatId] = await Promise.all([
        listAccounts(db, todayIso()),
        listCategories(db, { includeArchived: false }),
        getPreferredCashAccountId(db),
        getLastCategoryFor(db, 'expense'),
      ]);
      if (!active) return;
      setAccounts(allAccounts);
      setCategories(allCategories);
      // Priority: remembered → first cash account → first non-card account.
      const chosen =
        allAccounts.find((a) => a.id === lastCashId) ??
        allAccounts.find((a) => a.type === 'cash') ??
        allAccounts.find((a) => a.type !== 'credit_card') ??
        allAccounts[0] ??
        null;
      setAccountId(chosen?.id ?? null);
      if (lastCatId && allCategories.some((c) => c.id === lastCatId && c.kind === 'expense')) {
        setCategoryId(lastCatId);
      }
    })().catch((e: unknown) => Alert.alert('Could not open quick-cash', String(e)));
    return () => {
      active = false;
    };
  }, [db]);

  const amountMinor = parseAmountToMinor(amountText);
  const canSave = amountMinor !== null && amountMinor > 0 && !saving;

  const account = useMemo(() => accounts.find((a) => a.id === accountId), [accounts, accountId]);
  const expenseCategories = useMemo(() => categories.filter((c) => c.kind === 'expense'), [categories]);

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      const minor = amountMinor!;
      const id = await createTransaction(db, {
        kind: 'expense',
        amountMinor: minor,
        categoryId,
        accountId,
        toAccountId: null,
        note: '',
        occurredOn: todayIso(),
      });
      if (accountId) await setPreferredCashAccountId(db, accountId);
      await setLastCategoryFor(db, 'expense', categoryId);
      const after = await afterSave(db, { amountMinor: minor, kind: 'expense', currency });
      toast({
        message: saveMessage(`${money(minor)} saved`, after),
        action: { label: 'Undo', onPress: () => void deleteTransaction(db, id) },
      });
      onClose();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  function openFullForm() {
    onClose();
    router.push({
      pathname: '/transaction',
      params: amountText ? { amount: amountText, kind: 'expense', accountId: accountId ?? undefined } : { kind: 'expense', accountId: accountId ?? undefined },
    });
  }

  return (
    <>
      <TextField
        label="Amount"
        large
        prefix={currencySymbol(currency)}
        value={amountText}
        onChangeText={setAmountText}
        placeholder="0"
        keyboardType="decimal-pad"
        autoFocus
      />

      <View style={styles.presets}>
        {PRESETS_MINOR.map((preset) => (
          <Pressable
            key={preset}
            accessibilityRole="button"
            accessibilityLabel={`Set amount to ${money(preset)}`}
            onPress={() => setAmountText(String(preset / 100))}
            style={({ pressed }) => [
              styles.chip,
              { borderColor: t.border, backgroundColor: pressed ? t.primarySoft : t.surface },
            ]}>
            <Text variant="label">{money(preset)}</Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.meta}>
        <Text variant="caption" tone="muted">
          Paid from
        </Text>
        <View style={styles.row}>
          {accounts.length === 0 ? (
            <Text tone="muted">No account</Text>
          ) : (
            accounts.map((a) => (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                accessibilityState={{ selected: a.id === accountId }}
                onPress={() => setAccountId(a.id)}
                style={({ pressed }) => [
                  styles.pill,
                  {
                    borderColor: a.id === accountId ? t.primary : t.border,
                    backgroundColor: a.id === accountId ? t.primarySoft : t.surface,
                  },
                  pressed && { opacity: 0.8 },
                ]}>
                <Text variant="caption" color={a.id === accountId ? t.primary : undefined}>
                  {a.name}
                </Text>
              </Pressable>
            ))
          )}
        </View>
      </View>

      <View style={styles.meta}>
        <Text variant="caption" tone="muted">
          Category
        </Text>
        <View style={styles.row}>
          {expenseCategories.slice(0, 8).map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="button"
              accessibilityState={{ selected: c.id === categoryId }}
              onPress={() => setCategoryId(c.id)}
              style={({ pressed }) => [
                styles.pill,
                {
                  borderColor: c.id === categoryId ? t.primary : t.border,
                  backgroundColor: c.id === categoryId ? t.primarySoft : t.surface,
                },
                pressed && { opacity: 0.8 },
              ]}>
              <Text variant="caption" color={c.id === categoryId ? t.primary : undefined}>
                {c.name}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Button
        title={canSave && account ? `Save ${money(amountMinor!)} to ${account.name}` : 'Save'}
        onPress={save}
        disabled={!canSave}
        loading={saving}
      />
      <Button title="More options" variant="ghost" icon="chevron-right" onPress={openFullForm} />
    </>
  );
}

const styles = StyleSheet.create({
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  meta: { gap: space.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs + 2 },
  pill: { paddingHorizontal: space.md, paddingVertical: space.xs + 2, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
});
