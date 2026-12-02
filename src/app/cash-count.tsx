import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getAccount } from '@/db/accounts-repository';
import { createTransaction } from '@/db/repository';
import { OTHER_EXPENSE_ID, OTHER_INCOME_ID } from '@/domain/categories';
import { todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import type { AccountWithBalance } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { KeyboardView } from '@/ui/keyboard-view';
import { Button, Card, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

/**
 * Count your cash: type what's actually in your wallet and Finora records the difference from what it
 * expected, as "Unrecorded cash spending" (or cash found). Small cash spends are the easiest to forget.
 */
export default function CashCountScreen() {
  const { accountId } = useLocalSearchParams<{ accountId: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const [account, setAccount] = useState<AccountWithBalance | null>(null);
  const [counted, setCounted] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getAccount(db, accountId, todayIso()).then(setAccount);
  }, [db, accountId]);

  const countedMinor = parseAmountToMinor(counted);
  const diff = account && countedMinor !== null ? countedMinor - account.balanceMinor : null;

  async function save() {
    if (!account || diff === null || diff === 0) return;
    setSaving(true);
    try {
      await createTransaction(db, {
        kind: diff < 0 ? 'expense' : 'income',
        amountMinor: Math.abs(diff),
        categoryId: diff < 0 ? OTHER_EXPENSE_ID : OTHER_INCOME_ID,
        accountId: account.id,
        toAccountId: null,
        note: diff < 0 ? 'Unrecorded cash spending (cash count)' : 'Cash found (cash count)',
        occurredOn: todayIso(),
      });
      toast({ message: `${account.name} now shows ${money(countedMinor ?? 0)}` });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: 'Count your cash' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text tone="muted">
          Count the notes and coins in your wallet. Finora records the difference, so your cash balance matches real life again.
        </Text>
        {account && (
          <Card>
            <Text variant="caption" tone="muted">
              Finora expects
            </Text>
            <Text variant="headline" tabular>
              {money(account.balanceMinor)}
            </Text>
          </Card>
        )}
        <TextField label="Cash you have now" value={counted} onChangeText={setCounted} prefix={currencySymbol(currency)} large keyboardType="decimal-pad" autoFocus placeholder="0" />
        {diff !== null && diff !== 0 && (
          <Text color={diff < 0 ? t.expense : t.income} tabular>
            {diff < 0
              ? `${money(-diff)} was spent without being recorded. It will be added as “Unrecorded cash spending”, which you can edit later.`
              : `You have ${money(diff)} more than expected. It will be added as cash found.`}
          </Text>
        )}
        {diff === 0 && <Text tone="muted">That matches. Nothing to change.</Text>}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        <Button title="Update balance" onPress={save} disabled={diff === null || diff === 0} loading={saving} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  footer: { flexDirection: 'row', paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
