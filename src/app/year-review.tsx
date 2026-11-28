import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { formatDay, MONTH_NAMES } from '@/domain/dates';
import type { Category } from '@/domain/types';
import { signed } from '@/features/insights/format';
import { Columns, ScreenTitle, Stat } from '@/features/insights/ui';
import { useYearReview } from '@/features/insights/use-year-review';
import { relativeChange, yearReviewText } from '@/features/insights/year-review';
import { useFormatMoney } from '@/features/privacy/privacy';
import { withPro } from '@/features/pro/pro-lock';
import { useSettings } from '@/features/settings/settings-context';
import { Donut } from '@/ui/donut';
import { Icon } from '@/ui/icon';
import { Button, Card, Chip, Divider, EmptyState, ListRow, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { withAppLockPaused } from '@/features/lock/lock-pause';

const CHART_HEIGHT = 120;

function YearReviewScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const params = useLocalSearchParams<{ year?: string }>();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(() => Number(params.year) || thisYear);
  const { data, error } = useYearReview(year);

  const review = data?.review;
  const cats = data?.categories ?? new Map<string, Category>();
  const categoryName = (id: string) => cats.get(id)?.name ?? 'Uncategorised';
  const years = [...new Set([thisYear, ...(data?.years ?? [])])].sort((a, b) => b - a);

  async function share() {
    if (!review) return;
    try {
      await withAppLockPaused(() => Share.share({ message: yearReviewText(review, money, categoryName), title: `My ${review.year} in money` }));
    } catch (e) {
      Alert.alert('Could not share', e instanceof Error ? e.message : String(e));
    }
  }

  const yearPicker = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {years.map((y) => (
        <Chip key={y} label={String(y)} selected={y === year} onPress={() => setYear(y)} />
      ))}
    </ScrollView>
  );

  if (error) {
    return (
      <Screen edges={[]}>
        <ScreenTitle title="Year in review" />
        <Card>
          <Text tone="expense">Could not load your year: {error.message}</Text>
        </Card>
      </Screen>
    );
  }

  if (!review) {
    return (
      <Screen edges={[]}>
        <ScreenTitle title="Year in review" />
        {yearPicker}
        <Skeleton height={200} radius={radius.xl} />
        <Skeleton height={240} radius={radius.lg} />
      </Screen>
    );
  }

  if (review.transactionCount === 0) {
    return (
      <Screen edges={[]}>
        <ScreenTitle title="Year in review" />
        {yearPicker}
        <Card>
          <EmptyState icon="sparkles" title={`Nothing recorded in ${year}`} message="Your year in review appears once you add or import transactions." />
        </Card>
      </Screen>
    );
  }

  const prev = review.previous;
  const spendChange = prev ? relativeChange(review.expenseMinor, prev.expenseMinor) : null;
  const incomeChange = prev ? relativeChange(review.incomeMinor, prev.incomeMinor) : null;
  const peak = Math.max(1, ...review.months.map((m) => m.expenseMinor));
  const merchantPeak = Math.max(1, ...review.topMerchants.map((m) => m.totalMinor));
  const othersMinor = review.expenseMinor - review.topCategories.reduce((s, c) => s + c.totalMinor, 0);
  const isPartial = year === thisYear;

  const hero = (
    <View style={[styles.hero, { backgroundColor: t.hero }]}>
      <View style={styles.heroHead}>
        <Icon name="sparkles" size={18} color={t.heroText} />
        <Text variant="overline" color={t.heroMuted}>
          {isPartial ? `${year} so far` : `Your ${year}`}
        </Text>
      </View>
      <Text variant="caption" color={t.heroMuted}>
        {review.netMinor >= 0 ? 'You kept' : 'You spent more than you earned by'}
      </Text>
      <Text variant="display" color={t.heroText} tabular numberOfLines={1} adjustsFontSizeToFit>
        {money(Math.abs(review.netMinor))}
      </Text>
      {review.savingsRate !== null && (
        <Text variant="bodyStrong" color={t.heroText}>
          Savings rate {Math.round(review.savingsRate * 100)}%
          {prev?.savingsRate != null ? ` (${Math.round(prev.savingsRate * 100)}% in ${year - 1})` : ''}
        </Text>
      )}
      <View style={[styles.heroDivider, { backgroundColor: t.heroMuted }]} />
      <View style={styles.heroStats}>
        <HeroFigure label="Earned" value={money(review.incomeMinor)} change={incomeChange} />
        <HeroFigure label="Spent" value={money(review.expenseMinor)} change={spendChange} />
      </View>
    </View>
  );

  const stats = (
    <Card>
      <View style={styles.stats}>
        <Stat label="Transactions" value={review.transactionCount.toLocaleString('en-IN')} hint={prev ? `${prev.transactionCount.toLocaleString('en-IN')} in ${year - 1}` : undefined} />
        <Stat label="Average month" value={money(review.averageMonthlySpendMinor)} hint="Spending" />
        <Stat label="No-spend days" value={String(review.noSpendDays)} hint={isPartial ? 'So far' : undefined} />
        <Stat
          label="Longest streak"
          value={review.longestNoSpendStreak ? `${review.longestNoSpendStreak.days} day${review.longestNoSpendStreak.days === 1 ? '' : 's'}` : '—'}
          hint={review.longestNoSpendStreak && review.longestNoSpendStreak.days > 1 ? `From ${formatDay(review.longestNoSpendStreak.start).slice(5)}` : 'Without spending'}
        />
      </View>
    </Card>
  );

  const months = (
    <>
      <SectionHeader title="Month by month" />
      <Card>
        <View style={styles.chart} accessibilityLabel={`Spending by month in ${year}`}>
          {review.months.map((m, i) => {
            const isPeak = review.biggestMonth?.month === m.month;
            return (
              <View key={m.month} style={styles.monthColumn} accessibilityLabel={`${MONTH_NAMES[i]}: ${money(m.expenseMinor)}`}>
                <View
                  style={[
                    styles.bar,
                    { height: Math.max((m.expenseMinor / peak) * CHART_HEIGHT, m.expenseMinor ? 3 : 0), backgroundColor: isPeak ? t.expense : t.primary, opacity: isPeak ? 1 : 0.75 },
                  ]}
                />
                <Text variant="caption" tone={isPeak ? 'expense' : 'subtle'} style={styles.monthLabel}>
                  {MONTH_NAMES[i].slice(0, 1)}
                </Text>
              </View>
            );
          })}
        </View>
        {review.biggestMonth && (
          <Text variant="caption" tone="muted">
            Biggest month: {MONTH_NAMES[Number(review.biggestMonth.month.slice(5)) - 1]}, {money(review.biggestMonth.expenseMinor)} spent.
          </Text>
        )}
      </Card>
    </>
  );

  const categories = review.topCategories.length > 0 && (
    <>
      <SectionHeader title="Where it went" />
      <Card>
        <View style={styles.donutRow}>
          <Donut
            size={140}
            thickness={18}
            slices={[
              ...review.topCategories.map((c) => ({ value: c.totalMinor, color: cats.get(c.categoryId)?.color ?? t.textSubtle })),
              { value: othersMinor, color: t.borderStrong },
            ]}>
            <Text variant="caption" tone="muted">
              Top {review.topCategories.length}
            </Text>
            <Text variant="bodyStrong" tabular>
              {Math.round(((review.expenseMinor - othersMinor) / Math.max(review.expenseMinor, 1)) * 100)}%
            </Text>
          </Donut>
        </View>
        {review.topCategories.map((c, i) => (
          <View key={c.categoryId}>
            {i > 0 && <Divider inset={52} />}
            <ListRow
              left={<CategoryBadge category={cats.get(c.categoryId)} />}
              title={categoryName(c.categoryId)}
              subtitle={`${c.count} transaction${c.count === 1 ? '' : 's'} · ${Math.round(c.share * 100)}%`}
              right={
                <Text variant="bodyStrong" tabular>
                  {money(c.totalMinor)}
                </Text>
              }
            />
          </View>
        ))}
      </Card>
    </>
  );

  const biggestId = review.biggestExpense?.id;
  const biggest = review.biggestExpense && (
    <>
      <SectionHeader title="Biggest single expense" />
      <Card onPress={() => biggestId && router.push({ pathname: '/transaction', params: { id: biggestId } })} accessibilityLabel="Open the biggest expense">
        <ListRow
          left={<CategoryBadge category={review.biggestExpense.categoryId ? cats.get(review.biggestExpense.categoryId) : undefined} />}
          title={review.biggestExpense.note.trim() || categoryName(review.biggestExpense.categoryId ?? '')}
          subtitle={formatDay(review.biggestExpense.occurredOn)}
          right={
            <Text variant="headline" tabular>
              {money(review.biggestExpense.amountMinor)}
            </Text>
          }
        />
      </Card>
    </>
  );

  const merchants = review.topMerchants.length > 0 && (
    <>
      <SectionHeader title="Top merchants" />
      <Card>
        {review.topMerchants.map((m, i) => (
          <View key={m.key} style={styles.merchant}>
            <View style={styles.merchantHead}>
              <Text variant="label" tone="muted" tabular style={styles.rank}>
                {i + 1}
              </Text>
              <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                {m.name}
              </Text>
              <Text variant="bodyStrong" tabular>
                {money(m.totalMinor)}
              </Text>
            </View>
            <View style={[styles.track, { backgroundColor: t.surfaceAlt }]}>
              <View style={[styles.fill, { width: `${(m.totalMinor / merchantPeak) * 100}%`, backgroundColor: t.primary }]} />
            </View>
            <Text variant="caption" tone="subtle">
              {m.count} payment{m.count === 1 ? '' : 's'}
            </Text>
          </View>
        ))}
      </Card>
    </>
  );

  const comparison = prev && (
    <>
      <SectionHeader title={`Compared with ${year - 1}`} />
      <Card>
        <CompareRow label="Earned" now={review.incomeMinor} before={prev.incomeMinor} money={money} goodWhenUp />
        <Divider />
        <CompareRow label="Spent" now={review.expenseMinor} before={prev.expenseMinor} money={money} />
        <Divider />
        <CompareRow label="Kept" now={review.netMinor} before={prev.incomeMinor - prev.expenseMinor} money={money} goodWhenUp />
        {isPartial && (
          <Text variant="caption" tone="subtle">
            {year} is not over yet, so totals will keep growing.
          </Text>
        )}
      </Card>
    </>
  );

  return (
    <Screen edges={[]}>
      <ScreenTitle title="Year in review" />
      {yearPicker}
      <Columns
        left={
          <>
            {hero}
            {stats}
            {months}
            {comparison}
          </>
        }
        right={
          <>
            {categories}
            {biggest}
            {merchants}
          </>
        }
      />
      <Button title="Share my year" icon="send" onPress={share} />
    </Screen>
  );
}

