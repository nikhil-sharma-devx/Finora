import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { AccountSelect } from '@/components/finance';
import { recordSettlement } from '@/db/splits-repository';
import { todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Account } from '@/domain/types';
import { withAppLockPaused } from '@/features/lock/lock-pause';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { isUpiId } from '@/features/splits/udhaar-message';
import { Button, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space } from '@/ui/theme';
import { useToast } from '@/ui/toast';

import { saveFlatmateUpi } from './flatmates-store';
import { settleLink, type FlatmateBalance } from './rent-split';

/**
 * Settle up with one flatmate. If you owe them, open your UPI app with their id and the amount filled in, then
 * record it; if they owe you, just record that they paid. Recording uses the existing settlement code, so the
 * balance and the money movement update the same way as on the person's own screen.
 */
export function SettleSheet({
  visible,
  onClose,
  flatmate,
  upiId,
  accounts,
}: {
  visible: boolean;
  onClose: () => void;
  flatmate: FlatmateBalance | null;
  upiId: string | null;
  accounts: readonly Account[];
}) {
  return (
    <Sheet visible={visible} title={flatmate ? `Settle with ${flatmate.name}` : 'Settle up'} onClose={onClose}>
      {visible && flatmate && <SettleForm onClose={onClose} flatmate={flatmate} upiId={upiId} accounts={accounts} />}
    </Sheet>
  );
}

function SettleForm({ onClose, flatmate, upiId, accounts }: { onClose: () => void; flatmate: FlatmateBalance; upiId: string | null; accounts: readonly Account[] }) {
  const db = useSQLiteContext();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const theyOweMe = flatmate.balanceMinor > 0;
  const [amountText, setAmountText] = useState(minorToPlain(Math.abs(flatmate.balanceMinor)));
  const [vpa, setVpa] = useState(upiId ?? '');
  const [accountId, setAccountId] = useState<string | null>(() => accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? null);
  const [saving, setSaving] = useState(false);

  const amount = parseAmountToMinor(amountText);
  const validAmount = amount !== null && amount > 0;
  const vpaOk = isUpiId(vpa);

  async function openUpi() {
    if (!validAmount || !vpaOk) return;
    try {
      await saveFlatmateUpi(db, flatmate.personId, vpa);
      await withAppLockPaused(() => Linking.openURL(settleLink(vpa, flatmate.name, amount!, 'Rent share')));
    } catch {
      Alert.alert('No UPI app found', 'Install or open a UPI app (GPay, PhonePe, Paytm) to pay. You can still record the payment below once it is done.');
    }
  }

  async function record() {
    if (!validAmount || flatmate.balanceMinor === 0) return;
    setSaving(true);
    try {
      await recordSettlement(db, { personId: flatmate.personId, amountMinor: theyOweMe ? amount! : -amount!, occurredOn: todayIso(), accountId });
      toast({ message: 'Settlement recorded' });
      onClose();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not record', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <Text tone="muted">
        {theyOweMe ? `${flatmate.name} owes you ${money(flatmate.balanceMinor, currency)}.` : `You owe ${flatmate.name} ${money(-flatmate.balanceMinor, currency)}.`}
      </Text>
      <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" />
      {!theyOweMe && (
        <View style={styles.gap}>
          <TextField
            label={`${flatmate.name}'s UPI id`}
            value={vpa}
            onChangeText={setVpa}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="name@bank"
            error={vpa !== '' && !vpaOk ? 'That does not look like a UPI id.' : null}
          />
          <Button title="Open UPI app" icon="send" variant="secondary" onPress={() => void openUpi()} disabled={!validAmount || !vpaOk} />
        </View>
      )}
      {accounts.length > 0 && (
        <AccountSelect label={theyOweMe ? 'Received in' : 'Paid from'} accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="No account" />
      )}
      <Button title={theyOweMe ? 'They paid me' : 'I have paid'} onPress={() => void record()} disabled={!validAmount || flatmate.balanceMinor === 0} loading={saving} />
    </>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space.md },
});
