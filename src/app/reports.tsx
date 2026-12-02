import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { getAllMonthTotals, getCategoryBuckets, getCategoryTotals, getMonthlyCategorySpend, listDataYears } from '@/db/insights-repository';
import { listTaggedTransactions, moneyHistory } from '@/db/planning-repository';
import { getYearByCategory, getYearByMonth, listCategories, type MonthTotals } from '@/db/repository';
import { BUCKET_TARGET, bucketSplit } from '@/domain/buckets';
import { daysBetween } from '@/domain/credit-card';
import { currentPeriod, periodRange, MONTH_NAMES, shiftMonth, todayIso } from '@/domain/dates';
import { extractTags, TAX_TAGS } from '@/domain/merchant';
import { categoryTrends } from '@/domain/trends';
import { BucketCard } from '@/features/insights/bucket-card';
import { signed } from '@/features/insights/format';
import { Columns, Sparkbars } from '@/features/insights/ui';
import { useFormatMoney } from '@/features/privacy/privacy';
import { ProLock } from '@/features/pro/pro-lock';
import { useIsPro } from '@/features/pro/use-is-pro';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Donut } from '@/ui/donut';
import { Card, Chip, Divider, EmptyState, ListRow, Money, Pill, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const CHART_HEIGHT = 150;
const TREND_MONTHS = 6;
const TREND_HISTORY = 3;
const TREND_ROWS = 8;

type Range = { kind: 'year'; year: number } | { kind: 'all' };

export default function ReportsScreen() {
  const t = useTheme();
  const isPro = useIsPro();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const thisYear = new Date().getFullYear();
  const [range, setRange] = useState<Range>({ kind: 'year', year: thisYear });
  const rangeKey = range.kind === 'all' ? 'all' : String(range.year);

  const { data } = useLiveQuery(async (db) => {
    const now = currentPeriod();
    const span = range.kind === 'year' ? { start: `${range.year}-01-01`, end: `${range.year}-12-31` } : { start: '0000-01-01', end: '9999-12-31' };
    const [years, months, byCategory, categories, history, tagged, overrides, monthly] = await Promise.all([
      listDataYears(db),
      range.kind === 'year' ? getYearByMonth(db, range.year) : getAllMonthTotals(db),
      range.kind === 'year' ? getYearByCategory(db, range.year) : getCategoryTotals(db),
      listCategories(db, { includeArchived: true }),
      moneyHistory(db, now, 12),
      listTaggedTransactions(db, span.start, span.end),
      getCategoryBuckets(db),
      getMonthlyCategorySpend(db, shiftMonth(now, -(TREND_MONTHS - 1)), now),
    ]);
    // Total per #tag, counting spending (transfers excluded).
    const tagTotals = new Map<string, number>();
    for (const tx of tagged) {
      if (tx.kind !== 'expense') continue;
      for (const tag of extractTags(tx.note)) tagTotals.set(tag, (tagTotals.get(tag) ?? 0) + tx.amountMinor);
    }
    const tags = [...tagTotals.entries()].sort((a, b) => b[1] - a[1]);

    // Category trends: this month so far against the previous 3 months, pro-rated.
    const today = todayIso();
    const trendMonths = Array.from({ length: TREND_MONTHS }, (_, i) => shiftMonth(now, -(TREND_MONTHS - 1 - i)));
    const trends = categoryTrends({
      current: monthly.get(now) ?? [],
      history: Array.from({ length: TREND_HISTORY }, (_, i) => monthly.get(shiftMonth(now, -(i + 1))) ?? []),
      progress: (daysBetween(periodRange(now).start, today) + 1) / (daysBetween(periodRange(now).start, periodRange(now).end) + 1),
    })
      .filter((tr) => tr.currentMinor > 0 || tr.averageMinor > 0)
      .slice(0, TREND_ROWS)
      .map((tr) => ({ ...tr, sixMonths: trendMonths.map((m) => monthly.get(m)?.find((c) => c.categoryId === tr.categoryId)?.totalMinor ?? 0) }));

    const incomeMinor = months.reduce((s, m) => s + m.incomeMinor, 0);
    return {
      years,
      months,
      byCategory,
      categories: new Map(categories.map((c) => [c.id, c])),
      history,
      tags,
      trends,
      buckets: bucketSplit(byCategory, incomeMinor, overrides),
    };
  }, [rangeKey]);

  if (!isPro) {
    return (
      <Screen edges={[]}>
        <ProLock feature="Yearly reports" />
      </Screen>
    );
  }

  const years = [...new Set([thisYear, ...(data?.years ?? [])])].sort((a, b) => b - a);
  const income = data?.months.reduce((s, m) => s + m.incomeMinor, 0) ?? 0;
  const expense = data?.months.reduce((s, m) => s + m.expenseMinor, 0) ?? 0;
  const activeMonths = data?.months.filter((m) => m.expenseMinor > 0 || m.incomeMinor > 0).length ?? 0;
  const savingsRate = data?.buckets.savingsRate ?? null;
  const biggest = data?.months.reduce<MonthTotals | undefined>((best, m) => (m.expenseMinor > (best?.expenseMinor ?? 0) ? m : best), undefined);
  const label = range.kind === 'all' ? 'all time' : String(range.year);

  const stats: { label: string; value: string; hint?: string; tone?: 'income' | 'expense' | 'warning' }[] = [
    { label: 'Earned', value: money(income), tone: 'income' },
    { label: 'Spent', value: money(expense) },
    {
      label: 'Savings rate',
      value: savingsRate === null ? '—' : `${Math.round(savingsRate * 100)}%`,
      hint: `Target ${Math.round(BUCKET_TARGET.savings * 100)}%+`,
      tone: savingsRate === null ? undefined : savingsRate < 0 ? 'expense' : savingsRate < BUCKET_TARGET.savings ? 'warning' : 'income',
    },
    { label: 'Average month', value: activeMonths ? money(Math.round(expense / activeMonths)) : '—', hint: `${activeMonths} active month${activeMonths === 1 ? '' : 's'}` },
  ];

  const picker = (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {years.map((y) => (
        <Chip key={y} label={String(y)} selected={range.kind === 'year' && range.year === y} onPress={() => setRange({ kind: 'year', year: y })} />
      ))}
      <Chip label="All time" icon="history" selected={range.kind === 'all'} onPress={() => setRange({ kind: 'all' })} />
    </ScrollView>
  );

  if (!data) {
    return (
      <Screen edges={[]}>
        {picker}
        <Skeleton height={140} radius={radius.lg} />
        <Skeleton height={220} radius={radius.lg} />
      </Screen>
    );
  }

  if (income === 0 && expense === 0) {
    return (
      <Screen edges={[]}>
        {picker}
        <Card>
          <EmptyState icon="chart-column" title={`Nothing recorded in ${label}`} message="Reports appear once you add or import transactions." />
        </Card>
      </Screen>
    );
  }

  const statCards = (
    <View style={styles.stats}>
      {stats.map((s) => (
        <Card key={s.label} style={styles.stat}>
          <Text variant="caption" tone="muted">
            {s.label}
          </Text>
          <Text variant="headline" tone={s.tone} tabular numberOfLines={1} adjustsFontSizeToFit>
            {s.value}
          </Text>
          {s.hint && (
            <Text variant="caption" tone="subtle">
              {s.hint}
            </Text>
          )}
        </Card>
      ))}
    </View>
  );

  const legend = (
    <View style={styles.legend}>
      <View style={[styles.dot, { backgroundColor: t.income }]} />
      <Text variant="caption" tone="muted">
        Earned
      </Text>
      <View style={[styles.dot, { backgroundColor: t.primary, marginLeft: space.md }]} />
      <Text variant="caption" tone="muted">
        Spent
      </Text>
    </View>
  );

  const yearChart = range.kind === 'year' && (
    <>
      <SectionHeader title="Month by month" />
      <Card>
        {legend}
        <IncomeSpendBars
          columns={data.months.map((m, i) => ({ key: m.month, label: MONTH_NAMES[i].slice(0, 1), a11y: MONTH_NAMES[i], incomeMinor: m.incomeMinor, expenseMinor: m.expenseMinor }))}
          money={money}
        />
        {biggest && biggest.expenseMinor > 0 && (
          <Text variant="caption" tone="muted">
            Highest spending: {MONTH_NAMES[Number(biggest.month.slice(5)) - 1]} ({money(biggest.expenseMinor)})
          </Text>
        )}
      </Card>
    </>
  );

  // All time: totals per year, and every month laid out year by year.
  const byYear = new Map<number, { incomeMinor: number; expenseMinor: number; months: number[] }>();
  if (range.kind === 'all') {
    for (const m of data.months) {
      const y = Number(m.month.slice(0, 4));
      const entry = byYear.get(y) ?? { incomeMinor: 0, expenseMinor: 0, months: Array<number>(12).fill(0) };
      entry.incomeMinor += m.incomeMinor;
      entry.expenseMinor += m.expenseMinor;
      entry.months[Number(m.month.slice(5)) - 1] = m.expenseMinor;
      byYear.set(y, entry);
    }
  }
  const monthPeak = Math.max(1, ...data.months.map((m) => m.expenseMinor));
  const allTimeCharts = range.kind === 'all' && (
    <>
      <SectionHeader title="Year by year" />
      <Card>
        {legend}
        <IncomeSpendBars
          columns={[...byYear.entries()].map(([y, v]) => ({ key: String(y), label: `’${String(y).slice(2)}`, a11y: String(y), incomeMinor: v.incomeMinor, expenseMinor: v.expenseMinor }))}
          money={money}
          onPress={(key) => setRange({ kind: 'year', year: Number(key) })}
        />
        {biggest && biggest.expenseMinor > 0 && (
          <Text variant="caption" tone="muted">
            Highest month ever: {MONTH_NAMES[Number(biggest.month.slice(5)) - 1]} {biggest.month.slice(0, 4)} ({money(biggest.expenseMinor)})
          </Text>
        )}
      </Card>

      <SectionHeader title="Spending, month by month across years" />
      <Card>
        <View style={styles.gridRow}>
          <View style={styles.gridYear} />
          {MONTH_NAMES.map((m) => (
            <Text key={m} variant="caption" tone="subtle" center style={[styles.gridCell, styles.monthLabel]}>
              {m.slice(0, 1)}
            </Text>
          ))}
        </View>
        {[...byYear.entries()].reverse().map(([y, v]) => (
          <Pressable key={y} accessibilityRole="button" accessibilityLabel={`Open ${y}`} onPress={() => setRange({ kind: 'year', year: y })} style={styles.gridRow}>
            <Text variant="label" tabular style={styles.gridYear}>
              {y}
            </Text>
            {v.months.map((value, i) => (
              <View key={i} style={[styles.gridCell, styles.gridBarBox]}>
                <View style={[styles.gridBar, { height: Math.max((value / monthPeak) * 36, value ? 2 : 1), backgroundColor: value ? t.primary : t.border, opacity: value ? 0.35 + 0.65 * (value / monthPeak) : 1 }]} />
              </View>
            ))}
          </Pressable>
        ))}
        <Text variant="caption" tone="subtle">
          Taller, darker bars mean more spending. Tap a year to open it.
        </Text>
      </Card>
    </>
  );

  const netWorthCard = data.history.some((h) => h.amountMinor !== 0) && (
    <>
      <SectionHeader title="Money you have, last 12 months" />
      <Card>
        <Text variant="title" tabular>
          {signed(money, data.history.at(-1)!.amountMinor)}
        </Text>
        {(() => {
          const values = data.history.map((h) => h.amountMinor);
          const min = Math.min(0, ...values);
          const max = Math.max(1, ...values);
          const change = values.at(-1)! - values[0];
          return (
            <>
              <Text variant="caption" tone={change >= 0 ? 'income' : 'expense'}>
                {change >= 0 ? '▲' : '▼'} {money(Math.abs(change))} in 12 months
              </Text>
              <View style={styles.trend}>
                {data.history.map((h) => (
                  <View key={h.month} style={styles.trendColumn}>
                    <View
                      style={[styles.trendBar, { height: Math.max(((h.amountMinor - min) / (max - min)) * 90, 3), backgroundColor: h.amountMinor < 0 ? t.expense : t.primary }]}
                    />
                    <Text variant="caption" tone="subtle" style={styles.monthLabel}>
                      {MONTH_NAMES[Number(h.month.slice(5)) - 1].slice(0, 1)}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          );
        })()}
      </Card>
    </>
  );

  const trendsCard = data.trends.length > 0 && (
    <>
      <SectionHeader title="Category trends" />
      <Card padded={false} style={styles.listCard}>
        {data.trends.map((tr, i) => {
          const category = data.categories.get(tr.categoryId);
          const color = category?.color ?? t.primary;
          const pct = tr.change === null ? null : Math.round(tr.change * 100);
          return (
            <View key={tr.categoryId}>
              {i > 0 && <Divider inset={52} />}
              <ListRow
                left={<CategoryBadge category={category} />}
                title={category?.name ?? 'Uncategorised'}
                subtitle={`${money(tr.currentMinor)} this month · avg ${money(tr.averageMinor)}`}
                onPress={() => router.navigate({ pathname: '/transactions', params: { categoryId: tr.categoryId } })}
                right={
                  <View style={styles.trendRight}>
                    <Sparkbars values={tr.sixMonths} color={color} height={24} />
                    {tr.direction === 'up' ? (
                      <Pill label={`▲ ${pct}%`} tone="warning" />
                    ) : tr.direction === 'down' ? (
                      <Pill label={`▼ ${Math.abs(pct ?? 0)}%`} tone="success" />
                    ) : tr.direction === 'new' ? (
                      <Pill label="New" tone="neutral" />
                    ) : (
                      <Text variant="caption" tone="subtle">
                        Steady
                      </Text>
                    )}
                  </View>
                }
              />
            </View>
          );
        })}
        <Text variant="caption" tone="subtle" style={styles.footnote}>
          This month so far against your {TREND_HISTORY}-month average, scaled to today. Bars show the last {TREND_MONTHS} months. Small amounts are never flagged.
        </Text>
      </Card>
    </>
  );

  const categoryCard = data.byCategory.length > 0 && (
    <>
      <SectionHeader title={`Spending by category, ${label}`} />
      <Card>
        <View style={styles.donutRow}>
          <Donut size={148} slices={data.byCategory.map((c) => ({ value: c.totalMinor, color: data.categories.get(c.categoryId)?.color ?? t.textSubtle }))}>
            <Text variant="caption" tone="muted">
              Spent
            </Text>
            <Text variant="bodyStrong" tabular>
              {money(expense)}
            </Text>
          </Donut>
        </View>
        {data.byCategory.map(({ categoryId, totalMinor, count }, i) => {
          const category = data.categories.get(categoryId);
          return (
            <View key={categoryId}>
              {i > 0 && <Divider inset={52} />}
              <ListRow
                left={<CategoryBadge category={category} />}
                title={category?.name ?? 'Uncategorised'}
                subtitle={`${count} transaction${count === 1 ? '' : 's'} · ${Math.round((totalMinor / expense) * 100)}%`}
                right={<Money minor={totalMinor} currency={currency} />}
                onPress={() => router.navigate({ pathname: '/transactions', params: { categoryId } })}
              />
            </View>
          );
        })}
      </Card>
    </>
  );

  const tagsCard = (
    <>
      <SectionHeader title="Tags & tax" />
      <Card>
        {data.tags.length === 0 ? (
          <Text variant="caption" tone="muted">
            Add #tags to notes to total anything across categories, e.g. #goa-trip or #wedding. For tax, tag deductible payments with #80C (PF,
            PPF, ELSS, life insurance), #80D (health insurance), #80E (education loan interest), #80G (donations) or #24b (home loan
            interest).
          </Text>
        ) : (
          data.tags.map(([tag, total], i) => (
            <View key={tag}>
              {i > 0 && <Divider />}
              <ListRow
                title={`#${tag}`}
                subtitle={TAX_TAGS[tag] ?? null}
                right={<Money minor={total} currency={currency} />}
                onPress={() => router.navigate({ pathname: '/transactions', params: { q: `#${tag}` } })}
              />
            </View>
          ))
        )}
      </Card>
    </>
  );

  return (
    <Screen edges={[]}>
      {picker}
      <Columns
        left={
          <>
            {statCards}
            {yearChart}
            {allTimeCharts}
            {netWorthCard}
          </>
        }
        right={
          <>
            <SectionHeader title={`Needs, wants & savings, ${label}`} />
            <BucketCard split={data.buckets} money={money} />
            {trendsCard}
            {categoryCard}
            {tagsCard}
          </>
        }
      />
    </Screen>
  );
}

/** Paired earned/spent bars, one column per period. */
function IncomeSpendBars({
  columns,
  money,
  onPress,
}: {
  columns: { key: string; label: string; a11y: string; incomeMinor: number; expenseMinor: number }[];
  money: (minor: number) => string;
  onPress?: (key: string) => void;
}) {
  const t = useTheme();
  const peak = Math.max(1, ...columns.flatMap((c) => [c.incomeMinor, c.expenseMinor]));
  return (
    <View style={styles.chart}>
      {columns.map((c) => (
        <Pressable
          key={c.key}
          accessibilityRole="button"
          accessibilityLabel={`${c.a11y}: earned ${money(c.incomeMinor)}, spent ${money(c.expenseMinor)}`}
          onPress={() => (onPress ? onPress(c.key) : router.navigate('/transactions'))}
          style={styles.monthColumn}>
          <View style={styles.bars}>
            <View style={[styles.bar, { height: Math.max((c.incomeMinor / peak) * CHART_HEIGHT, c.incomeMinor ? 3 : 0), backgroundColor: t.income }]} />
            <View style={[styles.bar, { height: Math.max((c.expenseMinor / peak) * CHART_HEIGHT, c.expenseMinor ? 3 : 0), backgroundColor: t.primary }]} />
          </View>
          <Text variant="caption" tone="subtle" style={styles.monthLabel} numberOfLines={1}>
            {c.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { gap: space.sm, paddingRight: space.lg },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  stat: { flexBasis: '46%', flexGrow: 1, gap: space.xs },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  chart: { flexDirection: 'row', alignItems: 'flex-end', height: CHART_HEIGHT + 24 },
  monthColumn: { flex: 1, alignItems: 'center', gap: 6 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: CHART_HEIGHT },
  bar: { width: 7, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  monthLabel: { fontSize: 11 },
  donutRow: { alignItems: 'center', paddingVertical: space.sm },
  trend: { flexDirection: 'row', alignItems: 'flex-end', height: 112, gap: 4 },
  trendColumn: { flex: 1, alignItems: 'center', gap: 4 },
  trendBar: { width: '70%', borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  gridRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  gridYear: { width: 44 },
  gridCell: { flex: 1 },
  gridBarBox: { height: 38, justifyContent: 'flex-end', alignItems: 'center' },
  gridBar: { width: '80%', borderRadius: 2 },
  listCard: { paddingHorizontal: space.lg, gap: 0 },
  trendRight: { alignItems: 'flex-end', gap: 4 },
  footnote: { paddingVertical: space.md },
});
