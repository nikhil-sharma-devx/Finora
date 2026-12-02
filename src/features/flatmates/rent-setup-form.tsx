import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AccountSelect } from '@/components/finance';
import { savePerson, type Person } from '@/db/splits-repository';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { Account } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { Button, Card, Chip, Text, TextField } from '@/ui/primitives';
import { space } from '@/ui/theme';

import { setupArrangement } from './flatmates-store';
import { shareBreakdown, validateArrangement, type RentArrangement } from './rent-split';

/** Sets up (or edits) the shared rent: who is in it, who pays the landlord, and each person's share. */
export function RentSetupForm({
  initial,
  people,
  accounts,
  onDone,
}: {
  initial: RentArrangement | null;
  people: readonly Person[];
  accounts: readonly Account[];
  onDone: () => void;
}) {
  const db = useSQLiteContext();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const [title, setTitle] = useState(initial?.title ?? 'Rent');
  const [totalText, setTotalText] = useState(initial ? minorToPlain(initial.totalMinor) : '');
  const [myShareText, setMyShareText] = useState(initial ? minorToPlain(initial.myShareMinor) : '');
  const [dueDayText, setDueDayText] = useState(String(initial?.dueDay ?? 1));
  const [selected, setSelected] = useState<string[]>(initial?.flatmates.map((f) => f.personId) ?? []);
  const [paidBy, setPaidBy] = useState(initial?.paidBy ?? 'me');
  const [accountId, setAccountId] = useState<string | null>(initial?.accountId ?? accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? null);
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const total = parseAmountToMinor(totalText);
  const override = myShareText.trim() === '' ? null : parseAmountToMinor(myShareText);

  const draft = useMemo<RentArrangement | null>(() => {
    if (total === null || total <= 0 || selected.length === 0 || (myShareText.trim() !== '' && override === null)) return null;
    const { myShareMinor, flatmateShares } = shareBreakdown(total, selected.length, override);
    return {
      title,
      totalMinor: total,
      myShareMinor,
      dueDay: Number(dueDayText),
      flatmates: selected.map((personId, i) => ({ personId, shareMinor: flatmateShares[i] })),
      paidBy: paidBy === 'me' || selected.includes(paidBy) ? paidBy : 'me',
      accountId,
      ruleId: initial?.ruleId ?? null,
      logged: initial?.logged ?? {},
    };
  }, [total, selected, override, myShareText, title, dueDayText, paidBy, accountId, initial]);

  const problem = draft ? validateArrangement(draft) : 'Enter the total and choose your flatmates.';

  function toggle(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  async function addPerson() {
    try {
      const id = await savePerson(db, newName);
      setNewName('');
      setSelected((s) => [...s, id]);
    } catch (e) {
      Alert.alert('Could not add', e instanceof Error ? e.message : String(e));
    }
  }

  async function save() {
    if (!draft || problem) return;
    setSaving(true);
    try {
      await setupArrangement(db, draft);
      onDone();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  const payers = [{ id: 'me', name: 'I pay' }, ...selected.map((id) => ({ id, name: `${people.find((p) => p.id === id)?.name ?? 'Flatmate'} pays` }))];

  return (
    <View style={styles.form}>
      <TextField label="What is it?" value={title} onChangeText={setTitle} placeholder="Rent, Electricity, Wi-Fi" maxLength={40} />
      <TextField label="Total per month" large prefix={currencySymbol(currency)} value={totalText} onChangeText={setTotalText} placeholder="0" keyboardType="decimal-pad" />
      <TextField label="Due on day (1-28)" value={dueDayText} onChangeText={setDueDayText} keyboardType="number-pad" maxLength={2} />

      <View style={styles.block}>
        <Text variant="caption" tone="muted">
          Flatmates sharing it
        </Text>
        <View style={styles.wrap}>
          {people.map((p) => (
            <Chip key={p.id} label={p.name} selected={selected.includes(p.id)} onPress={() => toggle(p.id)} />
          ))}
        </View>
        <View style={styles.addRow}>
          <View style={styles.flex}>
            <TextField value={newName} onChangeText={setNewName} placeholder="Add a new person" maxLength={40} />
          </View>
          <Button title="Add" size="md" variant="secondary" onPress={() => void addPerson()} disabled={newName.trim() === ''} />
        </View>
      </View>

      <TextField
        label="Your share (optional)"
        prefix={currencySymbol(currency)}
        value={myShareText}
        onChangeText={setMyShareText}
        placeholder="Leave empty to split equally"
        keyboardType="decimal-pad"
      />
      {draft && (
        <Card>
          <Text variant="caption" tone="muted">
            Split
          </Text>
          <Text>
            You {money(draft.myShareMinor, currency)}
            {draft.flatmates.map((f) => ` · ${people.find((p) => p.id === f.personId)?.name ?? 'Flatmate'} ${money(f.shareMinor, currency)}`).join('')}
          </Text>
        </Card>
      )}

      {selected.length > 0 && (
        <View style={styles.block}>
          <Text variant="caption" tone="muted">
            Who pays the landlord?
          </Text>
          <View style={styles.wrap}>
            {payers.map((p) => (
              <Chip key={p.id} label={p.name} selected={paidBy === p.id} onPress={() => setPaidBy(p.id)} />
            ))}
          </View>
        </View>
      )}
      {paidBy === 'me' && accounts.length > 0 && <AccountSelect label="Paid from" accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="No account" />}

      <Text variant="caption" tone="muted">
        {paidBy === 'me'
          ? 'You get a monthly reminder for your own share. Each month you log what you paid for the others, and Finora tracks who owes you.'
          : 'Each month you log the bill; your share is recorded as money you owe whoever paid.'}
      </Text>
      {problem && selected.length > 0 && total !== null && (
        <Text variant="caption" tone="expense">
          {problem}
        </Text>
      )}
      <Button title={initial ? 'Save changes' : 'Set up shared rent'} onPress={() => void save()} disabled={!draft || problem !== null} loading={saving} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  form: { gap: space.lg },
  block: { gap: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  addRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
