import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { calendarCells, type CashEvent, type CashFlowDay } from '@/domain/cash-flow';
import { currentMonth, formatDay, formatMonth, shiftMonth } from '@/domain/dates';
import { signed, useCompactMoney } from '@/features/insights/format';
import { Columns, ScreenTitle } from '@/features/insights/ui';
import { useCashFlow } from '@/features/insights/use-cash-flow';
import { useFormatMoney } from '@/features/privacy/privacy';
import { withPro } from '@/features/pro/pro-lock';
import { useSettings } from '@/features/settings/settings-context';
import type { IconName } from '@/ui/icon';
import { Card, Divider, EmptyState, IconBadge, IconButton, ListRow, Pill, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const BALANCE_HEIGHT = 64;

const KIND_ICON: Record<CashEvent['kind'], IconName> = {
  income: 'arrow-down-left',
  expense: 'arrow-up-right',
  emi: 'landmark',
  card_due: 'credit-card',
  transfer: 'arrow-left-right',
};

function CashFlowScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const compact = useCompactMoney();
  const money = (minor: number) => format(minor, currency);
  const [month, setMonth] = useState(currentMonth);
  const [selected, setSelected] = useState<string | null>(null);
  const { data, error } = useCashFlow(month);

  const flow = data?.flow;
  const cells = useMemo(() => (flow ? calendarCells(flow.days) : []), [flow]);
  const selectedDay = flow?.days.find((d) => d.date === selected) ?? flow?.days.find((d) => d.isToday) ?? flow?.days[0];
  const balances = flow?.days.map((d) => d.balanceMinor) ?? [];
  const min = Math.min(0, ...balances);
  const max = Math.max(1, ...balances);
  const balanceLabel = data?.hasLiquidAccounts ? 'Balance' : 'Net flow';

  const header = (
    <View style={styles.monthRow}>
      <IconButton icon="chevron-left" label="Previous month" onPress={() => { setMonth(shiftMonth(month, -1)); setSelected(null); }} />
      <View style={styles.center}>
        <Text variant="title">{formatMonth(month)}</Text>
        {month !== currentMonth() && (
          <Pressable accessibilityRole="button" onPress={() => { setMonth(currentMonth()); setSelected(null); }} hitSlop={8}>
            <Text variant="label" tone="primary">
              Back to this month
            </Text>
          </Pressable>
        )}
      </View>
      <IconButton icon="chevron-right" label="Next month" onPress={() => { setMonth(shiftMonth(month, 1)); setSelected(null); }} />
    </View>
  );

  if (error) {
    return (
      <Screen edges={[]}>
        <ScreenTitle title="Cash flow" />
        <Card>
          <Text tone="expense">Could not load cash flow: {error.message}</Text>
        </Card>
      </Screen>
    );
  }

  const summary = flow && (
    <Card>
      <View style={styles.summaryTop}>
        <View style={styles.flex}>
          <Text variant="caption" tone="muted">
            {balanceLabel} at month end{flow.days.at(-1)!.date >= (data?.today ?? '') ? ' (expected)' : ''}
          </Text>
          <Text variant="title" tabular tone={flow.closingBalanceMinor < 0 ? 'expense' : undefined}>
            {signed(money, flow.closingBalanceMinor)}
          </Text>
        </View>
        {flow.firstNegative ? <Pill label="Shortfall ahead" tone="danger" /> : flow.lowest && flow.lowest.balanceMinor < flow.openingBalanceMinor * 0.1 ? <Pill label="Runs low" tone="warning" /> : null}
      </View>
      <View style={styles.flowRow}>
        <View style={styles.flex}>
          <Text variant="caption" tone="muted">
            Money in
          </Text>
          <Text variant="bodyStrong" tone="income" tabular>
            +{money(flow.inflowMinor)}
          </Text>
        </View>
        <View style={styles.flex}>
          <Text variant="caption" tone="muted">
            Money out
          </Text>
          <Text variant="bodyStrong" tabular>
            −{money(flow.outflowMinor)}
          </Text>
        </View>
        <View style={styles.flex}>
          <Text variant="caption" tone="muted">
            Lowest
          </Text>
          <Text variant="bodyStrong" tabular tone={flow.lowest && flow.lowest.balanceMinor < 0 ? 'expense' : undefined}>
            {flow.lowest ? signed(money, flow.lowest.balanceMinor) : '—'}
          </Text>
        </View>
      </View>

      {/* Running balance: one bar per day, solid for the past, lighter for what is expected. */}
      <View style={styles.balanceChart} accessibilityLabel={`${balanceLabel} through ${formatMonth(month)}`}>
        {flow.days.map((d) => {
          const zero = ((0 - min) / (max - min)) * BALANCE_HEIGHT;
          const top = ((d.balanceMinor - min) / (max - min)) * BALANCE_HEIGHT;
          const height = Math.max(Math.abs(top - zero), 2);
          const negative = d.balanceMinor < 0;
          return (
            <Pressable key={d.date} onPress={() => setSelected(d.date)} style={styles.balanceColumn} accessibilityLabel={`${formatDay(d.date)}: ${signed(money, d.balanceMinor)}`}>
              <View
                style={{
                  position: 'absolute',
                  bottom: negative ? zero - height : zero,
                  left: 0,
                  right: 0,
                  height,
                  borderRadius: 2,
                  backgroundColor: negative ? t.expense : t.primary,
                  opacity: d.isPast ? 0.95 : 0.45,
                  borderWidth: d.date === selectedDay?.date ? 1 : 0,
                  borderColor: t.text,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={[styles.dot, { backgroundColor: t.primary }]} />
        <Text variant="caption" tone="muted">
          Recorded
        </Text>
        <View style={[styles.dot, { backgroundColor: t.primary, opacity: 0.45, marginLeft: space.md }]} />
        <Text variant="caption" tone="muted">
          Expected
        </Text>
        {flow.days.some((d) => !d.isPast && d.events.some((e) => e.estimate)) && (
          <Text variant="caption" tone="muted" style={{ marginLeft: space.md }}>
            ≈ Estimated card bill
          </Text>
        )}
      </View>
      {flow.firstNegative && (
        <Text variant="caption" tone="expense">
          Your {balanceLabel.toLowerCase()} may drop below zero on {formatDay(flow.firstNegative)}. Move money in or shift a payment.
        </Text>
      )}
      {!data?.hasLiquidAccounts && (
        <Text variant="caption" tone="subtle">
          Add your bank and cash accounts to see a real balance. Until then this shows money in minus money out.
        </Text>
      )}
    </Card>
  );

  const grid = flow && (
    <Card>
      <View style={styles.weekRow}>
        {WEEKDAYS.map((w, i) => (
          <Text key={i} variant="caption" tone="subtle" center style={styles.cell}>
            {w}
          </Text>
        ))}
      </View>
      <View style={styles.grid}>
        {cells.map((day, i) =>
          day ? (
            <DayCell key={day.date} day={day} selected={day.date === selectedDay?.date} onPress={() => setSelected(day.date)} compact={(m) => compact(m, currency)} />
          ) : (
            <View key={`pad-${i}`} style={styles.cell} />
          ),
        )}
      </View>
    </Card>
  );

  const detail = selectedDay && (
    <>
      <SectionHeader title={formatDay(selectedDay.date)} />
      <Card padded={false} style={styles.listCard}>
        <ListRow
          title={`${balanceLabel} at day end`}
          subtitle={selectedDay.isPast ? 'Recorded' : selectedDay.isToday ? 'Today, including what is due' : 'Expected'}
          right={
            <Text variant="bodyStrong" tabular tone={selectedDay.balanceMinor < 0 ? 'expense' : undefined}>
              {signed(money, selectedDay.balanceMinor)}
            </Text>
          }
        />
        {selectedDay.events.length === 0 ? (
          <>
            <Divider />
            <Text variant="caption" tone="muted" style={styles.empty}>
              Nothing {selectedDay.isPast ? 'came in or went out' : 'expected'} on this day.
            </Text>
          </>
        ) : (
          selectedDay.events.map((e) => {
            const category = e.categoryId ? data?.categories.get(e.categoryId) : undefined;
            const tags = [e.projected ? (e.estimate ? 'Estimated' : 'Expected') : 'Recorded', e.overdue ? 'Overdue' : null, e.kind === 'emi' ? 'EMI' : e.kind === 'card_due' ? 'Card bill' : null].filter(Boolean);
            return (
              <View key={e.id}>
                <Divider inset={52} />
                <ListRow
                  left={category && e.kind !== 'emi' ? <CategoryBadge category={category} /> : <IconBadge icon={KIND_ICON[e.kind]} color={e.direction === 'in' ? t.income : e.kind === 'card_due' ? t.warning : t.primary} />}
                  title={e.label}
                  subtitle={tags.join(' · ')}
                  onPress={e.id.startsWith('tx:') ? () => router.push({ pathname: '/transaction', params: { id: e.id.slice(3) } }) : undefined}
                  right={
                    <Text variant="bodyStrong" tabular tone={e.direction === 'in' ? 'income' : e.estimate ? 'muted' : undefined}>
                      {e.direction === 'in' ? '+' : e.estimate ? '≈ −' : '−'}
                      {money(e.amountMinor)}
                    </Text>
                  }
                />
                {e.breakdown && e.breakdown.length > 0 && (
                  <View style={[styles.breakdown, { borderLeftColor: t.warning }]} accessibilityLabel={`What makes up ${e.label}`}>
                    {e.breakdown.map((p, i) => (
                      <View key={`${p.label}-${i}`} style={styles.breakdownRow}>
                        <Text variant="caption" tone="muted" style={styles.flex} numberOfLines={2}>
                          {p.label}
                          {p.estimate ? ' (estimated)' : ' (recurring)'}
                        </Text>
                        <Text variant="caption" tone={p.estimate ? 'muted' : 'default'} tabular>
                          {p.amountMinor < 0 ? '+' : p.estimate ? '≈ ' : ''}
                          {money(Math.abs(p.amountMinor))}
                        </Text>
                      </View>
                    ))}
                    {e.basis && (
                      <Text variant="caption" tone="subtle">
                        {e.basis}
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })
        )}
      </Card>
    </>
  );

  return (
    <Screen edges={[]}>
      <ScreenTitle title="Cash flow" />
      {header}
      {!flow ? (
        <>
          <Skeleton height={180} radius={radius.lg} />
          <Skeleton height={320} radius={radius.lg} />
        </>
      ) : flow.days.every((d) => d.events.length === 0) && flow.openingBalanceMinor === 0 ? (
        <Card>
          <EmptyState
            icon="calendar"
            title="Nothing to show yet"
            message="Add recurring income and bills, loans or card billing days, and your expected cash flow appears here day by day."
            action="Add a recurring item"
            onAction={() => router.push('/recurring-form')}
          />
        </Card>
      ) : (
        <Columns
          left={
            <>
              {summary}
              {grid}
            </>
          }
          right={detail}
        />
      )}
    </Screen>
  );
}

function DayCell({ day, selected, onPress, compact }: { day: CashFlowDay; selected: boolean; onPress: () => void; compact: (minor: number) => string }) {
  const t = useTheme();
  const projected = day.events.some((e) => e.projected);
  // Days whose money out includes a guessed card bill are marked "≈" so they read differently from known amounts.
  const estimated = !day.isPast && day.events.some((e) => e.estimate && e.direction === 'out');
  const label = `${formatDay(day.date)}${day.inflowMinor ? `, in ${compact(day.inflowMinor)}` : ''}${day.outflowMinor ? `, out ${estimated ? 'about ' : ''}${compact(day.outflowMinor)}${estimated ? ', includes an estimated card bill' : ''}` : ''}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cell,
        styles.dayCell,
        {
          backgroundColor: selected ? t.primarySoft : day.balanceMinor < 0 && !day.isPast ? t.expenseSoft : 'transparent',
          borderColor: day.isToday ? t.primary : 'transparent',
        },
        pressed && { opacity: 0.7 },
      ]}>
      <Text variant="label" tone={day.isPast ? 'muted' : 'default'} tabular>
        {Number(day.date.slice(8))}
      </Text>
      {day.inflowMinor > 0 && (
        <Text style={styles.cellAmount} tone="income" tabular numberOfLines={1}>
          +{compact(day.inflowMinor)}
        </Text>
      )}
      {day.outflowMinor > 0 && (
        <Text style={[styles.cellAmount, estimated && styles.estimated]} tone={projected && !day.isPast ? 'warning' : 'muted'} tabular numberOfLines={1}>
          {estimated ? '≈−' : '−'}
          {compact(day.outflowMinor)}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', gap: 2 },
  monthRow: { flexDirection: 'row', alignItems: 'center' },
  summaryTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  flowRow: { flexDirection: 'row', gap: space.md },
  balanceChart: { flexDirection: 'row', height: BALANCE_HEIGHT, gap: 1, marginTop: space.xs },
  balanceColumn: { flex: 1, height: BALANCE_HEIGHT },
  legend: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  weekRow: { flexDirection: 'row' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 },
  cell: { width: `${100 / 7}%` },
  dayCell: { minHeight: 58, alignItems: 'center', paddingVertical: 4, borderRadius: radius.sm, borderWidth: 1.5, gap: 1 },
  cellAmount: { fontSize: 10, lineHeight: 13 },
  listCard: { paddingHorizontal: space.lg, gap: 0 },
  empty: { paddingVertical: space.md },
  estimated: { fontStyle: 'italic' },
  breakdown: { marginLeft: 52, marginBottom: space.sm, paddingLeft: space.sm, borderLeftWidth: 2, gap: 2 },
  breakdownRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});

export default withPro(CashFlowScreen, 'Cash-flow calendar');
