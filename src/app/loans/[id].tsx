import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { listLoans, setLoanInstalmentAmount } from '@/db/planning-repository';
import { formatDay, monthOf, todayIso } from '@/domain/dates';
import { amortisation } from '@/domain/loans';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, EmptyState, IconButton, Pill, ProgressBar, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';

const UPCOMING = 6;
const UPCOMING_ALL = 600;

export default function LoanDetailScreen() {
  const formatMinor = useFormatMoney();
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const { currency } = useSettings();
  const db = useSQLiteContext();
  const { data, loading } = useLiveQuery(async (db) => (await listLoans(db, todayIso())).find((l) => l.id === id) ?? null, [id]);
  /** The instalment being changed: its number, date and current amount. */
  const [editing, setEditing] = useState<{ number: number; date: string; amountMinor: number } | null>(null);
  const [amountText, setAmountText] = useState('');
  const [showAll, setShowAll] = useState(false);

  async function saveAmount(reset: boolean) {
    if (!editing || !data) return;
    const amount = reset ? null : parseAmountToMinor(amountText);
    if (!reset && (amount === null || amount < 0)) {
      Alert.alert('Enter an amount', 'Type the amount for this month, or use the regular EMI.');
      return;
    }
    try {
      await setLoanInstalmentAmount(db, data.id, editing.number, amount, todayIso());
      setEditing(null);
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  if (loading) {
    return (
      <Screen edges={[]}>
        <Skeleton height={160} radius={radius.xl} />
      </Screen>
    );
  }
  if (!data) {
    return (
      <Screen edges={[]}>
        <EmptyState icon="circle-alert" title="Loan not found" message="It may have been deleted on another device." />
      </Screen>
    );
  }

  const { status } = data;
  const today = todayIso();
  const repaid = (data.principalMinor - status.outstandingPrincipalMinor) / data.principalMinor;
  const overrides = data.emiOverrides ?? {};
  const scheduleAll = amortisation(data).map((row, i) => ({ ...row, number: i + 1 }));
  const upcoming = scheduleAll.slice(status.paidInstallments, status.paidInstallments + (showAll ? UPCOMING_ALL : UPCOMING));
  const remainingCount = status.remainingInstallments;
  // This calendar month's instalment and whether the assumed-on-time schedule has already covered it.
  const thisMonthRows = scheduleAll.filter((r) => monthOf(r.date) === monthOf(today));
  const thisMonth = thisMonthRows[0] ?? null;
  const thisMonthPaid = thisMonth ? status.paidInstallments >= thisMonth.number : false;
  const totalRepaidPct = Math.round(repaid * 100);
  const milestones = [25, 50, 75, 100] as const;
  const milestone = milestones.filter((m) => totalRepaidPct >= m).pop() ?? null;
  const facts: [string, string][] = [
    ['Regular EMI', formatMinor(status.emiMinor, currency)],
    ...(status.nextDueMinor !== null && status.nextDueMinor !== status.emiMinor ? [['Next EMI due', formatMinor(status.nextDueMinor, currency)] as [string, string]] : []),
    ...(status.totalFeeMinor > 0 ? [['Processing fee', formatMinor(status.totalFeeMinor, currency)] as [string, string]] : []),
    ['Interest rate', `${data.annualRateBp / 100}% a year`],
    ['Next EMI', status.nextEmiDate ? formatDay(status.nextEmiDate) : 'Paid off'],
    ['Ends', formatDay(status.endDate)],
    ['Interest paid', formatMinor(status.interestPaidMinor, currency)],
    ['Total interest', formatMinor(status.totalInterestMinor, currency)],
  ];

  return (
    <Screen edges={[]}>
      <Stack.Screen
        options={{
          title: data.name,
          headerRight: () => <IconButton icon="pencil" label="Edit loan" variant="plain" onPress={() => router.push({ pathname: '/loan-form', params: { id: data.id } })} />,
        }}
      />
      <View style={[styles.hero, { backgroundColor: t.hero }]}>
        <Text variant="caption" color={t.heroMuted}>
          Outstanding principal{data.lender ? ` · ${data.lender}` : ''}
        </Text>
        <Text variant="display" color={t.heroText} tabular numberOfLines={1} adjustsFontSizeToFit>
          {formatMinor(status.outstandingPrincipalMinor, currency)}
        </Text>
        <ProgressBar value={repaid} color={t.heroText} />
        <Text variant="caption" color={t.heroMuted} tabular>
          {Math.round(repaid * 100)}% repaid · {status.paidInstallments} of {data.tenureMonths} EMIs · {status.remainingInstallments} left
        </Text>
      </View>

      <Card>
        <View style={styles.facts}>
          {facts.map(([label, value]) => (
            <View key={label} style={styles.fact}>
              <Text variant="caption" tone="muted">
                {label}
              </Text>
              <Text variant="bodyStrong" tabular>
                {value}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      {thisMonth && (
        <Card style={{ backgroundColor: thisMonthPaid ? t.incomeSoft : t.primarySoft, borderColor: thisMonthPaid ? t.income : t.primary }}>
          <Text variant="caption" tone={thisMonthPaid ? 'income' : 'primary'}>
            This month&apos;s EMI
          </Text>
          <View style={styles.monthRow}>
            <Text variant="title" tone={thisMonthPaid ? 'income' : 'primary'} tabular>
              {formatMinor(thisMonth.emiMinor, currency)}
            </Text>
            <Pill label={thisMonthPaid ? 'Paid' : 'Due'} tone={thisMonthPaid ? 'success' : 'warning'} />
          </View>
          <ProgressBar value={thisMonthPaid ? 1 : 0} color={thisMonthPaid ? t.income : t.primary} />
          <Text variant="caption" tone={thisMonthPaid ? 'income' : 'muted'}>
            {thisMonthPaid
              ? `100% paid for ${formatDay(thisMonth.date).slice(0, -5)}. Great going — one more EMI off the list!`
              : `0% paid — EMI falls on ${formatDay(thisMonth.date)}.`}
          </Text>
        </Card>
      )}

      {milestone !== null && (
        <Card style={{ backgroundColor: t.surfaceAlt }}>
          <Text variant="label" tone="primary">
            🎉 {milestone === 100 ? 'Loan fully repaid' : `${milestone}% of this loan is already behind you`}
          </Text>
          <Text variant="caption" tone="muted">
            {milestone === 100
              ? 'Every EMI done. Nothing more to pay here.'
              : `${status.paidInstallments} of ${data.tenureMonths} EMIs done. Keep it up!`}
          </Text>
        </Card>
      )}

      {upcoming.length > 0 && (
        <>
          <SectionHeader title="Next EMIs" />
          <Text variant="caption" tone="muted">
            Tap a month to change its amount, for example when your lender bills a different EMI that month.
          </Text>
          <Card padded={false} style={styles.list}>
            {upcoming.map((row, i) => {
              const changed = overrides[row.number] !== undefined;
              return (
                <View key={row.date}>
                  {i > 0 && <Divider />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`EMI ${row.number} on ${formatDay(row.date)}: ${formatMinor(row.emiMinor, currency)}. Change amount`}
                    onPress={() => {
                      setEditing({ number: row.number, date: row.date, amountMinor: row.emiMinor });
                      setAmountText(minorToPlain(row.emiMinor));
                    }}
                    style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
                    <View style={styles.flex}>
                      <Text variant="label">{formatDay(row.date)}</Text>
                      {changed && <Pill label="Changed" tone="warning" />}
                    </View>
                    <View style={styles.right}>
                      <Text variant="bodyStrong" tabular>
                        {formatMinor(row.emiMinor, currency)}
                      </Text>
                      <Text variant="caption" tone="muted" tabular>
                        {formatMinor(Math.max(row.principalMinor, 0), currency)} principal · {formatMinor(row.interestMinor, currency)} interest
                      </Text>
                    </View>
                  </Pressable>
                </View>
              );
            })}
          </Card>
          {remainingCount > UPCOMING && (
            <Button title={showAll ? 'Show fewer' : `Show all ${remainingCount} remaining`} variant="ghost" size="md" onPress={() => setShowAll(!showAll)} />
          )}
        </>
      )}
      <Text variant="caption" tone="subtle" center>
        Assumes a reducing-balance loan with every EMI paid on time, using the amounts you changed. Prepayments aren&apos;t included.
      </Text>
      <Sheet visible={editing !== null} title={editing ? `EMI on ${formatDay(editing.date)}` : ''} onClose={() => setEditing(null)}>
        <Text variant="caption" tone="muted">
          A different amount changes what is left to pay. A larger one pays the loan off sooner; if it is less, the rest is added to
          the last EMI. Regular EMI: {formatMinor(status.emiMinor, currency)}.
        </Text>
        <TextField label="Amount this month" large prefix={currencySymbol(currency)} value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" autoFocus />
        <Button title="Save amount" onPress={() => void saveAmount(false)} />
        {editing && overrides[editing.number] !== undefined && (
          <Button title="Use the regular EMI" variant="secondary" onPress={() => void saveAmount(true)} />
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hero: { borderRadius: radius.xl, padding: space.xl, gap: space.sm },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  fact: { width: '50%', gap: 2 },
  list: { paddingHorizontal: space.lg, gap: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  right: { alignItems: 'flex-end', gap: 2 },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, justifyContent: 'space-between' },
});
