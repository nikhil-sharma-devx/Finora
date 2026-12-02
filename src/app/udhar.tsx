import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { AccountSelect } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { addUdhar, addUdharPayment, deleteUdhar, deleteUdharPayment, listUdhar, udharNames, type UdharEntry } from '@/db/udhar-repository';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { paidMinor, remainingMinor, summarizeUdhar, type UdharDirection } from '@/domain/udhar';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { DateField } from '@/ui/date-field';
import { Button, Card, Divider, EmptyState, ListRow, Pill, Screen, SectionHeader, Segmented, Skeleton, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const DIRECTIONS = [
  { value: 'lent', label: 'I gave' },
  { value: 'borrowed', label: 'I took' },
] as const;

/**
 * Udhar khata: money you gave to or took from someone, with no bill, EMI or due date. Every step names the account it
 * moved through, and a repayment can use a different account from the one the money started in.
 */
export default function UdharScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { currency } = useSettings();
  const money = useFormatMoney();

  const { data, loading } = useLiveQuery(
    async (database) => {
      const [entries, accounts, names] = await Promise.all([listUdhar(database), listAccounts(database, todayIso()), udharNames(database)]);
      return { entries, accounts, names };
    },
    [],
  );

  // New entry sheet.
  const [adding, setAdding] = useState<UdharDirection | null>(null);
  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso);

  // Entry detail / repayment sheet.
  const [openId, setOpenId] = useState<string | null>(null);
  const [repayText, setRepayText] = useState('');
  const [repayAccount, setRepayAccount] = useState<string | null>(null);
  const [repayDate, setRepayDate] = useState(todayIso);

  if (loading || !data) {
    return (
      <Screen edges={[]}>
        <Skeleton height={140} radius={radius.lg} />
      </Screen>
    );
  }
  const { entries, accounts, names } = data;
  const summary = summarizeUdhar(entries);
  const open = entries.filter((e) => remainingMinor(e) > 0);
  const settled = entries.filter((e) => remainingMinor(e) === 0);
  const selected = entries.find((e) => e.id === openId) ?? null;
  const defaultAccount = accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? null;

  const amount = parseAmountToMinor(amountText);
  const repay = parseAmountToMinor(repayText);
  const selectedLeft = selected ? remainingMinor(selected) : 0;

  function startAdd(direction: UdharDirection) {
    setName('');
    setAmountText('');
    setNote('');
    setAccountId(defaultAccount);
    setDate(todayIso());
    setAdding(direction);
  }

  async function saveAdd() {
    if (!adding || !amount || amount <= 0) return;
    try {
      await addUdhar(db, { personName: name, direction: adding, amountMinor: amount, occurredOn: date, accountId, note });
      setAdding(null);
      toast({ message: adding === 'lent' ? 'Udhar given noted' : 'Udhar taken noted' });
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  function openEntry(entry: UdharEntry) {
    const left = remainingMinor(entry);
    setRepayText(left > 0 ? minorToPlain(left) : '');
    // Starts with the account it began in; change it when it is returned another way (taken in UPI, returned in cash).
    setRepayAccount(entry.accountId ?? defaultAccount);
    setRepayDate(todayIso());
    setOpenId(entry.id);
  }

  async function saveRepay() {
    if (!selected || !repay || repay <= 0) return;
    try {
      await addUdharPayment(db, { entryId: selected.id, amountMinor: repay, occurredOn: repayDate, accountId: repayAccount });
      toast({ message: selected.direction === 'lent' ? 'Got it back, noted' : 'Repayment noted' });
      setRepayText('');
      if (repay >= selectedLeft) setOpenId(null);
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete(entry: UdharEntry) {
    Alert.alert('Delete this entry?', 'Its repayments and the balance changes they made are removed too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteUdhar(db, entry.id);
          setOpenId(null);
        },
      },
    ]);
  }

  const accountName = (id: string | null) => (id ? (accounts.find((a) => a.id === id)?.name ?? 'Account') : 'Cash / not tracked');

  const renderEntry = (entry: UdharEntry, index: number) => {
    const left = remainingMinor(entry);
    const lent = entry.direction === 'lent';
    return (
      <View key={entry.id}>
        {index > 0 && <Divider />}
        <ListRow
          title={entry.personName}
          subtitle={`${lent ? 'You gave' : 'You took'} ${money(entry.amountMinor, currency)} · ${formatDay(entry.occurredOn)}${entry.note ? ` · ${entry.note}` : ''}`}
          right={
            left > 0 ? (
              <View style={styles.right}>
                <Text variant="bodyStrong" tabular color={lent ? t.income : t.expense}>
                  {money(left, currency)}
                </Text>
                <Text variant="caption" tone="subtle">
                  {lent ? 'to get back' : 'to return'}
                </Text>
              </View>
            ) : (
              <View style={styles.right}>
                <Pill label="Settled" tone="success" />
                <Text variant="caption" tone="subtle">
                  {formatDay(entry.payments.at(-1)?.occurredOn ?? entry.occurredOn)}
                </Text>
              </View>
            )
          }
          chevron
          onPress={() => openEntry(entry)}
        />
      </View>
    );
  };

  return (
    <Screen edges={[]}>
      <View style={styles.totals}>
        <Card style={styles.flex}>
          <Text variant="caption" tone="muted">
            You will get
          </Text>
          <Text variant="title" tone="income" tabular>
            {money(summary.owedToYouMinor, currency)}
          </Text>
        </Card>
        <Card style={styles.flex}>
          <Text variant="caption" tone="muted">
            You will return
          </Text>
          <Text variant="title" tabular color={summary.youOweMinor > 0 ? t.expense : undefined}>
            {money(summary.youOweMinor, currency)}
          </Text>
        </Card>
      </View>

      <View style={styles.actions}>
        <Button title="I gave udhar" icon="arrow-up-right" onPress={() => startAdd('lent')} style={styles.flex} />
        <Button title="I took udhar" icon="arrow-down-left" variant="secondary" onPress={() => startAdd('borrowed')} style={styles.flex} />
      </View>

      {entries.length === 0 ? (
        <Card>
          <EmptyState
            icon="heart-handshake"
            title="Your udhar khata"
            message="Note money you gave to or took from a friend. No EMI, no due date: pay it back in parts, whenever, from any account."
          />
        </Card>
      ) : (
        <>
          {summary.people.length > 0 && (
            <>
              <SectionHeader title="By person" />
              <Card padded={false} style={styles.list}>
                {summary.people.map((p, i) => (
                  <View key={p.key}>
                    {i > 0 && <Divider />}
                    <ListRow
                      title={p.name}
                      subtitle={p.owedToYouMinor > 0 && p.youOweMinor > 0 ? 'Both ways' : p.owedToYouMinor > 0 ? 'Owes you' : 'You owe'}
                      right={
                        <Text variant="bodyStrong" tabular color={p.owedToYouMinor >= p.youOweMinor ? t.income : t.expense}>
                          {money(Math.abs(p.owedToYouMinor - p.youOweMinor), currency)}
                        </Text>
                      }
                    />
                  </View>
                ))}
              </Card>
            </>
          )}
          {open.length > 0 && (
            <>
              <SectionHeader title="Open" />
              <Card padded={false} style={styles.list}>
                {open.map(renderEntry)}
              </Card>
            </>
          )}
          {settled.length > 0 && (
            <>
              <SectionHeader title="Settled" />
              <Card padded={false} style={styles.list}>
                {settled.map(renderEntry)}
              </Card>
            </>
          )}
        </>
      )}

      <Sheet visible={adding !== null} title={adding === 'lent' ? 'You gave udhar' : 'You took udhar'} onClose={() => setAdding(null)}>
        <Segmented options={DIRECTIONS} value={adding ?? 'lent'} onChange={(v) => setAdding(v)} />
        <TextField label={adding === 'lent' ? 'Given to' : 'Taken from'} value={name} onChangeText={setName} placeholder="e.g. Rahul" maxLength={80} autoCapitalize="words" />
        {names.length > 0 && name.trim() === '' && (
          <View style={styles.chips}>
            {names.map((n) => (
              <Pressable key={n} onPress={() => setName(n)} style={[styles.chip, { backgroundColor: t.surfaceAlt }]} accessibilityRole="button" accessibilityLabel={`Use ${n}`}>
                <Text variant="caption">{n}</Text>
              </Pressable>
            ))}
          </View>
        )}
        <TextField label="Amount" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" />
        <AccountSelect
          label={adding === 'lent' ? 'Paid from' : 'Received in'}
          accounts={accounts}
          value={accountId}
          onChange={setAccountId}
          noneLabel="Cash / not tracked"
        />
        <TextField label="What for? (optional)" value={note} onChangeText={setNote} placeholder="e.g. Cash for tickets" maxLength={80} />
        <DateField label="Date" value={date} onChange={setDate} maximumDate={todayIso()} />
        <Button title="Save" onPress={saveAdd} disabled={!amount || amount <= 0 || name.trim() === ''} />
      </Sheet>

      <Sheet visible={selected !== null} title={selected ? selected.personName : ''} onClose={() => setOpenId(null)}>
        {selected && (
          <>
            <Text variant="caption" tone="muted">
              {selectedLeft === 0
                ? `Settled on ${formatDay(selected.payments.at(-1)?.occurredOn ?? selected.occurredOn)}. Every step below is in your accounts.`
                : `${money(paidMinor(selected), currency)} of ${money(selected.amountMinor, currency)} ${selected.direction === 'lent' ? 'received' : 'returned'}.`}
            </Text>
            <Card padded={false} style={styles.list}>
              <ListRow
                title={`${selected.direction === 'lent' ? 'You gave' : 'You took'} ${money(selected.amountMinor, currency)}`}
                subtitle={`${formatDay(selected.occurredOn)} · ${selected.direction === 'lent' ? 'paid from' : 'received in'} ${accountName(selected.accountId)}`}
              />
              {selected.payments.map((p) => (
                <View key={p.id}>
                  <Divider />
                  <ListRow
                    title={`${selected.direction === 'lent' ? 'Got back' : 'Returned'} ${money(p.amountMinor, currency)}`}
                    subtitle={`${formatDay(p.occurredOn)} · ${selected.direction === 'lent' ? 'received in' : 'paid from'} ${accountName(p.accountId)}`}
                    onPress={() =>
                      Alert.alert('Delete this repayment?', 'The balance change it made is removed too.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Delete', style: 'destructive', onPress: () => void deleteUdharPayment(db, p.id) },
                      ])
                    }
                  />
                </View>
              ))}
            </Card>
            {selectedLeft > 0 && (
              <>
                <TextField
                  label={`${selected.direction === 'lent' ? 'They paid back' : 'You returned'} (${money(selectedLeft, currency)} left)`}
                  large
                  prefix={currencySymbol(currency)}
                  value={repayText}
                  onChangeText={setRepayText}
                  keyboardType="decimal-pad"
                  error={repay !== null && repay > selectedLeft ? 'More than what is left.' : null}
                />
                <AccountSelect
                  label={selected.direction === 'lent' ? 'Received in' : 'Paid from'}
                  accounts={accounts}
                  value={repayAccount}
                  onChange={setRepayAccount}
                  noneLabel="Cash / not tracked"
                />
                <DateField label="Date" value={repayDate} onChange={setRepayDate} maximumDate={todayIso()} />
                <Button title={selected.direction === 'lent' ? 'Record money received' : 'Record money returned'} onPress={saveRepay} disabled={!repay || repay <= 0 || repay > selectedLeft} />
              </>
            )}
            <Button title="Delete entry" icon="trash-2" variant="secondary" onPress={() => confirmDelete(selected)} />
          </>
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  totals: { flexDirection: 'row', gap: space.md },
  actions: { flexDirection: 'row', gap: space.md },
  list: { paddingHorizontal: space.lg, gap: 0 },
  right: { alignItems: 'flex-end', gap: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.pill ?? 999 },
});
