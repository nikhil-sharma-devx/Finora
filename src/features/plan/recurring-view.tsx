import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CategoryBadge, TRANSFER_BADGE_COLOR } from '@/components/finance';
import { listRecurring } from '@/db/planning-repository';
import { listCategories } from '@/db/repository';
import { formatDay, todayIso } from '@/domain/dates';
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
    const [rules, categories] = await Promise.all([listRecurring(db), listCategories(db, { includeArchived: true })]);
    return { rules, categories: new Map(categories.map((c) => [c.id, c])) };
  }, []);

  if (!data) return <Skeleton height={200} radius={radius.lg} />;
  if (data.rules.length === 0) {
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
  const monthlyOut = active.filter((r) => r.kind === 'expense').reduce((s, r) => s + monthlyEquivalentMinor(r.amountMinor, r.frequency), 0);
  const monthlyIn = active.filter((r) => r.kind === 'income').reduce((s, r) => s + monthlyEquivalentMinor(r.amountMinor, r.frequency), 0);
  const today = todayIso();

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
                {formatMinor(rule.amountMinor, currency)}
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
              Fixed costs a month
            </Text>
            <Text variant="title" tabular>
              {formatMinor(monthlyOut, currency)}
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
      <SectionHeader title="Active" />
      <Card padded={false} style={styles.list}>
        {active.map(renderRule)}
      </Card>
      {ended.length > 0 && (
        <>
          <SectionHeader title="Ended" />
          <Card padded={false} style={styles.list}>
            {ended.map(renderRule)}
          </Card>
        </>
      )}
      <Button title="Add recurring item" icon="plus" variant="secondary" onPress={() => router.push('/recurring-form')} />
      <Text variant="caption" tone="subtle" center>
        &quot;Auto&quot; items are added on their date. &quot;Reminder&quot; items wait for you to tap Paid, so you can enter the actual amount.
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
