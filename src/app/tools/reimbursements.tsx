import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AccountSelect } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { isCreditCard } from '@/domain/accounts';
import { todayIso, type IsoDate } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import {
  createReimbursement,
  deleteReimbursement,
  listReimbursements,
  markReceived,
  reopenClaim,
  restoreReimbursement,
  updateReimbursement,
} from '@/features/reimbursements/reimbursements-repository';
import { ageLabel, isStale, summarise, type Reimbursement } from '@/features/reimbursements/reimbursements';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { DateField } from '@/ui/date-field';
import { Button, Card, Divider, EmptyState, IconBadge, ListRow, Pill, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function ReimbursementsScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const today = todayIso();
  const [editing, setEditing] = useState<Reimbursement | 'new' | null>(null);
  const [receiving, setReceiving] = useState<Reimbursement | null>(null);

  const { data } = useLiveQuery(async (db) => ({ claims: await listReimbursements(db), accounts: await listAccounts(db, todayIso(), { archived: 'exclude' }) }), []);
  const claims = data?.claims ?? [];
  const summary = summarise(claims, today);
  const pending = claims.filter((c) => c.status === 'pending');
  const received = claims.filter((c) => c.status === 'received');

  async function remove(claim: Reimbursement) {
    await deleteReimbursement(db, claim.id);
    toast({ message: `${claim.title} deleted`, action: { label: 'Undo', onPress: () => void restoreReimbursement(db, claim.id) } });
  }

  const row = (claim: Reimbursement, i: number) => (
    <View key={claim.id}>
      {i > 0 && <Divider inset={52} />}
      <ListRow
        left={<IconBadge icon={claim.status === 'received' ? 'circle-check' : 'receipt'} color={claim.status === 'received' ? t.income : isStale(claim, today) ? t.warning : t.primary} />}
        title={claim.title}
        subtitle={`${ageLabel(claim, today)}${claim.note ? ` · ${claim.note}` : ''}`}
        right={
          <View style={styles.right}>
            <Text variant="bodyStrong" tabular>
              {money(claim.amountMinor)}
            </Text>
            {isStale(claim, today) && <Pill label="Follow up" tone="warning" />}
          </View>
        }
        onPress={() => (claim.status === 'pending' ? setReceiving(claim) : setEditing(claim))}
      />
    </View>
  );

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Reimbursements' }} />
      <Text tone="muted">Cab rides, meals and set-up costs your office owes you. Easy to forget, and usually ₹2,000 to ₹10,000 a year.</Text>

      {!data ? (
        <Skeleton height={90} />
      ) : (
        <Card>
          <Text variant="caption" tone="muted">
            Waiting to be paid back
          </Text>
          <Text variant="display" tabular>
            {money(summary.pendingMinor)}
          </Text>
          <Text variant="caption" tone={summary.staleCount > 0 ? 'warning' : 'muted'}>
            {summary.pendingCount === 0
              ? 'Nothing pending'
              : `${summary.pendingCount} claim${summary.pendingCount === 1 ? '' : 's'}${summary.staleCount > 0 ? ` · ${summary.staleCount} waiting over 30 days (${money(summary.staleMinor)})` : ''}`}
          </Text>
        </Card>
      )}

      <Button title="Add a claim" icon="plus" onPress={() => setEditing('new')} />

      {data && claims.length === 0 && (
        <EmptyState icon="receipt" title="No claims yet" message="Add what you have submitted to your office and Finora will remind you how long it has been waiting." />
      )}

      {pending.length > 0 && (
        <View style={styles.group}>
          <SectionHeader title="Pending" />
          <Card padded={false} style={styles.card}>
            {pending.map(row)}
          </Card>
          <Text variant="caption" tone="muted">
            Tap a claim when the money arrives.
          </Text>
        </View>
      )}

      {received.length > 0 && (
        <View style={styles.group}>
          <SectionHeader title="Received" />
          <Card padded={false} style={styles.card}>
            {received.map(row)}
          </Card>
        </View>
      )}

      <ClaimSheet
        claim={editing}
        currency={currency}
        onClose={() => setEditing(null)}
        onDelete={(claim) => {
          setEditing(null);
          void remove(claim);
        }}
        onReopen={async (claim) => {
          await reopenClaim(db, claim.id);
          setEditing(null);
          toast({ message: `${claim.title} is pending again` });
        }}
      />
      <ReceivedSheet
        claim={receiving}
        accounts={(data?.accounts ?? []).filter((a) => !isCreditCard(a))}
        money={money}
        onClose={() => setReceiving(null)}
        onEdit={(claim) => {
          setReceiving(null);
          setEditing(claim);
        }}
      />
    </Screen>
  );
}

