import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StyleSheet, View } from 'react-native';

import { formatDay } from '@/domain/dates';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import type { DetectedPayment, Decision } from '@/features/subscriptions/detect';
import { loadSubscriptions, setDecision } from '@/features/subscriptions/load-subscriptions';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, IconBadge, Pill, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

export default function SubscriptionsScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency).replace(/\.00$/, '');
  const { data } = useLiveQuery(loadSubscriptions, []);

  const answer = (key: string, decision: Decision | null) => void setDecision(db, key, decision);
  const stopped = data?.detected.filter((d) => !d.active) ?? [];

  const item = (d: DetectedPayment, i: number, mode: 'review' | 'confirmed') => (
    <View key={d.key}>
      {i > 0 && <Divider />}
      <View style={styles.item}>
        <View style={styles.head}>
          <IconBadge icon="repeat" color={mode === 'confirmed' ? t.primary : t.warning} />
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {d.label}
            </Text>
            <Text variant="caption" tone="muted">
              {d.count} payments · last on {formatDay(d.lastOn)}
            </Text>
          </View>
          <View style={styles.right}>
            <Text variant="bodyStrong" tabular>
              {money(d.monthlyMinor)}
              <Text variant="caption" tone="muted">
                {' '}
                /mo
              </Text>
            </Text>
            <Text variant="caption" tone="muted" tabular>
              {money(d.annualMinor)} a year
            </Text>
          </View>
        </View>
        {mode === 'review' ? (
          <View style={styles.actions}>
            <Button title="Yes, a subscription" size="md" style={styles.flex} onPress={() => answer(d.key, 'subscription')} />
            <Button title="One-off" size="md" variant="secondary" style={styles.flex} onPress={() => answer(d.key, 'one-off')} />
          </View>
        ) : (
          <View style={styles.actions}>
            <Button title="Remind me before it renews" icon="bell" size="md" variant="secondary" style={styles.flex} onPress={() => router.push('/recurring-form')} />
            <Button title="Not one" size="md" variant="ghost" onPress={() => answer(d.key, 'one-off')} />
          </View>
        )}
      </View>
    </View>
  );

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Subscriptions' }} />
      <Text tone="muted">
        Payments that repeat about every month for about the same amount. Most people underestimate what these cost them in a year by 3 to 4 times.
      </Text>

      {!data ? (
        <Skeleton height={90} />
      ) : (
        <Card>
          <Text variant="caption" tone="muted">
            Your confirmed subscriptions
          </Text>
          <Text variant="display" tabular>
            {money(data.totals.confirmedAnnualMinor)}
            <Text variant="body" tone="muted">
              {' '}
              a year
            </Text>
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {data.totals.confirmedCount === 0
              ? 'Confirm the ones below to see your total'
              : `${money(data.totals.confirmedMonthlyMinor)} a month across ${data.totals.confirmedCount} subscription${data.totals.confirmedCount === 1 ? '' : 's'}`}
          </Text>
        </Card>
      )}

      {data && data.detected.length === 0 && (
        <EmptyState
          icon="repeat"
          title="No repeating payments found yet"
          message="Finora looks for a merchant paid about monthly, at least 3 times (2 for well-known services like Netflix). Keep logging, or import a bank statement, and they will show up."
        />
      )}

      {data && data.totals.toReview.length > 0 && (
        <View style={styles.group}>
          <SectionHeader title="Is this a subscription?" />
          <Card padded={false} style={styles.card}>
            {data.totals.toReview.map((d, i) => item(d, i, 'review'))}
          </Card>
        </View>
      )}

      {data && data.totals.confirmed.length > 0 && (
        <View style={styles.group}>
          <SectionHeader title="Confirmed" />
          <Card padded={false} style={styles.card}>
            {data.totals.confirmed.map((d, i) => item(d, i, 'confirmed'))}
          </Card>
        </View>
      )}

      {stopped.length > 0 && (
        <View style={styles.group}>
          <SectionHeader title="Looks stopped" />
          <Card padded={false} style={styles.card}>
            {stopped.map((d, i) => (
              <View key={d.key}>
                {i > 0 && <Divider />}
                <View style={styles.stopped}>
                  <Text style={styles.flex} numberOfLines={1}>
                    {d.label}
                  </Text>
                  <Pill label={`Last paid ${formatDay(d.lastOn)}`} tone="neutral" />
                </View>
              </View>
            ))}
          </Card>
        </View>
      )}

      <Text variant="caption" tone="muted">
        Finora spots these from payments you have logged, imported, or that were captured from payment notifications. It does not read your SMS inbox, so a payment it never saw cannot be found.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: space.sm },
  card: { paddingHorizontal: space.lg, gap: 0 },
  item: { paddingVertical: space.md, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  right: { alignItems: 'flex-end' },
  actions: { flexDirection: 'row', gap: space.sm },
  stopped: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md },
});
