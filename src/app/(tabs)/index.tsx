import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AccountBadge, BillStatusPill, TransactionRow } from '@/components/finance';
import { accountLabel, isCreditCard, netWorth, outstandingMinor } from '@/domain/accounts';
import { daysBetween } from '@/domain/credit-card';
import { currentPeriod, formatDay, formatPeriod, shiftMonth, todayIso } from '@/domain/dates';
import { confirmRecurring, skipRecurring } from '@/db/planning-repository';
import { countPendingCaptures } from '@/features/capture/captures-repository';
import { CapturesBanner, SalaryPlanCard } from '@/features/home/home-extras';
import { loadHomeLayout, type HomeSectionId } from '@/features/home/home-layout';
import { describeInsight } from '@/features/home/insight-text';
import { greetingFor } from '@/features/profile/profile-name';
import { useDisplayName } from '@/features/profile/profile-store';
import { useHomeData } from '@/features/home/use-home-data';
import { BucketCard } from '@/features/insights/bucket-card';
import { signed } from '@/features/insights/format';
import { Columns } from '@/features/insights/ui';
import { useFormatMoney, usePrivacy } from '@/features/privacy/privacy';
import { HeaderActions } from '@/features/privacy/privacy-toggle';
import { InHandCard } from '@/features/payday/in-hand-card';
import { ToolNudges } from '@/features/tools/home-nudges';
import { afterSave, saveMessage } from '@/features/quick-add/after-save';
import { getUndoableRecent, repeatLast } from '@/features/quick-add/last-transaction';
import { QuickCashSheet } from '@/features/quick-add/quick-cash-sheet';
import { useShake } from '@/features/quick-add/use-shake';
import { useSettings } from '@/features/settings/settings-context';
import { deleteTransaction, restoreTransaction } from '@/db/repository';
import { StreakBadge } from '@/features/streak/streak-badge';
import { CapsCard } from '@/features/weekly-caps/caps-card';
import { useLiveQuery } from '@/lib/use-live-query';
import { Donut } from '@/ui/donut';
import { Icon, type IconName } from '@/ui/icon';
import {
  Card,
  Divider,
  EmptyState,
  Fab,
  IconBadge,
  IconButton,
  ListRow,
  Money,
  Screen,
  SectionHeader,
  Skeleton,
  Text,
} from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const TOP_CATEGORIES = 5;

/** "Hi Nikhil Sharma · Good evening", by the phone's local time; just the greeting until the name is known. */
function greeting(name: string): string {
  const hello = greetingFor(new Date());
  return name ? `Hi ${name} · ${hello}` : hello;
}