function ClaimSheet({
  claim,
  currency,
  onClose,
  onDelete,
  onReopen,
}: {
  claim: Reimbursement | 'new' | null;
  currency: Parameters<typeof currencySymbol>[0];
  onClose: () => void;
  onDelete: (claim: Reimbursement) => void;
  onReopen: (claim: Reimbursement) => Promise<void>;
}) {
  return (
    <Sheet visible={claim !== null} title={claim === 'new' ? 'New claim' : 'Edit claim'} onClose={onClose}>
      {claim !== null && <ClaimForm key={claim === 'new' ? 'new' : claim.id} claim={claim === 'new' ? null : claim} currency={currency} onClose={onClose} onDelete={onDelete} onReopen={onReopen} />}
    </Sheet>
  );
}

function ClaimForm({
  claim,
  currency,
  onClose,
  onDelete,
  onReopen,
}: {
  claim: Reimbursement | null;
  currency: Parameters<typeof currencySymbol>[0];
  onClose: () => void;
  onDelete: (claim: Reimbursement) => void;
  onReopen: (claim: Reimbursement) => Promise<void>;
}) {
  const db = useSQLiteContext();
  const toast = useToast();
  const [title, setTitle] = useState(claim?.title ?? '');
  const [amount, setAmount] = useState(claim ? minorToPlain(claim.amountMinor) : '');
  const [claimedOn, setClaimedOn] = useState<IsoDate>(claim?.claimedOn ?? todayIso());
  const [note, setNote] = useState(claim?.note ?? '');
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmountToMinor(amount);

  async function save() {
    if (amountMinor === null) return;
    setSaving(true);
    try {
      const input = { title, amountMinor, claimedOn, note };
      if (claim) await updateReimbursement(db, claim.id, input);
      else await createReimbursement(db, input);
      toast({ message: claim ? 'Claim updated' : 'Claim added' });
      onClose();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <TextField label="What for" value={title} onChangeText={setTitle} placeholder="e.g. Cab to client office" maxLength={80} autoFocus={!claim} />
      <TextField label="Amount" large prefix={currencySymbol(currency)} value={amount} onChangeText={setAmount} placeholder="0" keyboardType="decimal-pad" />
      <DateField label="Claimed on" value={claimedOn} onChange={setClaimedOn} maximumDate={todayIso()} />
      <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Claim ID, who approves" maxLength={120} />
      <Button title={claim ? 'Save changes' : 'Add claim'} onPress={save} disabled={!title.trim() || amountMinor === null || amountMinor <= 0} loading={saving} />
      {claim?.status === 'received' && <Button title="Move back to pending" variant="secondary" onPress={() => void onReopen(claim)} />}
      {claim && <Button title="Delete" icon="trash-2" variant="danger" onPress={() => onDelete(claim)} />}
    </>
  );
}

function ReceivedSheet({
  claim,
  accounts,
  money,
  onClose,
  onEdit,
}: {
  claim: Reimbursement | null;
  accounts: Parameters<typeof AccountSelect>[0]['accounts'];
  money: (minor: number) => string;
  onClose: () => void;
  onEdit: (claim: Reimbursement) => void;
}) {
  return (
    <Sheet visible={claim !== null} title="Money received?" onClose={onClose}>
      {claim !== null && <ReceivedForm key={claim.id} claim={claim} accounts={accounts} money={money} onClose={onClose} onEdit={onEdit} />}
    </Sheet>
  );
}

function ReceivedForm({
  claim,
  accounts,
  money,
  onClose,
  onEdit,
}: {
  claim: Reimbursement;
  accounts: Parameters<typeof AccountSelect>[0]['accounts'];
  money: (minor: number) => string;
  onClose: () => void;
  onEdit: (claim: Reimbursement) => void;
}) {
  const db = useSQLiteContext();
  const toast = useToast();
  const [receivedOn, setReceivedOn] = useState<IsoDate>(todayIso());
  const [accountId, setAccountId] = useState<string | null>(accounts[0]?.id ?? null);
  const [saving, setSaving] = useState(false);

  async function confirm() {
    setSaving(true);
    try {
      await markReceived(db, claim.id, { receivedOn, accountId });
      toast({ message: accountId ? `${money(claim.amountMinor)} added to your account` : `${claim.title} marked as received` });
      onClose();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <Text>
        {claim.title} · {money(claim.amountMinor)}
      </Text>
      <DateField label="Received on" value={receivedOn} onChange={setReceivedOn} maximumDate={todayIso()} />
      {accounts.length > 0 && <AccountSelect label="Received in" accounts={accounts} value={accountId} onChange={setAccountId} noneLabel="Don't record in an account" />}
      <Text variant="caption" tone="muted">
        {accountId ? 'The money is also added as income, so the account balance stays right.' : 'Only the claim is marked as received. No income entry is made.'}
      </Text>
      <Button title="Mark as received" onPress={confirm} loading={saving} />
      <Button title="Edit or delete this claim" variant="ghost" onPress={() => onEdit(claim)} />
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  card: { paddingHorizontal: space.lg, gap: 0 },
  right: { alignItems: 'flex-end', gap: 4 },
});
