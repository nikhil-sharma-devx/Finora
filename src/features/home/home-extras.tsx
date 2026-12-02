/** Home sections added with the salary-day month and auto-capture: the salary plan and payments to confirm. */
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { listGoals, loanInstalmentAmounts, upcomingOccurrences } from '@/db/planning-repository';
import { getMonthSummary } from '@/db/repository';
import { goalMonthlyNeedMinor } from '@/domain/affordability';
import { daysBetween } from '@/domain/credit-card';
import { currentPeriod, periodRange, todayIso } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import { salaryPlan } from '@/domain/salary-plan';
import { countPendingCaptures } from '@/features/capture/captures-repository';
import { loadMonthlyPicture } from '@/features/insights/monthly-picture';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, IconBadge, ListRow, ProgressBar, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

export function CapturesBanner() {
  const t = useTheme();
  const { data } = useLiveQuery((db) => countPendingCaptures(db), []);
  if (!data) return null;
  return (
    <Card padded={false}>
      <ListRow
        left={<IconBadge icon="bell" color={t.primary} size={36} />}
        title={`${data} ${data === 1 ? 'payment' : 'payments'} to confirm`}
        subtitle="Captured from your bank and UPI notifications"
        chevron
        onPress={() => router.push('/capture-inbox')}
      />
    </Card>
  );
}

export function SalaryPlanCard({ currency }: { currency: CurrencyCode }) {
  const t = useTheme();
  const money = useFormatMoney();
  const { data } = useLiveQuery(async (db) => {
    const today = todayIso();
    const period = currentPeriod();
    const { end } = periodRange(period);
    const [monthly, summary, goals, amountFor] = await Promise.all([
      loadMonthlyPicture(db, today),
      getMonthSummary(db, period),
      listGoals(db),
      loanInstalmentAmounts(db, today),
    ]);
    const fixedStillDue = upcomingOccurrences(
      monthly.rules.filter((r) => r.kind === 'expense'),
      today,
      end,
      amountFor,
    )
      // Overdue reminders are still unpaid, so they still count as due.
      .filter((u) => u.date >= today || (u.rule.mode === 'remind' && u.overdue))
      .reduce((sum, u) => sum + u.amountMinor, 0);
    return salaryPlan({
      incomeMinor: Math.max(monthly.incomeMinor, summary.incomeMinor),
      fixedMinor: monthly.fixedCostsMinor,
      fixedStillDueMinor: Math.min(fixedStillDue, monthly.fixedCostsMinor),
      goalsMinor: goals.reduce((sum, g) => sum + goalMonthlyNeedMinor(g, today), 0),
      spentMinor: summary.expenseMinor,
      daysLeft: daysBetween(today, end) + 1,
    });
  }, []);

  if (data === undefined) return null;
  if (data === null) {
    return (
      <>
        <SectionHeader title="Salary plan" />
        <Card padded={false}>
          <ListRow
            left={<IconBadge icon="hand-coins" color={t.primary} size={36} />}
            title="Plan your month from your salary"
            subtitle="Add your salary as a recurring income to see what’s free to spend after fixed costs"
            chevron
            onPress={() => router.push('/recurring-form')}
          />
        </Card>
      </>
    );
  }

  const used = data.freeMinor > 0 ? data.flexibleSpentMinor / data.freeMinor : 1;
  const over = data.leftMinor < 0;
  return (
    <>
      <SectionHeader title="Salary plan" />
      <Card>
        <View style={styles.rows}>
          <Line label="Income" value={money(data.incomeMinor, currency)} />
          <Line label={`Fixed costs (${Math.round(data.fixedShare * 100)}%)`} value={`−${money(data.fixedMinor, currency)}`} />
          {data.goalsMinor > 0 && <Line label="Goals" value={`−${money(data.goalsMinor, currency)}`} />}
          <Line label="Free to spend" value={money(data.freeMinor, currency)} strong />
        </View>
        <ProgressBar value={Math.min(Math.max(used, 0), 1)} color={over ? t.expense : used > 0.85 ? t.warning : t.primary} />
        <Text variant="caption" tone={over ? undefined : 'muted'} color={over ? t.expense : undefined} tabular>
          {over
            ? `${money(-data.leftMinor, currency)} over your free money this month`
            : `${money(data.leftMinor, currency)} left · about ${money(data.perDayMinor, currency)} a day`}
        </Text>
        {data.fixedShare > 0.5 && (
          <Text variant="caption" color={t.warning}>
            Fixed costs take over half your income. Avoid new EMIs until one finishes.
          </Text>
        )}
      </Card>
    </>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text variant={strong ? 'label' : 'caption'} tone={strong ? undefined : 'muted'} style={styles.flex}>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'label'} tabular>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rows: { gap: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