function HeroFigure({ label, value, change }: { label: string; value: string; change: number | null }) {
  const t = useTheme();
  return (
    <View style={styles.flex}>
      <Text variant="caption" color={t.heroMuted}>
        {label}
      </Text>
      <Text variant="bodyStrong" color={t.heroText} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {change !== null && Math.abs(change) >= 0.005 && (
        <Text variant="caption" color={t.heroText}>
          {change > 0 ? '▲' : '▼'} {Math.round(Math.abs(change) * 100)}% vs last year
        </Text>
      )}
    </View>
  );
}

function CompareRow({ label, now, before, money, goodWhenUp }: { label: string; now: number; before: number; money: (minor: number) => string; goodWhenUp?: boolean }) {
  const diff = now - before;
  const good = goodWhenUp ? diff >= 0 : diff <= 0;
  return (
    <View accessible accessibilityLabel={`${label}: ${signed(money, now)}, ${signed(money, before)} before`} style={styles.compare}>
      <Text variant="bodyStrong" style={styles.flex}>
        {label}
      </Text>
      <View style={styles.compareRight}>
        <Text variant="bodyStrong" tabular>
          {signed(money, now)}
        </Text>
        <Text variant="caption" tone={diff === 0 ? 'muted' : good ? 'income' : 'expense'} tabular>
          {diff === 0 ? 'No change' : `${diff > 0 ? '+' : '−'}${money(Math.abs(diff))} vs ${signed(money, before)}`}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chips: { gap: space.sm, paddingRight: space.lg },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.xs },
  heroHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2, marginBottom: space.xs },
  heroDivider: { height: StyleSheet.hairlineWidth, opacity: 0.4, marginVertical: space.md },
  heroStats: { flexDirection: 'row', gap: space.lg },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg, columnGap: space.md },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: CHART_HEIGHT + 22, gap: 4 },
  monthColumn: { flex: 1, alignItems: 'center', gap: 6 },
  bar: { width: '70%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  monthLabel: { fontSize: 11 },
  donutRow: { alignItems: 'center', paddingVertical: space.sm },
  merchant: { gap: space.xs },
  merchantHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  rank: { width: 18 },
  track: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 6, borderRadius: radius.pill },
  compare: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.xs },
  compareRight: { alignItems: 'flex-end', gap: 2 },
});

export default withPro(YearReviewScreen, 'Year in review');
