import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CategoryBadge, TRANSFER_BADGE_COLOR } from '@/components/finance';
import { listAccounts } from '@/db/accounts-repository';
import { listEmis } from '@/db/emi-repository';
import { listRecurring, loanInstalmentAmounts } from '@/db/planning-repository';
import { listCategories } from '@/db/repository';
import { formatDay, formatMonth, monthOf, monthRange, shiftMonth, todayIso } from '@/domain/dates';
import { emiProgress, type CardEmi, type EmiProgress } from '@/domain/emi';
import { fixedCostsBetween } from '@/domain/fixed-costs';
import { FREQUENCY_LABEL, monthlyEquivalentMinor } from '@/domain/recurrence';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, IconBadge, ListRow, Pill, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space } from '@/ui/theme';

export function RecurringView() {
  const formatMinor = useFormatMoney();
  const { currency } = useSettings();
  const { data } = useLiveQuery(async (db) => {
    const today = todayIso();
    const [rules, categories, emis, accounts, amountFor] = await Promise.all([
      listRecurring(db),
      listCategories(db, { includeArchived: true }),
      listEmis(db),
      listAccounts(db, today),
      loanInstalmentAmounts(db, today),
    ]);
    // What each rule's next occurrence really costs (a loan's first EMI carries its processing fee).
    const nextAmounts = new Map(rules.map((r) => [r.id, r.nextDue ? amountFor(r, r.nextDue) : r.amountMinor]));
    const cards = new Map(accounts.map((a) => [a.id, a]));
    // Each card EMI with its progress (cards without a bill date cannot schedule instalments).
    const cardEmis: { emi: CardEmi; p: EmiProgress; card: string }[] = [];
    for (const emi of emis) {
      const card = cards.get(emi.accountId);
      if (!card?.statementDay) continue;
      cardEmis.push({ emi, p: emiProgress(emi, card.statementDay, today), card: card.name });
    }
    const next = monthRange(shiftMonth(monthOf(today), 1));
    const nextMonthItems = fixedCostsBetween(
      rules,
      amountFor,
      emis.flatMap((emi) => {
        const statementDay = cards.get(emi.accountId)?.statementDay;
        return statementDay ? [{ emi, statementDay }] : [];
      }),
      next.start,
      next.end,
    );
    return { rules, nextAmounts, categories: new Map(categories.map((c) => [c.id, c])), cardEmis, nextMonthItems, nextMonth: shiftMonth(monthOf(today), 1) };
  }, []);

  if (!data) return <Skeleton height={200} radius={radius.lg} />;
  if (data.rules.length === 0 && data.cardEmis.length === 0) {
    return (
      <Card>
        <EmptyState
          icon="calendar-clock"
          title="Never forget a bill"
          message="Add rent, EMIs, SIPs, subscriptions and salary once. Finora adds them on time or reminds you before they're due."
          action="Add recurring item"
          onAction={() => router.push('/recurring-form')}
        />
      </Card>
    );
  }

  const active = data.rules.filter((r) => r.nextDue);
  const ended = data.rules.filter((r) => !r.nextDue);
  const nextMonthTotal = data.nextMonthItems.reduce((s, i) => s + i.amountMinor, 0);
  const nextMonthEmis = data.nextMonthItems.filter((i) => i.source === 'card-emi').reduce((s, i) => s + i.amountMinor, 0);
  const nextMonthTransfers = data.nextMonthItems.filter((i) => i.source === 'transfer').reduce((s, i) => s + i.amountMinor, 0);
  const monthlyIn = active.filter((r) => r.kind === 'income').reduce((s, r) => s + monthlyEquivalentMinor(r.amountMinor, r.frequency), 0);
  const today = todayIso();
  const activeEmis = data.cardEmis.filter((x) => !x.p.completed);
  const doneEmis = data.cardEmis.filter((x) => x.p.completed);

  const renderEmi = ({ emi, p, card }: (typeof data.cardEmis)[number], i: number) => (
    <View key={emi.id}>
      {i > 0 && <Divider inset={52} />}
      <ListRow
        left={<IconBadge icon="credit-card" color={TRANSFER_BADGE_COLOR} />}
        title={emi.name}
        subtitle={
          p.completed
            ? `${card} · ${emi.tenureMonths} instalments · finished ${formatDay(p.lastBillDate)}`
            : `${card} · ${p.billedCount} of ${emi.tenureMonths} billed${p.nextBillDate ? ` · next ${formatDay(p.nextBillDate)}` : ''}`
        }
        right={
          <View style={styles.right}>
            <Text variant="bodyStrong" tabular>
              {formatMinor(p.nextDueMinor ?? p.monthlyMinor, currency)}
            </Text>
            <Pill label={p.completed ? 'Completed' : 'EMI'} tone={p.completed ? 'success' : 'neutral'} />
          </View>
        }
        onPress={() => router.push({ pathname: '/emi-form', params: { id: emi.id } })}
      />
    </View>
  );

  const renderRule = (rule: (typeof data.rules)[number], i: number) => {
    const category = rule.categoryId ? data.categories.get(rule.categoryId) : undefined;
    const overdue = rule.mode === 'remind' && rule.nextDue !== null && rule.nextDue < today;
    return (
      <View key={rule.id}>
        {i > 0 && <Divider inset={52} />}
        <ListRow
          left={rule.kind === 'transfer' ? <IconBadge icon="arrow-left-right" color={TRANSFER_BADGE_COLOR} /> : <CategoryBadge category={category} />}
          title={rule.name}
          subtitle={`${FREQUENCY_LABEL[rule.frequency]} · ${rule.nextDue ? `next ${formatDay(rule.nextDue)}` : 'ended'}`}
          right={
            <View style={styles.right}>
              <Text variant="bodyStrong" tabular tone={rule.kind === 'income' ? 'income' : undefined}>
                {formatMinor(data.nextAmounts.get(rule.id) ?? rule.amountMinor, currency)}
              </Text>
              {overdue ? <Pill label="Overdue" tone="danger" /> : <Pill label={rule.mode === 'auto' ? 'Auto' : 'Reminder'} tone="neutral" />}
            </View>
          }
          onPress={() => router.push({ pathname: '/recurring-form', params: { id: rule.id } })}
        />
      </View>
    );
  };

  return (
    <>
      <Card>
        <View style={styles.summary}>
          <View style={styles.flex}>
            <Text variant="caption" tone="muted">
              Fixed costs in {formatMonth(data.nextMonth)}
            </Text>
            <Text variant="title" tabular>
              {formatMinor(nextMonthTotal, currency)}
            </Text>
            <Text variant="caption" tone="subtle" tabular>
              {data.nextMonthItems.length} {data.nextMonthItems.length === 1 ? 'payment' : 'payments'}
              {nextMonthEmis > 0 ? ` · ${formatMinor(nextMonthEmis, currency)} card EMIs` : ''}
              {nextMonthTransfers > 0 ? ` · ${formatMinor(nextMonthTransfers, currency)} SIPs/transfers` : ''}
            </Text>
          </View>
          {monthlyIn > 0 && (
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                Regular income
              </Text>
              <Text variant="title" tone="income" tabular>
                {formatMinor(monthlyIn, currency)}
              </Text>
            </View>
          )}
        </View>
      </Card>
      {active.length > 0 && (
        <>
          <SectionHeader title="Active" />
          <Card padded={false} style={styles.list}>
            {active.map(renderRule)}
          </Card>
        </>
      )}
      {activeEmis.length > 0 && (
        <>
          <SectionHeader title="Card EMIs" />
          <Card padded={false} style={styles.list}>
            {activeEmis.map(renderEmi)}
          </Card>
        </>
      )}
      {ended.length > 0 && (
        <>
          <SectionHeader title="Ended" />
          <Card padded={false} style={styles.list}>
            {ended.map(renderRule)}
          </Card>
        </>
      )}
      {doneEmis.length > 0 && (
        <>
          <SectionHeader title="Completed EMIs" />
          <Card padded={false} style={styles.list}>
            {doneEmis.map(renderEmi)}
          </Card>
        </>
      )}
      <Button title="Add recurring item" icon="plus" variant="secondary" onPress={() => router.push('/recurring-form')} />
      <Text variant="caption" tone="subtle" center>
        &quot;Auto&quot; items are added on their date. &quot;Reminder&quot; items wait for you to tap Paid, so you can enter the actual amount.
        Card EMIs are billed on your card each month; add them from the card&apos;s page.
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  summary: { flexDirection: 'row', gap: space.lg },
  list: { paddingHorizontal: space.lg, gap: 0 },
  right: { alignItems: 'flex-end', gap: 4 },
});
