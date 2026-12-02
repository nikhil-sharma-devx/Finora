import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AccountBadge, BillStatusPill, TransactionRow } from '@/components/finance';
import {
  getAccount,
  getCardBillHistory,
  getCurrentCycle,
  isArchived,
  listAccounts,
  listAccountTransactions,
} from '@/db/accounts-repository';
import { listEmis } from '@/db/emi-repository';
import { listCategories } from '@/db/repository';
import { accountTypeInfo, outstandingMinor } from '@/domain/accounts';
import { daysBetween } from '@/domain/credit-card';
import { formatDay, todayIso } from '@/domain/dates';
import { runningEmiBalanceMinor } from '@/domain/emi';
import { useArchiveAccount } from '@/features/accounts/archive-account';
import { CardEmiSection, emiOutstandingMinor } from '@/features/accounts/card-emis';
import { CardRewardsSection } from '@/features/accounts/card-rewards-section';
import { useFormatMoney, usePrivacy } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Icon, type IconName } from '@/ui/icon';
import { Button, Card, Divider, EmptyState, IconButton, ListRow, Money, ProgressBar, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const BILL_HISTORY = 7;

function Fact({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: 'expense' | 'income' }) {
  return (
    <View style={styles.fact}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="bodyStrong" tone={tone} tabular>
        {value}
      </Text>
      {detail && (
        <Text variant="caption" tone="subtle">
          {detail}
        </Text>
      )}
    </View>
  );
}

export default function AccountDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const { currency } = useSettings();
  const formatMoney = useFormatMoney();
  const { hidden } = usePrivacy();
  const { archive, unarchive } = useArchiveAccount(currency);

  const { data, loading } = useLiveQuery(
    async (db) => {
      const today = todayIso();
      const account = await getAccount(db, id, today);
      if (!account) return null;
      const isCard = account.type === 'credit_card';
      const [accounts, categories, transactions, bills, cycle, emis] = await Promise.all([
        listAccounts(db, today),
        listCategories(db, { includeArchived: true }),
        listAccountTransactions(db, id),
        isCard ? getCardBillHistory(db, account, today, BILL_HISTORY) : [],
        isCard ? getCurrentCycle(db, account, today) : null,
        isCard ? listEmis(db, account.id) : [],
      ]);
      return {
        account,
        accounts: new Map(accounts.map((a) => [a.id, a])),
        categories: new Map(categories.map((c) => [c.id, c])),
        transactions,
        bills,
        cycle,
        emis,
        today,
      };
    },
    [id],
  );

  if (loading) {
    return (
      <Screen edges={[]}>
        <Skeleton height={120} radius={radius.xl} />
        <Skeleton height={180} radius={radius.lg} />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Account' }} />
        <EmptyState icon="circle-alert" title="Account not found" message="It may have been deleted on another device." />
      </Screen>
    );
  }

  const { account, bills, cycle, emis, today } = data;
  const isCard = account.type === 'credit_card';
  const latest = bills[0];
  const remaining = latest ? Math.max(latest.totalDueMinor - latest.paidMinor, 0) : 0;
  const daysToDue = latest ? daysBetween(todayIso(), latest.dueDate) : 0;
  // Running EMIs (added after they started) still owe their unbilled principal on top of the card balance.
  const owed = outstandingMinor(account) + (isCard && account.statementDay ? runningEmiBalanceMinor(emis, account.statementDay, today) : 0);
  // The part of what the card owes that is future EMI instalments, not due yet.
  const inEmis = isCard && account.statementDay ? Math.min(emiOutstandingMinor(emis, account.statementDay, today), owed) : 0;
  const archived = isArchived(account);
  const subtitle = [account.institution, account.last4 ? `•• ${account.last4}` : null].filter(Boolean).join('  ') || accountTypeInfo(account.type).label;

  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'plus', label: isCard ? 'Purchase' : 'Transaction', onPress: () => router.push({ pathname: '/transaction', params: { accountId: account.id } }) },
    {
      icon: 'arrow-left-right',
      label: isCard ? 'Pay card' : 'Transfer',
      onPress: () =>
        router.push({
          pathname: '/transaction',
          params: isCard ? { kind: 'transfer', toAccountId: account.id } : { kind: 'transfer', accountId: account.id },
        }),
    },
    { icon: 'file-up', label: 'Import', onPress: () => router.push({ pathname: '/import', params: { accountId: account.id } }) },
    { icon: 'pencil', label: 'Edit', onPress: () => router.push({ pathname: '/account-form', params: { id: account.id } }) },
  ];
  // Cash and wallets drift from reality; counting puts them right.
  if (account.type === 'cash' || account.type === 'wallet') {
    actions.splice(2, 0, { icon: 'coins', label: 'Count cash', onPress: () => router.push({ pathname: '/cash-count', params: { accountId: account.id } }) });
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen
        options={{
          title: account.name,
          headerRight: () => (
            <IconButton icon="pencil" label="Edit account" variant="plain" onPress={() => router.push({ pathname: '/account-form', params: { id: account.id } })} />
          ),
        }}
      />

      <View style={[styles.hero, { backgroundColor: t.hero }]}>
        <View style={styles.heroTop}>
          <AccountBadge account={account} size={36} />
          <Text variant="label" color={t.heroMuted} style={styles.flex} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <Text variant="caption" color={t.heroMuted}>
          {isCard ? 'Outstanding' : 'Balance'}
        </Text>
        <Text variant="display" color={t.heroText} tabular numberOfLines={1} adjustsFontSizeToFit>
          {formatMoney(isCard ? owed : Math.abs(account.balanceMinor), currency)}
          {!isCard && account.balanceMinor < 0 && !hidden ? ' overdrawn' : ''}
        </Text>
        {inEmis > 0 && (
          <Text variant="caption" color={t.heroMuted} tabular>
            {formatMoney(inEmis, currency)} of this is in EMIs, billed monthly
          </Text>
        )}
        {isCard && account.creditLimitMinor && (
          <View style={styles.heroLimit}>
            <ProgressBar value={owed / account.creditLimitMinor} color={t.heroText} />
            <Text variant="caption" color={t.heroMuted} tabular>
              {formatMoney(Math.max(account.creditLimitMinor - owed, 0), currency)} available · limit {formatMoney(account.creditLimitMinor, currency)}
            </Text>
          </View>
        )}
      </View>

      {archived && (
        <View style={[styles.notice, { backgroundColor: t.surfaceAlt }]}>
          <Icon name="archive" size={16} color={t.textMuted} />
          <Text variant="caption" tone="muted" style={styles.flex}>
            Archived. This account is hidden from lists and pickers but still counts in your totals.
          </Text>
          <Button title="Unarchive" size="md" variant="ghost" onPress={() => unarchive(account)} style={styles.noticeAction} />
        </View>
      )}

      <View style={styles.actions}>
        {actions.map((a) => (
          <View key={a.label} style={styles.action}>
            <IconButton icon={a.icon} label={a.label} onPress={a.onPress} size={48} />
            <Text variant="caption">{a.label}</Text>
          </View>
        ))}
      </View>

      {isCard && latest && (
        <>
          <SectionHeader title="Latest bill" />
          <Card>
            <View style={styles.row}>
              <View style={styles.flex}>
                <Text variant="caption" tone="muted">
                  {latest.status === 'paid' ? 'Paid in full' : latest.status === 'no_due' ? 'Nothing to pay' : 'Left to pay'}
                </Text>
                <Text variant="title" tabular tone={latest.status === 'overdue' ? 'expense' : undefined}>
                  {formatMoney(latest.status === 'paid' || latest.status === 'no_due' ? latest.totalDueMinor : remaining, currency)}
                </Text>
              </View>
              <BillStatusPill status={latest.status} />
            </View>
            {latest.totalDueMinor > 0 && (
              <View style={styles.paidProgress}>
                <ProgressBar
                  value={Math.min(1, latest.paidMinor / latest.totalDueMinor)}
                  color={latest.paidMinor >= latest.totalDueMinor ? t.income : t.primary}
                />
                <Text variant="caption" tone="muted" tabular>
                  {Math.round(Math.min(1, latest.paidMinor / latest.totalDueMinor) * 100)}% paid
                  {latest.paidMinor >= latest.totalDueMinor
                    ? ' — nice! This bill is cleared. 🎉'
                    : latest.paidMinor >= Math.round(latest.totalDueMinor / 2)
                      ? ' — more than half done, keep going.'
                      : ''}
                </Text>
              </View>
            )}
            <View style={styles.facts}>
              <Fact label="Generated" value={formatDay(latest.statementDate)} />
              <Fact
                label="Due"
                value={formatDay(latest.dueDate)}
                detail={
                  latest.status === 'unpaid' || latest.status === 'partially_paid'
                    ? daysToDue === 0
                      ? 'Today'
                      : daysToDue < 0
                        ? `${-daysToDue} day${daysToDue === -1 ? '' : 's'} late`
                        : `In ${daysToDue} day${daysToDue === 1 ? '' : 's'}`
                    : latest.status === 'overdue'
                      ? `${-daysToDue} day${daysToDue === -1 ? '' : 's'} late`
                      : undefined
                }
              />
              <Fact label="Total due" value={formatMoney(latest.totalDueMinor, currency)} />
              <Fact label="Paid" value={formatMoney(latest.paidMinor, currency)} tone={latest.paidMinor > 0 ? 'income' : undefined} />
              {latest.minDueMinor !== null && <Fact label="Minimum due" value={formatMoney(latest.minDueMinor, currency)} />}
              <Fact label="New spends" value={formatMoney(latest.newChargesMinor, currency)} />
            </View>
            <View style={[styles.notice, { backgroundColor: t.surfaceAlt }]}>
              <Icon name="info" size={15} color={t.textMuted} />
              <Text variant="caption" tone="muted" style={styles.flex}>
                {latest.confirmed
                  ? 'Amount entered from your bank statement.'
                  : `Calculated from your transactions (${formatDay(latest.cycleStart)} – ${formatDay(latest.statementDate)}). Enter the amount on your statement for an exact figure.`}
              </Text>
            </View>
            {remaining > 0 && latest.status !== 'no_due' && (
              <Button
                title={latest.paidMinor > 0 ? 'Record another payment' : 'Mark as paid'}
                icon="circle-check"
                onPress={() => router.push({ pathname: '/card-payment', params: { accountId: account.id, statementDate: latest.statementDate } })}
              />
            )}
            <Button
              title={latest.confirmed ? 'Edit bill amount' : 'Enter bill amount'}
              variant="secondary"
              onPress={() => router.push({ pathname: '/card-bill', params: { accountId: account.id, statementDate: latest.statementDate } })}
            />
          </Card>
        </>
      )}

      {isCard && cycle && (
        <Card>
          <View style={styles.row}>
            <Icon name="calendar-clock" size={20} color={t.primary} />
            <View style={styles.flex}>
              <Text variant="bodyStrong" tabular>
                {formatMoney(cycle.spentMinor, currency)} spent this cycle
              </Text>
              <Text variant="caption" tone="muted">
                Since {formatDay(cycle.start)} · next bill on {formatDay(cycle.closesOn)}
              </Text>
            </View>
          </View>
        </Card>
      )}

      {isCard && <CardRewardsSection accountId={account.id} owedMinor={owed} creditLimitMinor={account.creditLimitMinor} currency={currency} />}

      {isCard && account.statementDay && (
        <CardEmiSection accountId={account.id} statementDay={account.statementDay} emis={emis} today={today} currency={currency} />
      )}

      {isCard && bills.length > 1 && (
        <>
          <SectionHeader title="Past bills" />
          <Card padded={false} style={styles.listCard}>
            {bills.slice(1).map((bill, i) => {
              const open = bill.status === 'unpaid' || bill.status === 'partially_paid' || bill.status === 'overdue';
              return (
                <View key={bill.statementDate}>
                  {i > 0 && <Divider />}
                  <ListRow
                    title={formatDay(bill.statementDate)}
                    subtitle={`Due ${formatDay(bill.dueDate)}`}
                    right={
                      <View style={styles.right}>
                        <Money minor={bill.totalDueMinor} currency={currency} />
                        <BillStatusPill status={bill.status} />
                      </View>
                    }
                    onPress={() =>
                      router.push({
                        pathname: open ? '/card-payment' : '/card-bill',
                        params: { accountId: account.id, statementDate: bill.statementDate },
                      })
                    }
                  />
                </View>
              );
            })}
          </Card>
        </>
      )}

      <SectionHeader title="Transactions" />
      <Card padded={false} style={styles.listCard}>
        {data.transactions.length === 0 ? (
          <EmptyState
            icon="receipt"
            title="No transactions yet"
            message={isCard ? 'Add purchases on this card, or import its statement.' : 'Add a transaction, or import this account\'s statement.'}
          />
        ) : (
          data.transactions.map((tx, i) => (
            <View key={tx.id}>
              {i > 0 && <Divider inset={52} />}
              <TransactionRow
                transaction={tx}
                categories={data.categories}
                accounts={data.accounts}
                currency={currency}
                showDate
                onPress={() => router.push({ pathname: '/transaction', params: { id: tx.id } })}
              />
            </View>
          ))
        )}
      </Card>

      {archived ? (
        <Button title="Unarchive account" icon="archive-restore" variant="secondary" onPress={() => unarchive(account)} />
      ) : (
        <Button title="Archive account" icon="archive" variant="secondary" onPress={() => archive(account)} />
      )}
      <Text variant="caption" tone="subtle" center>
        {archived
          ? 'Unarchive to use this account for new transactions again.'
          : 'Closed this account? Archive it to hide it while keeping its history.'}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md },
  heroLimit: { gap: space.sm, marginTop: space.md },
  actions: { flexDirection: 'row', justifyContent: 'space-around' },
  action: { alignItems: 'center', gap: space.xs + 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  fact: { width: '50%', gap: 2 },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, alignItems: 'flex-start' },
  noticeAction: { alignSelf: 'center', paddingHorizontal: space.sm, minHeight: 32 },
  listCard: { paddingHorizontal: space.lg, gap: 0 },
  right: { alignItems: 'flex-end', gap: 4 },
  paidProgress: { gap: space.xs },
});
