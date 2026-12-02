import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { useFormatMoney } from '@/features/privacy/privacy';
import { loadPatterns, HEATMAP_WINDOW_DAYS, WEEKDAY_WINDOW_DAYS } from '@/features/patterns/load-patterns';
import { BURN_RATE_FROM_DAY, TIME_BUCKETS, WEEKDAYS_MON_FIRST } from '@/features/patterns/patterns';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, EmptyState, IconBadge, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const WEEKDAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function SpendingPatternsScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency).replace(/\.00$/, '');
  const { data } = useLiveQuery(loadPatterns, []);

  if (!data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title: 'Spending patterns' }} />
        <Skeleton height={120} />
        <Skeleton height={220} />
      </Screen>
    );
  }

  const { weekdayWeekend: ww, heatmap, burnRate } = data;
  const ratio = ww.weekdayAvgMinor > 0 ? ww.weekendAvgMinor / ww.weekdayAvgMinor : null;

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Spending patterns' }} />
      <Text tone="muted">When your money actually goes. Awareness alone changes behaviour.</Text>

      {!data.hasAnyExpenses && (
        <EmptyState icon="chart-column" title="Nothing to show yet" message="Add a few expenses and your weekday, weekend and time-of-day patterns will appear here." />
      )}

      {burnRate && (
        <View style={styles.group}>
          <SectionHeader title="This month at this pace" />
          <Card>
            <View style={styles.row}>
              <IconBadge icon={burnRate.differenceMinor !== null && burnRate.differenceMinor > 0 ? 'trending-up' : 'trending-down'} color={burnRate.differenceMinor !== null && burnRate.differenceMinor > 0 ? t.expense : t.income} />
              <View style={styles.flex}>
                <Text variant="headline" tabular>
                  {money(burnRate.projectedMinor)}
                </Text>
                <Text variant="caption" tone="muted">
                  projected spending by month end (day {burnRate.dayOfPeriod} of {burnRate.daysInPeriod})
                </Text>
              </View>
            </View>
            <Text tabular>
              {burnRate.differenceMinor === null || burnRate.usualMinor === null
                ? 'There are no earlier months with spending to compare against yet.'
                : burnRate.differenceMinor === 0
                  ? `Right on your usual ${money(burnRate.usualMinor)}.`
                  : `At this pace you'll spend ${money(burnRate.projectedMinor)} this month, ${money(Math.abs(burnRate.differenceMinor))} ${burnRate.differenceMinor > 0 ? 'over' : 'under'} your usual ${money(burnRate.usualMinor)} (average of earlier months).`}
            </Text>
            <Text variant="caption" tone="muted">
              A straight-line guess from spending so far. It cannot know that rent is paid early in the month, so trust it more later in the month.
            </Text>
          </Card>
        </View>
      )}
      {!burnRate && data.hasAnyExpenses && (
        <Text variant="caption" tone="muted">
          The month-end forecast appears from day {BURN_RATE_FROM_DAY} of the month, once there is enough spending to go on.
        </Text>
      )}

      <View style={styles.group}>
        <SectionHeader title="Weekdays vs weekends" />
        <Card>
          <View style={styles.compare}>
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                Mon to Fri, per day
              </Text>
              <Text variant="title" tabular>
                {money(ww.weekdayAvgMinor)}
              </Text>
            </View>
            <View style={styles.flex}>
              <Text variant="caption" tone="muted">
                Sat and Sun, per day
              </Text>
              <Text variant="title" tabular color={ratio !== null && ratio >= 1.5 ? t.warning : undefined}>
                {money(ww.weekendAvgMinor)}
              </Text>
            </View>
          </View>
          {ww.weekdayTotalMinor + ww.weekendTotalMinor > 0 ? (
            <Text tabular>
              {ratio !== null && ratio >= 1.2 ? `A weekend day costs you ${ratio.toFixed(1)} times a weekday. ` : ratio !== null && ratio <= 0.8 ? 'You spend less on weekends than on weekdays. ' : 'Weekends and weekdays cost about the same. '}
              {Math.round(ww.weekendShare * 100)}% of your spending happens on weekends, which are {Math.round(ww.weekendDayShare * 100)}% of the days.
            </Text>
          ) : (
            <Text tone="muted">No spending in the last {WEEKDAY_WINDOW_DAYS / 7} weeks.</Text>
          )}
          <Text variant="caption" tone="muted">
            Last {WEEKDAY_WINDOW_DAYS / 7} weeks. Days with no spending count as zero.
          </Text>
        </Card>
      </View>

      <View style={styles.group}>
        <SectionHeader title="When you spend" />
        <Card>
          {heatmap.includedCount === 0 ? (
            <Text tone="muted">
              {heatmap.excludedCount > 0
                ? `None of your last ${heatmap.excludedCount} expenses has a time recorded. New entries save the time automatically (IST), so this fills in as you log.`
                : 'No expenses in the last 12 weeks.'}
            </Text>
          ) : (
            <>
              <View style={styles.gridHead}>
                <View style={styles.dayLabel} />
                {TIME_BUCKETS.map((b) => (
                  <Text key={b.id} variant="caption" tone="muted" center style={styles.flex} numberOfLines={1}>
                    {b.label}
                  </Text>
                ))}
              </View>
              {WEEKDAYS_MON_FIRST.map((day, weekday) => (
                <View key={day} style={styles.gridRow}>
                  <Text variant="caption" tone="muted" style={styles.dayLabel}>
                    {day}
                  </Text>
                  {TIME_BUCKETS.map((b, bucketIndex) => {
                    const total = heatmap.cells[weekday][bucketIndex];
                    const strength = heatmap.maxMinor > 0 ? total / heatmap.maxMinor : 0;
                    return (
                      <View
                        key={b.id}
                        accessible
                        accessibilityLabel={`${WEEKDAY_FULL[weekday]} ${b.label.toLowerCase()}: ${total > 0 ? money(total) : 'nothing'}`}
                        style={[styles.cell, { backgroundColor: total > 0 ? t.primary : t.surfaceAlt, opacity: total > 0 ? 0.15 + 0.85 * strength : 1 }]}
                      />
                    );
                  })}
                </View>
              ))}
              {heatmap.busiest && (
                <Text tabular>
                  Your busiest slot is {WEEKDAY_FULL[heatmap.busiest.weekday]} {TIME_BUCKETS.find((b) => b.id === heatmap.busiest?.bucket)?.label.toLowerCase()}s, {money(heatmap.busiest.totalMinor)} over the last {HEATMAP_WINDOW_DAYS / 7} weeks.
                </Text>
              )}
              <Text variant="caption" tone="muted">
                Darker means more spent. Morning is 5 to 11, afternoon 11 to 4, evening 4 to 9, night 9 to 5 (IST).
                {heatmap.excludedCount > 0 ? ` ${heatmap.excludedCount} older ${heatmap.excludedCount === 1 ? 'entry has' : 'entries have'} no time recorded and ${heatmap.excludedCount === 1 ? 'is' : 'are'} left out.` : ''}
              </Text>
            </>
          )}
        </Card>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  compare: { flexDirection: 'row', gap: space.lg },
  gridHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  dayLabel: { width: 34 },
  cell: { flex: 1, height: 30, borderRadius: radius.sm },
});
