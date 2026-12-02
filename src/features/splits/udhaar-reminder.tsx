import type { SQLiteDatabase } from 'expo-sqlite';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Share } from 'react-native';

import { getSetting, setSetting } from '@/db/repository';
import type { CurrencyCode } from '@/domain/money';
import { withAppLockPaused } from '@/features/lock/lock-pause';
import { Button, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';

import { isUpiId, MY_UPI_ID_KEY, reminderMessage } from './udhaar-message';

export async function loadMyUpiId(db: SQLiteDatabase): Promise<string | null> {
  return (await getSetting(db, MY_UPI_ID_KEY)) || null;
}

/** "Send a reminder" on a person who owes you: asks for your UPI ID once, then opens the share sheet (WhatsApp etc.). */
export function UdhaarReminderButton({ personName, amountMinor, currency }: { personName: string; amountMinor: number; currency: CurrencyCode }) {
  const db = useSQLiteContext();
  const [upiId, setUpiId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    loadMyUpiId(db).then(setUpiId);
  }, [db]);

  async function send(id: string | null) {
    const message = reminderMessage({ personName, amountMinor, currency, upiId: id });
    try {
      await withAppLockPaused(() => Share.share({ message }));
    } catch (e) {
      Alert.alert('Could not share', e instanceof Error ? e.message : String(e));
    }
  }

  async function saveAndSend() {
    const id = draft.trim();
    if (id && !isUpiId(id)) return;
    if (id) {
      await setSetting(db, MY_UPI_ID_KEY, id);
      setUpiId(id);
    }
    setAsking(false);
    await send(id || null);
  }

  return (
    <>
      <Button title="Send a reminder" icon="message-circle" variant="secondary" onPress={() => (upiId ? void send(upiId) : setAsking(true))} />
      <Sheet visible={asking} title="Your UPI ID" onClose={() => setAsking(false)}>
        <Text variant="caption" tone="muted">
          Add your UPI ID and the reminder includes a pay link: {personName} taps it and GPay, PhonePe or Paytm opens with the amount filled in. It
          stays on your phone.
        </Text>
        <TextField
          label="UPI ID"
          value={draft}
          onChangeText={setDraft}
          placeholder="yourname@okaxis"
          autoCapitalize="none"
          autoCorrect={false}
          error={draft.trim() && !isUpiId(draft) ? 'That doesn’t look like a UPI ID (name@bank).' : null}
        />
        <Button title={draft.trim() ? 'Save and send' : 'Send without a pay link'} onPress={() => void saveAndSend()} />
      </Sheet>
    </>
  );
}