export default function HomeScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  // Deep-link params from the widget's Cash and Repeat tiles.
  const params = useLocalSearchParams<{ quickCash?: string; quickRepeat?: string }>();
  const [month, setMonth] = useState(currentPeriod);
  const [quickCashOpen, setQuickCashOpen] = useState(false);
  const { toggle: togglePrivacy } = usePrivacy();
  /** Double-tap detection on the "This month" title — faster than reaching for the eye icon. */
  const lastTapAt = useRef(0);
  function onTitleTap() {
    const now = Date.now();
    if (now - lastTapAt.current < 320) {
      togglePrivacy();
      lastTapAt.current = 0;
    } else {
      lastTapAt.current = now;
    }
  }
  const { data, error } = useHomeData(month);
  const name = useDisplayName();
  const { data: layout } = useLiveQuery(loadHomeLayout, []);
  const { data: pendingCaptures } = useLiveQuery(countPendingCaptures, []);
  const isCurrent = month === currentPeriod();

  const spent = data?.summary.expenseMinor ?? 0;
  const earned = data?.summary.incomeMinor ?? 0;
  const previousSpent = data?.previous.expenseMinor ?? 0;
  const change = previousSpent > 0 ? (spent - previousSpent) / previousSpent : null;

  const top = data?.summary.byCategory.slice(0, TOP_CATEGORIES) ?? [];
  const otherTotal = (data?.summary.byCategory.slice(TOP_CATEGORIES) ?? []).reduce((s, c) => s + c.totalMinor, 0);
  const worth = netWorth(data?.accounts ?? [], data?.loanDebtMinor ?? 0);

  // "Repeat last" clones the most recent non-transfer transaction with today's
  // date. The toast gives an Undo so a mis-tap is harmless, and a milestone
  // (7/30/100-day streak etc.) gets celebrated inline.
  // Opens the cash sheet / triggers repeat when the widget deep-link lands.
  // We clear the param after acting so a subsequent navigation (swipe tabs,
  // come back) doesn't trigger again.
  const didActOnDeepLink = useRef({ quickCash: false, quickRepeat: false });
  useEffect(() => {
    if (params.quickCash === '1' && !didActOnDeepLink.current.quickCash) {
      didActOnDeepLink.current.quickCash = true;
      setQuickCashOpen(true);
      router.setParams({ quickCash: undefined });
    }
    if (params.quickRepeat === '1' && !didActOnDeepLink.current.quickRepeat) {
      didActOnDeepLink.current.quickRepeat = true;
      router.setParams({ quickRepeat: undefined });
      void onRepeatLast();
    }
    // onRepeatLast is stable enough for this one-shot trigger — recreating it per
    // render would re-enter the effect on every param change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.quickCash, params.quickRepeat]);

  // Shake the phone within 15 seconds of saving a transaction to undo it.
  // We pause the sensor while the cash sheet is open — the user's hand tapping
  // Save on a phone can momentarily cross the shake threshold otherwise.
  useShake(
    () => {
      void (async () => {
        const recent = await getUndoableRecent(db);
        if (!recent) return;
        await deleteTransaction(db, recent.id);
        toast({
          message: 'Last entry undone',
          action: { label: 'Redo', onPress: () => void restoreTransaction(db, recent.id) },
        });
      })();
    },
    { enabled: !quickCashOpen },
  );

  async function onRepeatLast() {
    try {
      const result = await repeatLast(db);
      if (!result) {
        toast({ message: 'No past entry to repeat yet. Add one first.', tone: 'info' });
        return;
      }
      const after = await afterSave(db, { amountMinor: result.tx.amountMinor, kind: result.tx.kind, currency });
      const label = result.tx.note || (result.tx.kind === 'income' ? 'Income' : 'Expense');
      toast({
        message: saveMessage(`Repeated: ${label} · ${money(result.tx.amountMinor)}`, after),
        action: { label: 'Undo', onPress: () => void deleteTransaction(db, result.id) },
      });
    } catch (e) {
      Alert.alert('Could not repeat', e instanceof Error ? e.message : String(e));
    }
  }

  const quickActions: { icon: IconName; label: string; a11y: string; onPress: () => void }[] = [
    { icon: 'banknote', label: 'Cash', a11y: 'Quick cash spend', onPress: () => setQuickCashOpen(true) },
    { icon: 'history', label: 'Repeat', a11y: 'Repeat last entry', onPress: () => void onRepeatLast() },
    { icon: 'arrow-up-right', label: 'Expense', a11y: 'Add expense', onPress: () => router.push('/transaction') },
    { icon: 'arrow-down-left', label: 'Income', a11y: 'Add income', onPress: () => router.push({ pathname: '/transaction', params: { kind: 'income' } }) },
    { icon: 'arrow-left-right', label: 'Transfer', a11y: 'Add transfer', onPress: () => router.push({ pathname: '/transaction', params: { kind: 'transfer' } }) },
    { icon: 'users', label: 'Split', a11y: 'Split a bill', onPress: () => router.push('/split-form') },
    { icon: 'heart-handshake', label: 'Udhar', a11y: 'Money lent and borrowed', onPress: () => router.push('/people') },
    { icon: 'file-up', label: 'Import', a11y: 'Import a statement', onPress: () => router.push('/import') },
    { icon: 'chart-pie', label: 'Budget', a11y: 'Open budgets', onPress: () => router.push('/budget') },
    { icon: 'lightbulb', label: 'Tools', a11y: 'Open tools', onPress: () => router.push('/tools' as Href) },
  ];

  const tools: { icon: IconName; title: string; subtitle: string; color: string; onPress: () => void }[] = [
    { icon: 'hand-coins', title: 'Can I afford it?', subtitle: 'Check a purchase', color: t.primary, onPress: () => router.push('/afford') },
    { icon: 'calendar', title: 'Cash flow', subtitle: 'Day by day', color: t.income, onPress: () => router.push('/cash-flow') },
    {
      icon: 'sparkles',
      title: 'Monthly review',
      subtitle: 'Last month + tip',
      color: t.warning,
      onPress: () => router.push('/monthly-review'),
    },
  ];

  const hero = (
    <View style={[styles.hero, { backgroundColor: t.hero }]}>
      <View style={styles.heroHead}>
        <Text variant="caption" color={t.heroMuted} style={styles.flex}>
          Spent in {formatPeriod(month)}
        </Text>
      </View>
      {data ? (
        <Text variant="display" color={t.heroText} tabular numberOfLines={1} adjustsFontSizeToFit>
          {money(spent)}
        </Text>
      ) : (
        <Skeleton height={40} width="60%" />
      )}
      {change !== null && (
        <View style={styles.changeRow}>
          <Icon name={change > 0 ? 'arrow-up' : 'arrow-down'} size={14} color={t.heroText} />
          <Text variant="caption" color={t.heroText}>
            {Math.abs(Math.round(change * 100))}% {change > 0 ? 'more' : 'less'} than {formatPeriod(shiftMonth(month, -1))}
          </Text>
        </View>
      )}
      <View style={[styles.heroDivider, { backgroundColor: t.heroMuted }]} />
      <View style={styles.heroStats}>
        <View style={styles.flex}>
          <Text variant="caption" color={t.heroMuted}>
            Earned
          </Text>
          <Text variant="bodyStrong" color={t.heroText} tabular>
            {money(earned)}
          </Text>
        </View>
        <View style={styles.flex}>
          <Text variant="caption" color={t.heroMuted}>
            Left over
          </Text>
          <Text variant="bodyStrong" color={t.heroText} tabular>
            {signed(money, earned - spent)}
          </Text>
        </View>
      </View>
      {data?.forecastMinor !== null && data?.forecastMinor !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens the cash-flow calendar"
          onPress={() => router.push('/cash-flow')}
          style={({ pressed }) => [styles.forecast, { backgroundColor: 'rgba(255,255,255,0.12)' }, pressed && { opacity: 0.8 }]}>
          <Icon name="calendar-clock" size={14} color={t.heroText} />
          <Text variant="caption" color={t.heroText} style={styles.flex}>
            Expected in your accounts at month end: {signed(money, data.forecastMinor)}
          </Text>
          <Icon name="chevron-right" size={14} color={t.heroText} />
        </Pressable>
      )}
    </View>
  );

  // Ten shortcuts in two rows of five, so nothing hides off-screen. Cash and Repeat come first because
  // they're the most frequent actions for a daily user.
  const actions = (
    <View style={styles.actions}>
      {quickActions.map((a) => (
        <Pressable
          key={a.label}
          accessibilityRole="button"
          accessibilityLabel={a.a11y}
          onPress={a.onPress}
          style={({ pressed }) => [styles.action, pressed && { opacity: 0.7 }]}>
          <View style={[styles.actionIcon, { backgroundColor: t.surface, borderColor: t.border }]}>
            <Icon name={a.icon} size={20} color={t.primary} />
          </View>
          <Text variant="caption">{a.label}</Text>
        </Pressable>
      ))}
    </View>
  );

  const toolRow = (
    <View style={styles.tools}>
      {tools.map((tool) => (
        <Card key={tool.title} style={styles.tool} onPress={tool.onPress} accessibilityLabel={tool.title}>
          <IconBadge icon={tool.icon} color={tool.color} size={34} />
          <View>
            <Text variant="label" numberOfLines={1}>
              {tool.title}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {tool.subtitle}
            </Text>
          </View>
        </Card>
      ))}
    </View>
  );

  const upcoming = data && data.upcoming.length > 0 && (
    <>
      <SectionHeader title="Coming up" action="All" onAction={() => router.navigate({ pathname: '/budgets', params: { view: 'recurring' } })} />
      <Card padded={false} style={styles.listCard}>
        {data.upcoming.slice(0, 4).map((item, i) => (
          <View key={`${item.rule.id}-${item.date}`}>
            {i > 0 && <Divider />}
            <View style={styles.upcomingRow}>
              <View style={styles.flex}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {item.rule.name}
                </Text>
                <Text variant="caption" tone={item.overdue ? 'expense' : 'muted'}>
                  {item.overdue ? 'Overdue · ' : ''}
                  {item.date === todayIso() ? 'Today' : formatDay(item.date)} · {money(item.amountMinor)}
                </Text>
              </View>
              {item.date === item.rule.nextDue && (
                <>
                  <IconButton
                    icon="x"
                    label={`Skip ${item.rule.name}`}
                    size={36}
                    onPress={async () => {
                      await skipRecurring(db, item.rule);
                      toast({ message: `${item.rule.name} skipped` });
                    }}
                  />
                  <IconButton
                    icon="check"
                    label={`Mark ${item.rule.name} as paid`}
                    variant="primary"
                    size={36}
                    onPress={async () => {
                      await confirmRecurring(db, item.rule, item.amountMinor);
                      toast({ message: `${item.rule.name} recorded` });
                    }}
                  />
                </>
              )}
            </View>
          </View>
        ))}
      </Card>
    </>
  );

  const insights = data && data.insights.length > 0 && (
    <>
      <SectionHeader title="Insights" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {data.insights.map((insight) => {
          const text = describeInsight(insight, data.categories, money);
          const color = insight.tone === 'warning' ? t.warning : insight.tone === 'success' ? t.income : t.primary;
          const onPress = insight.categoryId ? () => router.navigate({ pathname: '/transactions', params: { categoryId: insight.categoryId } }) : undefined;
          return (
            <Card key={insight.id} style={styles.insightCard} onPress={onPress} accessibilityLabel={`${text.title}. ${text.detail}`}>
              <IconBadge icon={text.icon} color={color} size={34} />
              <Text variant="bodyStrong">{text.title}</Text>
              <Text variant="caption" tone="muted">
                {text.detail}
              </Text>
            </Card>
          );
        })}
      </ScrollView>
    </>
  );

  const buckets = data && (spent > 0 || earned > 0) && (
    <>
      <SectionHeader title="Needs, wants & savings" action="Details" onAction={() => router.push('/reports')} />
      <BucketCard split={data.buckets} money={money} compact onPress={() => router.push('/reports')} />
    </>
  );

  const bills = data && data.billsToPay.length > 0 && (
    <>
      <SectionHeader title="Card bills to pay" />
      <Card padded={false} style={styles.listCard}>
        {data.billsToPay.map(({ card, bill }, i) => {
          const days = daysBetween(todayIso(), bill.dueDate);
          return (
            <View key={card.id}>
              {i > 0 && <Divider inset={52} />}
              <ListRow
                onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: card.id } })}
                left={<AccountBadge account={card} />}
                title={accountLabel(card)}
                subtitle={days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue` : days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}`}
                right={
                  <View style={styles.right}>
                    <Money minor={Math.max(bill.totalDueMinor - bill.paidMinor, 0)} currency={currency} />
                    <BillStatusPill status={bill.status} />
                  </View>
                }
              />
            </View>
          );
        })}
      </Card>
    </>
  );

  const breakdown = data && spent > 0 && (
    <>
      <SectionHeader title="Where it went" action="Reports" onAction={() => router.push('/reports')} />
      <Card>
        <View style={styles.breakdown}>
          <Donut
            size={128}
            thickness={16}
            slices={[
              ...top.map((c) => ({ value: c.totalMinor, color: data.categories.get(c.categoryId)?.color ?? t.textSubtle })),
              { value: otherTotal, color: t.borderStrong },
            ]}>
            <Text variant="headline" tabular>
              {data.summary.byCategory.length}
            </Text>
            <Text variant="caption" tone="muted">
              {data.summary.byCategory.length === 1 ? 'category' : 'categories'}
            </Text>
          </Donut>
          <View style={styles.legend}>
            {top.map(({ categoryId, totalMinor }) => {
              const category = data.categories.get(categoryId);
              return (
                <Pressable
                  key={categoryId}
                  accessibilityRole="button"
                  accessibilityLabel={`${category?.name ?? 'Uncategorised'}, ${money(totalMinor)}`}
                  onPress={() => router.navigate({ pathname: '/transactions', params: { categoryId } })}
                  style={styles.legendRow}>
                  <View style={[styles.dot, { backgroundColor: category?.color ?? t.textSubtle }]} />
                  <Text variant="label" numberOfLines={1} style={styles.flex}>
                    {category?.name ?? 'Uncategorised'}
                  </Text>
                  <Text variant="caption" tone="muted" tabular>
                    {Math.round((totalMinor / spent) * 100)}%
                  </Text>
                </Pressable>
              );
            })}
            {otherTotal > 0 && (
              <View style={styles.legendRow}>
                <View style={[styles.dot, { backgroundColor: t.borderStrong }]} />
                <Text variant="label" tone="muted" style={styles.flex}>
                  Others
                </Text>
                <Text variant="caption" tone="muted" tabular>
                  {Math.round((otherTotal / spent) * 100)}%
                </Text>
              </View>
            )}
          </View>
        </View>
      </Card>
    </>
  );

  const accounts = data && data.accounts.length > 0 && (
    <>
      <SectionHeader title={`Money you have ${signed(money, worth.assetsMinor)}`} action="Accounts" onAction={() => router.navigate('/accounts')} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
        {data.accounts.map((a) => (
          <Card key={a.id} style={styles.accountCard} onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: a.id } })} accessibilityLabel={accountLabel(a)}>
            <AccountBadge account={a} size={34} />
            <Text variant="label" numberOfLines={1}>
              {accountLabel(a)}
            </Text>
            <View>
              <Text variant="bodyStrong" tabular color={isCreditCard(a) && outstandingMinor(a) > 0 ? t.expense : undefined}>
                {money(isCreditCard(a) ? outstandingMinor(a) : a.balanceMinor)}
              </Text>
              <Text variant="caption" tone="subtle">
                {isCreditCard(a) ? 'Outstanding' : 'Balance'}
              </Text>
            </View>
          </Card>
        ))}
      </ScrollView>
    </>
  );

  const addAccounts = data && data.accounts.length === 0 && (
    <Card onPress={() => router.push('/account-form')} accessibilityLabel="Add your bank accounts and cards">
      <ListRow left={<IconBadge icon="wallet" color={t.primary} />} title="Add your accounts and cards" subtitle="Track balances, card bills and due dates" chevron />
    </Card>
  );

  const recent = (
    <>
      <SectionHeader title="Recent activity" action={data?.recent.length ? 'See all' : undefined} onAction={() => router.navigate('/transactions')} />
      <Card padded={false} style={styles.listCard}>
        {!data ? (
          <View style={styles.skeletons}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={44} />
            ))}
          </View>
        ) : data.recent.length === 0 ? (
          <EmptyState
            icon="receipt"
            title={isCurrent ? 'No transactions yet' : 'Nothing this month'}
            message={isCurrent ? 'Add an expense with the + button, or import a bank statement.' : 'No transactions were recorded in this month.'}
            action={isCurrent ? 'Add your first expense' : undefined}
            onAction={() => router.push('/transaction')}
          />
        ) : (
          data.recent.map((tx, i) => (
            <View key={tx.id}>
              {i > 0 && <Divider inset={52} />}
              <TransactionRow
                transaction={tx}
                categories={data.categories}
                accounts={data.accountsById}
                currency={currency}
                showDate
                onPress={() => router.push({ pathname: '/transaction', params: { id: tx.id } })}
              />
            </View>
          ))
        )}
      </Card>
    </>
  );

  // Sections in the order the user chose (Settings → Customise Home); hidden ones are left out.
  const sections: Record<HomeSectionId, React.ReactNode> = {
    captures: isCurrent && pendingCaptures ? <CapturesBanner /> : null,
    salary: isCurrent ? <SalaryPlanCard currency={currency} /> : null,
    actions,
    tools: toolRow,
    inhand: isCurrent ? <InHandCard currency={currency} /> : null,
    caps: isCurrent ? <CapsCard currency={currency} /> : null,
    upcoming,
    insights,
    buckets,
    bills,
    breakdown,
    accounts,
    recent,
  };
  // Each section keeps the screen's spacing between its title and card; empty ones are left out entirely.
  const ordered = (layout ?? [])
    .filter((item) => item.visible && sections[item.id])
    .map((item) => (
      <View key={item.id} style={styles.section}>
        {sections[item.id]}
      </View>
    ));
  // On wide screens the first half goes left; on phones both columns stack in order.
  const half = Math.ceil(ordered.length / 2);
  const left = ordered.slice(0, half);
  const right = ordered.slice(half);

  return (
    <View style={styles.flex}>
      <Screen tabBar>
        <View style={styles.header}>
          <View style={styles.flex}>
            <View style={styles.greetingRow}>
              <Text variant="caption" tone="muted" style={styles.flex}>
                {greeting(name)}
              </Text>
              <StreakBadge />
            </View>
            <Pressable
              onPress={onTitleTap}
              accessibilityRole="button"
              accessibilityHint="Double-tap to hide or show amounts"
              hitSlop={8}>
              <Text variant="title">{isCurrent ? 'This month' : formatPeriod(month)}</Text>
            </Pressable>
          </View>
          <HeaderActions>
            <IconButton icon="chevron-left" label="Previous month" onPress={() => setMonth(shiftMonth(month, -1))} />
            <IconButton icon="chevron-right" label="Next month" onPress={() => setMonth(shiftMonth(month, 1))} />
          </HeaderActions>
        </View>

        {error && (
          <Card>
            <Text tone="expense">Could not load your data: {error.message}</Text>
          </Card>
        )}

        {isCurrent && <ToolNudges />}

        <Columns left={<>{hero}{left}</>} right={<>{right}{addAccounts}</>} />
      </Screen>
      <Fab label="Add transaction" onPress={() => router.push('/transaction')} />
      <QuickCashSheet visible={quickCashOpen} onClose={() => setQuickCashOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingTop: space.sm },
  greetingRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  heroHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  changeRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  heroDivider: { height: StyleSheet.hairlineWidth, opacity: 0.4, marginVertical: space.md },
  heroStats: { flexDirection: 'row', gap: space.lg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg },
  action: { alignItems: 'center', gap: space.xs + 2, width: '20%' },
  actionIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  tools: { flexDirection: 'row', gap: space.sm },
  tool: { flex: 1, padding: space.md, gap: space.sm, minWidth: 0 },
  listCard: { paddingHorizontal: space.lg, gap: 0 },
  right: { alignItems: 'flex-end', gap: 4 },
  breakdown: { flexDirection: 'row', alignItems: 'center', gap: space.xl },
  legend: { flex: 1, gap: space.sm + 2 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  strip: { gap: space.md, paddingRight: space.lg },
  accountCard: { width: 164, gap: space.sm },
  insightCard: { width: 240, gap: space.sm },
  upcomingRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  forecast: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm + 2, borderRadius: radius.md, marginTop: space.md },
  skeletons: { gap: space.md, paddingVertical: space.lg },
});
