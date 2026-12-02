/**
 * Activity's calendar: the month as a grid with money in (green) and out (red) on each day, then
 * summary cards (money in, money out, net) for the chosen day, its week or the whole month, and the
 * chosen day's transactions.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { TransactionRow } from '@/components/finance';
import { searchTransactions } from '@/db/repository';
import { addDays, formatDay, todayIso, type IsoDate } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import type { Account, Category, Transaction } from '@/domain/types';
import { useFormatMoney, usePrivacy } from '@/features/privacy/privacy';
import { useLiveQuery } from '@/lib/use-live-query';

import { calendarCells, totalsOf, weekStart, type Totals } from './calendar-math';
import { Card, Divider, Segmented, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Short amounts for the grid: ₹840, ₹1.2k, ₹45k, ₹1.5L. */
function compact(minor: number): string {
  const r = minor / 100;
  if (r >= 100000) return `${(r / 100000).toFixed(r >= 1000000 ? 0 : 1).replace(/\.0$/, '')}L`;
  if (r >= 1000) return `${(r / 1000).toFixed(r >= 10000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return String(Math.round(r));
}

type Span = 'day' | 'week' | 'month';

export function CalendarView({
  range,
  transactions,
  categories,
  accounts,
  currency,
  monthLabel,
}: {
  range: { start: IsoDate; end: IsoDate };
  transactions: readonly Transaction[];
  categories: ReadonlyMap<string, Category>;
  accounts: ReadonlyMap<string, Account>;
  currency: CurrencyCode;
  monthLabel: string;
}) {
  const t = useTheme();
  const money = useFormatMoney();
  const { hidden } = usePrivacy();
  const today = todayIso();
  const initial = today >= range.start && today <= range.end ? today : range.start;
  const [picked, setPicked] = useState<IsoDate | null>(null);
  const selected = picked && picked >= range.start && picked <= range.end ? picked : initial;
  const [span, setSpan] = useState<Span>('day');

  const byDay = new Map<IsoDate, Transaction[]>();
  for (const tx of transactions) byDay.set(tx.occurredOn, [...(byDay.get(tx.occurredOn) ?? []), tx]);

  // The week can reach outside the month shown, so it is loaded on its own.
  const wStart = weekStart(selected);
  const { data: week } = useLiveQuery(async (db) => totalsOf(await searchTransactions(db, { start: wStart, end: addDays(wStart, 6) })), [wStart]);

  const dayTx = byDay.get(selected) ?? [];
  const totals: Totals | undefined = span === 'day' ? totalsOf(dayTx) : span === 'week' ? week : totalsOf(transactions);
  const spanLabel = span === 'day' ? (selected === today ? 'Today' : formatDay(selected)) : span === 'week' ? `Week of ${formatDay(wStart)}` : monthLabel;

  return (
    <View style={styles.wrap}>
      <Card padded={false} style={styles.calendar}>
        <View style={styles.weekRow}>
          {WEEKDAYS.map((d) => (
            <Text key={d} variant="caption" tone="subtle" center style={styles.cell}>
              {d}
            </Text>
          ))}
        </View>
        <View style={styles.grid}>
          {calendarCells(range.start, range.end).map((day, i) => {
            if (!day) return <View key={`blank-${i}`} style={styles.cell} />;
            const { inMinor, outMinor } = totalsOf(byDay.get(day) ?? []);
            const isSelected = day === selected;
            return (
              <Pressable
                key={day}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${formatDay(day)}${outMinor ? `, spent ${money(outMinor, currency)}` : ''}${inMinor ? `, received ${money(inMinor, currency)}` : ''}`}
                onPress={() => {
                  setPicked(day);
                  setSpan('day');
                }}
                style={[
                  styles.cell,
                  styles.day,
                  { borderColor: isSelected ? t.primary : 'transparent', backgroundColor: isSelected ? t.primarySoft : 'transparent' },
                ]}>
                <Text variant="caption" tone={day === today ? 'primary' : undefined} style={day === today ? styles.bold : undefined}>
                  {Number(day.slice(8))}
                </Text>
                {!hidden && outMinor > 0 && (
                  <Text style={[styles.amount, { color: t.expense }]} numberOfLines={1}>
                    −{compact(outMinor)}
                  </Text>
                )}
                {!hidden && inMinor > 0 && (
                  <Text style={[styles.amount, { color: t.income }]} numberOfLines={1}>
                    +{compact(inMinor)}
                  </Text>
                )}
                {hidden && (outMinor > 0 || inMinor > 0) && <View style={[styles.dot, { backgroundColor: outMinor > inMinor ? t.expense : t.income }]} />}
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Segmented
        options={[
          { value: 'day', label: 'Day' },
          { value: 'week', label: 'Week' },
          { value: 'month', label: 'Month' },
        ]}
        value={span}
        onChange={setSpan}
      />
      <Text variant="label" tone="muted">
        {spanLabel}
      </Text>
      <View style={styles.cards}>
        <SummaryCard label="Money in" sub="Credits" value={totals ? money(totals.inMinor, currency) : '…'} color={t.income} />
        <SummaryCard label="Money out" sub="Debits" value={totals ? money(totals.outMinor, currency) : '…'} color={t.expense} />
        <SummaryCard
          label="Net"
          sub={`${totals?.count ?? 0} ${totals?.count === 1 ? 'entry' : 'entries'}`}
          value={totals ? `${totals.inMinor - totals.outMinor < 0 ? '−' : '+'}${money(Math.abs(totals.inMinor - totals.outMinor), currency)}` : '…'}
          color={totals && totals.inMinor - totals.outMinor < 0 ? t.expense : t.income}
        />
      </View>

      <Text variant="overline" tone="muted">
        {selected === today ? 'Today' : formatDay(selected)}
      </Text>
      {dayTx.length === 0 ? (
        <Text variant="caption" tone="muted">
          Nothing recorded on this day.
        </Text>
      ) : (
        <Card padded={false} style={styles.list}>
          {dayTx.map((tx, i) => (
            <View key={tx.id}>
              {i > 0 && <Divider inset={52} />}
              <TransactionRow
                transaction={tx}
                categories={categories}
                accounts={accounts}
                currency={currency}
                onPress={() => router.push({ pathname: '/transaction', params: { id: tx.id } })}
              />
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

function SummaryCard({ label, sub, value, color }: { label: string; sub: string; value: string; color: string }) {
  const t = useTheme();
  return (
    <View style={[styles.summary, { backgroundColor: t.surface, borderColor: t.border }]}>
      <View style={[styles.stripe, { backgroundColor: color }]} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="bodyStrong" color={color} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption" tone="subtle" numberOfLines={1}>
        {sub}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  calendar: { padding: space.sm },
  weekRow: { flexDirection: 'row' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%` },
  day: { minHeight: 54, alignItems: 'center', paddingVertical: 4, borderRadius: radius.sm, borderWidth: 1.5 },
  bold: { fontWeight: '700' },
  amount: { fontSize: 10, lineHeight: 13 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 4 },
  cards: { flexDirection: 'row', gap: space.sm },
  summary: { flex: 1, borderRadius: radius.md, borderWidth: 1, padding: space.md, gap: 2, overflow: 'hidden' },
  stripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
  list: { paddingHorizontal: space.lg },
});
