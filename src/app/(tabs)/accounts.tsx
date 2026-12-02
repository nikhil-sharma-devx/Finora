import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AccountBadge, BillStatusPill } from '@/components/finance';
import { getLatestCardBill, isArchived, listAccounts, type CardBill } from '@/db/accounts-repository';
import { listCardSettings } from '@/db/card-settings-repository';
import { listEmis } from '@/db/emi-repository';
import { listLoans } from '@/db/planning-repository';
import { ACCOUNT_TYPES, accountLabel, netWorth, outstandingMinor } from '@/domain/accounts';
import { formatDay, todayIso } from '@/domain/dates';
import { bestCardToday, comfortPct } from '@/domain/card-rewards';
import { runningEmiBalanceMinor } from '@/domain/emi';
import { BestCardToday } from '@/features/accounts/best-card';
import type { AccountWithBalance } from '@/domain/types';
import { useFormatMoney, usePrivacy } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Icon } from '@/ui/icon';
import { HeaderActions } from '@/features/privacy/privacy-toggle';
import { Button, Card, EmptyState, IconBadge, IconButton, ProgressBar, Screen, ScreenHeader, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const SECTION_TITLES = { bank: 'Bank accounts', credit_card: 'Credit cards', cash: 'Cash', wallet: 'Wallets' } as const;

export default function AccountsScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const formatMoney = useFormatMoney();
  const { hidden } = usePrivacy();
  const [showArchived, setShowArchived] = useState(false);
  const { data } = useLiveQuery(async (db) => {
    const today = todayIso();
    // Archived accounts included: their money still counts in net worth.
    const all = await listAccounts(db, today);
    const accounts = all.filter((a) => !isArchived(a));
    const archived = all.filter(isArchived);
    const bills = await Promise.all(
      accounts.filter((a) => a.type === 'credit_card').map((card) => getLatestCardBill(db, card, today)),
    );
    const loans = await listLoans(db, today);
    // Unbilled principal of EMIs that were already running when added: owed on the card, not in its balance.
    const emis = await listEmis(db);
    const emiOwed = new Map<string, number>();
    for (const card of all) {
      if (card.type !== 'credit_card' || !card.statementDay) continue;
      const cardEmis = emis.filter((e) => e.accountId === card.id);
      emiOwed.set(card.id, runningEmiBalanceMinor(cardEmis, card.statementDay, today));
    }
    const cardSettings = await listCardSettings(db);
    const cardChoices = bestCardToday(
      accounts
        .filter((a) => a.type === 'credit_card')
        .map((a) => ({
          id: a.id,
          statementDay: a.statementDay,
          dueDay: a.dueDay,
          owedMinor: outstandingMinor(a) + (emiOwed.get(a.id) ?? 0),
          creditLimitMinor: a.creditLimitMinor,
          comfortPct: comfortPct(cardSettings.get(a.id)),
        })),
      today,
    );
    return { all, emiOwed, cardChoices, accounts, archived, loans, bills: new Map(bills.filter((b): b is CardBill => b !== null).map((b) => [b.accountId, b])) };
  }, []);

  const loanDebt = (data?.loans ?? []).reduce((s, l) => s + l.status.outstandingPrincipalMinor, 0);
  const worth = netWorth(data?.all ?? [], loanDebt);

  function renderAccount(account: AccountWithBalance) {
    const isCard = account.type === 'credit_card';
    const bill = data?.bills.get(account.id);
    const owed = outstandingMinor(account) + (data?.emiOwed.get(account.id) ?? 0);
    const utilisation = isCard && account.creditLimitMinor ? owed / account.creditLimitMinor : null;
    const subtitle = [account.institution, account.last4 ? `•• ${account.last4}` : null].filter(Boolean).join('  ');

    return (
      <Card key={account.id} onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: account.id } })} accessibilityLabel={accountLabel(account)}>
        <View style={styles.row}>
          <AccountBadge account={account} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {account.name}
            </Text>
            {subtitle !== '' && (
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </View>
          <View style={styles.amount}>
            <Text variant="headline" tabular color={isCard ? (owed > 0 ? t.expense : t.text) : account.balanceMinor < 0 ? t.expense : t.text}>
              {formatMoney(isCard ? owed : account.balanceMinor, currency)}
            </Text>
            {isCard && (
              <Text variant="caption" tone="subtle">
                outstanding
              </Text>
            )}
          </View>
        </View>

        {utilisation !== null && (
          <View style={styles.utilisation}>
            <ProgressBar value={utilisation} color={utilisation > 0.3 ? t.warning : t.primary} />
            <Text variant="caption" tone="muted" tabular>
              {formatMoney(Math.max(account.creditLimitMinor! - owed, 0), currency)} available of {formatMoney(account.creditLimitMinor!, currency)} ·{' '}
              {Math.round(utilisation * 100)}% used
            </Text>
          </View>
        )}

        {bill && bill.status !== 'no_due' && (
          <View style={[styles.billRow, { backgroundColor: t.surfaceAlt }]}>
            <BillStatusPill status={bill.status} />
            <Text variant="caption" style={styles.flex} tabular>
              {bill.status === 'paid'
                ? `${formatDay(bill.statementDate)} bill of ${formatMoney(bill.totalDueMinor, currency)} paid`
                : `${formatMoney(Math.max(bill.totalDueMinor - bill.paidMinor, 0), currency)} due ${formatDay(bill.dueDate)}`}
            </Text>
          </View>
        )}
      </Card>
    );
  }

  return (
    <Screen tabBar>
      <ScreenHeader
        title="Accounts"
        right={
          <HeaderActions>
            <IconButton icon="plus" label="Add account" variant="primary" onPress={() => router.push('/account-form')} />
          </HeaderActions>
        }
      />

      {!data ? (
        <View style={styles.skeletons}>
          <Skeleton height={120} radius={radius.xl} />
          <Skeleton height={80} radius={radius.lg} />
          <Skeleton height={80} radius={radius.lg} />
        </View>
      ) : data.all.length === 0 && data.loans.length === 0 ? (
        <Card>
          <EmptyState
            icon="wallet"
            title="Add your accounts"
            message="Add your bank accounts, credit cards, cash and wallets to see balances, track card bills and get reminders before they're due."
            action="Add an account"
            onAction={() => router.push('/account-form')}
          />
        </Card>
      ) : (
        <>
          <View style={[styles.hero, { backgroundColor: t.hero }]}>
            <Text variant="caption" color={t.heroMuted}>
              Money you have
            </Text>
            <Text variant="display" color={t.heroText} tabular numberOfLines={1} adjustsFontSizeToFit>
              {worth.assetsMinor < 0 && !hidden ? '−' : ''}
              {formatMoney(Math.abs(worth.assetsMinor), currency)}
            </Text>
            <Text variant="caption" color={t.heroMuted}>
              In cash, bank accounts and wallets. Card and loan dues are shown below, not subtracted.
            </Text>
            <View style={styles.heroStats}>
              <View style={styles.flex}>
                <Text variant="caption" color={t.heroMuted}>
                  You owe{worth.loanDebtMinor > 0 ? ' (cards + loans)' : ' on cards'}
                </Text>
                <Text variant="bodyStrong" color={t.heroText} tabular>
                  {formatMoney(worth.cardDebtMinor + worth.loanDebtMinor, currency)}
                </Text>
              </View>
            </View>
          </View>

          {ACCOUNT_TYPES.map(({ type }) => {
            const ofType = data.accounts.filter((a) => a.type === type);
            if (ofType.length === 0) return null;
            return (
              <View key={type} style={styles.section}>
                <SectionHeader title={SECTION_TITLES[type]} />
                {type === 'credit_card' && <BestCardToday choices={data.cardChoices} accounts={new Map(data.accounts.map((a) => [a.id, a]))} />}
                {ofType.map(renderAccount)}
              </View>
            );
          })}

          {data.accounts.length === 0 && (
            <Card>
              <EmptyState
                icon="wallet"
                title="No active accounts"
                message="All your accounts are archived. Add an account, or unarchive one below."
                action="Add an account"
                onAction={() => router.push('/account-form')}
              />
            </Card>
          )}

          {data.loans.length > 0 && (
            <View style={styles.section}>
              <SectionHeader title="Loans" />
              {data.loans.map((loan) => (
                <Card key={loan.id} onPress={() => router.push({ pathname: '/loans/[id]', params: { id: loan.id } })} accessibilityLabel={loan.name}>
                  <View style={styles.row}>
                    <IconBadge icon="landmark" color="#B45309" />
                    <View style={styles.flex}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {loan.name}
                      </Text>
                      <Text variant="caption" tone="muted" numberOfLines={1}>
                        {loan.status.nextEmiDate ? 'Next EMI' : 'EMI'} {formatMoney(loan.status.nextDueMinor ?? loan.status.emiMinor, currency)}
                        {loan.status.nextEmiDate ? ` · next ${formatDay(loan.status.nextEmiDate)}` : ' · paid off'}
                      </Text>
                    </View>
                    <View style={styles.amount}>
                      <Text variant="headline" tabular>
                        {formatMoney(loan.status.outstandingPrincipalMinor, currency)}
                      </Text>
                      <Text variant="caption" tone="subtle">
                        outstanding
                      </Text>
                    </View>
                  </View>
                  <ProgressBar value={(loan.principalMinor - loan.status.outstandingPrincipalMinor) / loan.principalMinor} />
                </Card>
              ))}
            </View>
          )}

          {data.archived.length > 0 && (
            <View style={styles.section}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showArchived }}
                accessibilityLabel={`Archived accounts, ${data.archived.length}`}
                onPress={() => setShowArchived((v) => !v)}
                style={({ pressed }) => [styles.archivedHeader, pressed && { opacity: 0.6 }]}>
                <Icon name="archive" size={16} color={t.textMuted} />
                <Text variant="overline" tone="muted" style={styles.flex}>
                  Archived accounts ({data.archived.length})
                </Text>
                <Icon name={showArchived ? 'chevron-up' : 'chevron-down'} size={18} color={t.textMuted} />
              </Pressable>
              {showArchived && (
                <>
                  <Text variant="caption" tone="subtle">
                    Hidden from pickers and reminders. Their balances still count in your totals.
                  </Text>
                  <View style={styles.archivedList}>{data.archived.map(renderAccount)}</View>
                </>
              )}
            </View>
          )}

          <View style={styles.addRow}>
            <Button title="Add account" icon="plus" variant="secondary" onPress={() => router.push('/account-form')} style={styles.grow} />
            <Button title="Add loan" icon="landmark" variant="secondary" onPress={() => router.push('/loan-form')} style={styles.grow} />
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  amount: { alignItems: 'flex-end' },
  utilisation: { gap: space.xs + 2 },
  billRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm + 2, borderRadius: radius.md },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  heroStats: { flexDirection: 'row', gap: space.lg, marginTop: space.md },
  section: { gap: space.md },
  skeletons: { gap: space.md },
  addRow: { flexDirection: 'row', gap: space.md },
  archivedHeader: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm, minHeight: 32 },
  archivedList: { gap: space.md, opacity: 0.75 },
  grow: { flex: 1 },
});
