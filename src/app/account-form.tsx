import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, type AlertButton, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { archiveAccount, deleteAccount, getAccount, isArchived, saveAccount, unarchiveAccount } from '@/db/accounts-repository';
import { ACCOUNT_TYPES } from '@/domain/accounts';
import { dueDateFor, lastStatementDate } from '@/domain/credit-card';
import { formatDay, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import type { AccountType } from '@/domain/types';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { FORM_MAX_WIDTH } from '@/ui/layout';
import { Icon } from '@/ui/icon';
import { Button, Card, IconBadge, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const NAME_PLACEHOLDER: Record<AccountType, string> = {
  bank: 'e.g. HDFC Savings',
  credit_card: 'e.g. Amazon Pay ICICI',
  cash: 'e.g. Cash in wallet',
  wallet: 'e.g. Paytm Wallet',
};

function DayGrid({ label, hint, value, onChange }: { label: string; hint: string; value: number | null; onChange: (d: number) => void }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <View style={styles.days}>
        {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
          const selected = value === day;
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${label}: day ${day}`}
              onPress={() => onChange(day)}
              style={[styles.day, { backgroundColor: selected ? t.primary : t.surface, borderColor: selected ? t.primary : t.border }]}>
              <Text variant="label" color={selected ? t.onPrimary : t.text} tabular>
                {day}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text variant="caption" tone="subtle">
        {hint}
      </Text>
    </View>
  );
}

export default function AccountFormScreen() {
  const params = useLocalSearchParams<{ id?: string; type?: AccountType }>();
  const id = params.id;
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();

  const [loading, setLoading] = useState(Boolean(id));
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const [type, setType] = useState<AccountType>(params.type ?? 'bank');
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [last4, setLast4] = useState('');
  const [balanceText, setBalanceText] = useState('');
  const [balanceAsOf, setBalanceAsOf] = useState(todayIso);
  const [limitText, setLimitText] = useState('');
  const [statementDay, setStatementDay] = useState<number | null>(null);
  const [dueDay, setDueDay] = useState<number | null>(null);
  const [archived, setArchived] = useState(false);

  const isCard = type === 'credit_card';

  useEffect(() => {
    if (!id) return;
    getAccount(db, id, todayIso()).then((account) => {
      if (!account) return;
      setType(account.type);
      setName(account.name);
      setInstitution(account.institution);
      setLast4(account.last4 ?? '');
      const opening = account.type === 'credit_card' ? -account.openingBalanceMinor : account.openingBalanceMinor;
      setBalanceText(opening === 0 ? '' : minorToPlain(opening));
      setBalanceAsOf(account.balanceAsOf ?? todayIso());
      setLimitText(account.creditLimitMinor ? minorToPlain(account.creditLimitMinor) : '');
      setStatementDay(account.statementDay);
      setDueDay(account.dueDay);
      setArchived(isArchived(account));
      setLoading(false);
    });
  }, [db, id]);

  const balanceMinor = balanceText.trim() === '' ? 0 : parseAmountToMinor(balanceText);
  const limitMinor = limitText.trim() === '' ? null : parseAmountToMinor(limitText);
  const errors = {
    name: name.trim() === '' ? 'Give the account a name.' : null,
    balance: balanceMinor === null ? 'Enter a valid amount.' : null,
    limit: limitText.trim() !== '' && (limitMinor === null || limitMinor <= 0) ? 'Enter a valid credit limit.' : null,
    last4: last4 !== '' && !/^\d{4}$/.test(last4) ? 'Enter exactly 4 digits.' : null,
    days: isCard && (statementDay === null || dueDay === null) ? 'Choose both the bill date and the due date.' : null,
  };
  const valid = Object.values(errors).every((e) => e === null);
  const show = (e: string | null) => (touched ? e : null);

  const exampleStatement = statementDay ? lastStatementDate(todayIso(), statementDay) : null;
  const exampleDue = exampleStatement && statementDay && dueDay ? dueDateFor(exampleStatement, statementDay, dueDay) : null;

  async function save() {
    setTouched(true);
    if (!valid) return;
    setSaving(true);
    try {
      const savedId = await saveAccount(
        db,
        {
          name,
          type,
          institution,
          last4: last4 === '' ? null : last4,
          // Card balances are stored as negative amounts owed.
          openingBalanceMinor: isCard ? -(balanceMinor ?? 0) : (balanceMinor ?? 0),
          balanceAsOf,
          creditLimitMinor: isCard ? limitMinor : null,
          statementDay: isCard ? statementDay : null,
          dueDay: isCard ? dueDay : null,
        },
        id,
      );
      // Card reminders need notification permission; ask when the user adds a card.
      if (isCard) await ensureNotificationPermission();
      toast({ message: id ? 'Account updated' : 'Account added' });
      if (id) router.back();
      else router.replace({ pathname: '/accounts/[id]', params: { id: savedId } });
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save account', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!id) return;
    const accountId = id;
    const cancel: AlertButton = { text: 'Cancel', style: 'cancel' };
    const remove: AlertButton = {
      text: 'Delete',
      style: 'destructive',
      onPress: async () => {
        await deleteAccount(db, accountId);
        toast({ message: 'Account deleted' });
        router.dismissTo('/accounts');
      },
    };
    // Closed accounts are better archived: their transactions keep their account.
    const archiveInstead: AlertButton = {
      text: 'Archive instead',
      onPress: async () => {
        await archiveAccount(db, accountId);
        toast({ message: 'Account archived', action: { label: 'Undo', onPress: () => void unarchiveAccount(db, accountId) } });
        router.back();
      },
    };
    Alert.alert(
      'Delete this account?',
      archived
        ? 'Its transactions are kept, but will no longer belong to an account.'
        : 'Its transactions are kept, but will no longer belong to an account. If you closed it, archive it instead to keep its history.',
      archived ? [cancel, remove] : [cancel, archiveInstead, remove],
    );
  }

  if (loading) {
    return (
      <View style={[styles.content, { flex: 1, backgroundColor: t.background }]}>
        <Skeleton height={50} />
        <Skeleton height={50} />
        <Skeleton height={50} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={[styles.flex, { backgroundColor: t.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: id ? 'Edit account' : 'Add account' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!id && (
          <View style={styles.types}>
            {ACCOUNT_TYPES.map((option) => {
              const selected = type === option.type;
              return (
                <Pressable
                  key={option.type}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setType(option.type)}
                  style={[styles.typeCard, { backgroundColor: selected ? t.primarySoft : t.surface, borderColor: selected ? t.primary : t.border }]}>
                  <IconBadge icon={option.icon} color={option.color} size={36} />
                  <Text variant="label" color={selected ? t.primary : t.text}>
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <TextField label="Name" value={name} onChangeText={setName} placeholder={NAME_PLACEHOLDER[type]} maxLength={60} error={show(errors.name)} />

        {(type === 'bank' || isCard || type === 'wallet') && (
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextField
                label={`${isCard ? 'Issuer' : type === 'wallet' ? 'Provider' : 'Bank'} (optional)`}
                value={institution}
                onChangeText={setInstitution}
                placeholder={isCard ? 'ICICI Bank' : type === 'wallet' ? 'Paytm' : 'HDFC Bank'}
                maxLength={60}
              />
            </View>
            {type !== 'wallet' && (
              <View style={styles.last4}>
                <TextField
                  label="Last 4 digits"
                  value={last4}
                  onChangeText={(v) => setLast4(v.replace(/\D/g, '').slice(0, 4))}
                  placeholder="1234"
                  keyboardType="number-pad"
                  maxLength={4}
                  error={show(errors.last4)}
                />
              </View>
            )}
          </View>
        )}
        {(type === 'bank' || isCard) && (
          <View style={[styles.notice, { backgroundColor: t.surfaceAlt }]}>
            <Icon name="shield-check" size={16} color={t.primary} />
            <Text variant="caption" tone="muted" style={styles.flex}>
              Only the last 4 digits are stored, to help you tell accounts apart. Never enter your full number, CVV or PIN.
            </Text>
          </View>
        )}

        <Card style={styles.balanceCard}>
          <TextField
            label={isCard ? 'Amount you owe on this card' : 'Balance'}
            prefix={currencySymbol(currency)}
            value={balanceText}
            onChangeText={setBalanceText}
            placeholder="0"
            keyboardType="numbers-and-punctuation"
            error={show(errors.balance)}
          />
          <DateField label="As of" value={balanceAsOf} onChange={setBalanceAsOf} maximumDate={todayIso()} quickPicks={false} />
          <Text variant="caption" tone="subtle">
            Transactions dated on or before this day are treated as already included, so importing older statements won’t
            count them twice.
          </Text>
        </Card>

        {isCard && (
          <>
            <TextField
              label="Credit limit (optional)"
              prefix={currencySymbol(currency)}
              value={limitText}
              onChangeText={setLimitText}
              placeholder="200000"
              keyboardType="decimal-pad"
              error={show(errors.limit)}
            />
            <DayGrid label="Bill generation date" hint="The day of the month your statement is generated." value={statementDay} onChange={setStatementDay} />
            <DayGrid label="Payment due date" hint="The day of the month payment is due." value={dueDay} onChange={setDueDay} />
            {show(errors.days) && (
              <Text variant="caption" tone="expense">
                {errors.days}
              </Text>
            )}
            {exampleStatement && exampleDue && (
              <View style={[styles.notice, { backgroundColor: t.primarySoft }]}>
                <Icon name="calendar-clock" size={16} color={t.primary} />
                <Text variant="caption" tone="primary" style={styles.flex}>
                  The bill generated on {formatDay(exampleStatement)} is due on {formatDay(exampleDue)}. Finora reminds you 3 days
                  before.
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {id && <Button title="Delete" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.deleteButton} />}
        <Button title={id ? 'Save' : 'Add account'} onPress={save} loading={saving} style={styles.flex} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Centred, readable column on tablets.
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge, width: '100%', maxWidth: FORM_MAX_WIDTH, alignSelf: 'center' },
  field: { gap: space.sm },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  typeCard: { width: '48.5%', flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1.5 },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  last4: { width: 120 },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, alignItems: 'flex-start' },
  balanceCard: { gap: space.md },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  day: { width: 42, height: 38, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  footer: {
    flexDirection: 'row',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    width: '100%',
    maxWidth: FORM_MAX_WIDTH,
    alignSelf: 'center',
  },
  deleteButton: { paddingHorizontal: space.lg },
});
