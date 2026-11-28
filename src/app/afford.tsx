import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AccountSelect, CategoryPicker } from '@/components/finance';
import { availableCreditMinor, isCreditCard } from '@/domain/accounts';
import { assessAffordability, type BudgetImpact, type Reason } from '@/domain/affordability';
import { formatDay, formatMonth, monthOf, todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { describeReason, VERDICT_TEXT } from '@/features/insights/afford-text';
import { signed } from '@/features/insights/format';
import { Columns, ScreenTitle } from '@/features/insights/ui';
import { useAffordData } from '@/features/insights/use-afford-data';
import { useFormatMoney } from '@/features/privacy/privacy';
import { withPro } from '@/features/pro/pro-lock';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { Icon, type IconName } from '@/ui/icon';
import { Card, Divider, IconBadge, ListRow, ProgressBar, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme, type Palette } from '@/ui/theme';

const SEVERITY_ICON: Record<Reason['severity'], IconName> = { bad: 'circle-alert', warn: 'circle-alert', info: 'info', good: 'circle-check' };

function severityColor(t: Palette, severity: Reason['severity']): string {
  return severity === 'bad' ? t.expense : severity === 'warn' ? t.warning : severity === 'info' ? t.textMuted : t.income;
}

function AffordScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIso);
  const { data, error } = useAffordData(date);

  const amountMinor = parseAmountToMinor(amountText);
  const valid = amountMinor !== null && amountMinor > 0;
  const account = data?.accounts.find((a) => a.id === accountId) ?? null;
  const category = data?.categories.find((c) => c.id === categoryId) ?? null;

  const result = useMemo(() => {
    if (!data || !valid) return null;
    const byCategory = data.month.byCategory;
    return assessAffordability({
      amountMinor: amountMinor!,
      date,
      today: data.today,
      categoryId,
      monthSpentMinor: data.month.expenseMinor,
      categorySpentMinor: byCategory.find((c) => c.categoryId === categoryId)?.totalMinor ?? 0,
      overallBudgetMinor: data.budgets.find((b) => b.categoryId === null)?.amountMinor ?? null,
      categoryBudgetMinor: categoryId ? (data.budgets.find((b) => b.categoryId === categoryId)?.amountMinor ?? null) : null,
      liquidBalanceMinor: data.liquidBalanceMinor,
      upcoming: data.upcoming,
      monthIncomeMinor: data.month.incomeMinor,
      goals: data.goals,
      typicalMonthlySpendMinor: data.typicalMonthlySpendMinor,
      account: account
        ? isCreditCard(account)
          ? { type: 'credit_card', balanceMinor: account.balanceMinor, availableCreditMinor: availableCreditMinor(account) }
          : { type: 'liquid', balanceMinor: account.balanceMinor, availableCreditMinor: null }
        : null,
    });
  }, [data, valid, amountMinor, date, categoryId, account]);

  const form = (
    <Card>
      <TextField
        label="How much is it?"
        value={amountText}
        onChangeText={setAmountText}
        placeholder="0"
        prefix={currencySymbol(currency)}
        large
        keyboardType="decimal-pad"
        autoFocus
        accessibilityLabel="Amount"
      />
      {data && (
        <>
          <CategoryPicker label="Category (optional)" categories={data.categories} value={categoryId} onChange={setCategoryId} />
          {data.accounts.length > 0 && (
            <AccountSelect label="Pay from (optional)" accounts={data.accounts} value={accountId} onChange={setAccountId} noneLabel="Not decided" />
          )}
        </>
      )}
      <DateField label="When" value={date} onChange={setDate} quickPicks={false} />
    </Card>
  );

  if (error) {
    return (
      <Screen edges={[]}>
        <ScreenTitle title="Can I afford it?" />
        <Card>
          <Text tone="expense">Could not load your data: {error.message}</Text>
        </Card>
      </Screen>
    );
  }

  const verdictColor = result ? (result.verdict === 'comfortable' ? t.income : result.verdict === 'tight' ? t.warning : t.expense) : t.primary;
  const verdict = result ? VERDICT_TEXT[result.verdict] : null;
  const monthLabel = formatMonth(monthOf(date));

  const analysis = !data ? (
    <Skeleton height={260} radius={radius.lg} />
  ) : !result || !verdict ? (
    <Card>
      <View style={styles.intro}>
        <IconBadge icon="hand-coins" color={t.primary} size={48} />
        <Text variant="headline">Check a purchase before you make it</Text>
        <Text tone="muted">
          Enter an amount and Finora checks it against your budgets, the bills, EMIs and card dues before your next income, your goals and
          your expected month-end balance.
        </Text>
      </View>
    </Card>
  ) : (
    <>
      <View style={[styles.verdict, { backgroundColor: `${verdictColor}1F`, borderColor: verdictColor }]} accessibilityRole="summary">
        <View style={styles.verdictTitle}>
          <Icon name={verdict.icon} size={26} color={verdictColor} />
          <Text variant="title" color={verdictColor}>
            {verdict.title}
          </Text>
        </View>
        <Text>{verdict.summary}</Text>
        <View style={styles.reasons}>
          {result.reasons.map((r) => (
            <View key={r.code} style={styles.reason}>
              <Icon name={SEVERITY_ICON[r.severity]} size={16} color={severityColor(t, r.severity)} />
              <Text variant="caption" style={styles.flex}>
                {describeReason(r, money, category?.name ?? null)}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {(result.overallBudget || result.categoryBudget) && (
        <>
          <SectionHeader title={`Budgets in ${monthLabel}`} />
          <Card>
            {result.overallBudget && <BudgetLine label="Monthly budget" impact={result.overallBudget} money={money} />}
            {result.overallBudget && result.categoryBudget && <Divider />}
            {result.categoryBudget && <BudgetLine label={category?.name ?? 'Category'} impact={result.categoryBudget} money={money} />}
            <Text variant="caption" tone="subtle">
              Includes recurring spending still due this month.
            </Text>
          </Card>
        </>
      )}

      <SectionHeader title={result.nextIncome ? `Until your next income, ${formatDay(result.nextIncome.date)}` : 'Coming up in the next few weeks'} />
      <Card padded={false} style={styles.listCard}>
        {result.nextIncome && (
          <ListRow
            left={<IconBadge icon="arrow-down-left" color={t.income} size={36} />}
            title={result.nextIncome.label}
            subtitle={`Expected ${formatDay(result.nextIncome.date)}`}
            right={
              <Text variant="bodyStrong" tone="income" tabular>
                +{money(result.nextIncome.amountMinor)}
              </Text>
            }
          />
        )}
        {result.obligations.length === 0 ? (
          <Text variant="caption" tone="muted" style={styles.padded}>
            No bills, EMIs or card dues expected before then.
          </Text>
        ) : (
          result.obligations.slice(0, 8).map((o) => (
            <View key={o.id}>
              <Divider inset={48} />
              <ListRow
                left={<IconBadge icon={o.kind === 'emi' ? 'landmark' : o.kind === 'card_due' ? 'credit-card' : 'receipt'} color={o.kind === 'card_due' ? t.warning : t.primary} size={36} />}
                title={o.label}
                subtitle={`${o.overdue ? 'Overdue · ' : ''}${formatDay(o.date)}${o.estimate ? ' · estimate' : ''}`}
                right={
                  <Text variant="bodyStrong" tabular>
                    −{money(o.amountMinor)}
                  </Text>
                }
              />
            </View>
          ))
        )}
        {result.obligations.length > 0 && (
          <>
            <Divider />
            <View style={styles.totalRow}>
              <Text variant="label" tone="muted" style={styles.flex}>
                Total going out
              </Text>
              <Text variant="bodyStrong" tabular>
                {money(result.obligationsMinor)}
              </Text>
            </View>
          </>
        )}
      </Card>

      <SectionHeader title="Your money" />
      <Card>
        <View style={styles.figures}>
          {result.lowestBalanceMinor !== null && (
            <Figure label="Lowest point" value={signed(money, result.lowestBalanceMinor)} tone={result.lowestBalanceMinor < 0 ? 'expense' : undefined} hint={result.lowestBalanceDate ? formatDay(result.lowestBalanceDate) : undefined} />
          )}
          {result.monthEndAfterMinor !== null && result.monthEndBeforeMinor !== null && (
            <Figure
              label={`End of ${monthLabel}`}
              value={signed(money, result.monthEndAfterMinor)}
              tone={result.monthEndAfterMinor < 0 ? 'expense' : undefined}
              hint={`${signed(money, result.monthEndBeforeMinor)} without it`}
            />
          )}
          {result.goalsMonthlyMinor > 0 && (
            <Figure
              label="Goals need / month"
              value={money(result.goalsMonthlyMinor)}
              tone={result.monthSurplusAfterMinor < result.goalsMonthlyMinor ? 'warning' : undefined}
              hint={`Month leaves ${signed(money, result.monthSurplusAfterMinor)}`}
            />
          )}
        </View>
        {result.lowestBalanceMinor === null && (
          <ListRow
            left={<IconBadge icon="wallet" color={t.primary} size={36} />}
            title="Add your accounts"
            subtitle="For balance and month-end checks"
            chevron
            onPress={() => router.push('/account-form')}
          />
        )}
      </Card>
      <Text variant="caption" tone="subtle" center>
        Based on your recorded transactions, recurring items, loans and card bills. A guide, not financial advice.
      </Text>
    </>
  );

  return (
    <Screen edges={[]}>
      <ScreenTitle title="Can I afford it?" />
      <Columns left={form} right={analysis} />
    </Screen>
  );
}

function BudgetLine({ label, impact, money }: { label: string; impact: BudgetImpact; money: (minor: number) => string }) {
  const t = useTheme();
  const over = impact.ratioAfter > 1;
  const left = impact.budgetMinor - impact.spentAfterMinor;
  return (
    <View style={styles.budget}>
      <View style={styles.budgetHead}>
        <Text variant="bodyStrong" style={styles.flex} numberOfLines={1}>
          {label}
        </Text>
        <Text variant="caption" tone={over ? 'expense' : 'muted'} tabular>
          {over ? `${money(-left)} over` : `${money(left)} left`}
        </Text>
      </View>
      <ProgressBar value={Math.min(impact.ratioAfter, 1)} color={over ? t.expense : impact.ratioAfter > 0.9 ? t.warning : t.primary} />
      <Text variant="caption" tone="subtle" tabular>
        {money(impact.spentBeforeMinor)} → {money(impact.spentAfterMinor)} of {money(impact.budgetMinor)}
      </Text>
    </View>
  );
}

function Figure({ label, value, tone, hint }: { label: string; value: string; tone?: 'expense' | 'warning'; hint?: string }) {
  return (
    <View style={styles.figure}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="headline" tone={tone} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint && (
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {hint}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { alignItems: 'flex-start', gap: space.sm },
  verdict: { borderRadius: radius.xl, borderWidth: 1.5, padding: space.xl, gap: space.sm },
  verdictTitle: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  reasons: { gap: space.sm, marginTop: space.xs },
  reason: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  listCard: { paddingHorizontal: space.lg, gap: 0 },
  padded: { paddingVertical: space.md },
  totalRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  figure: { flexBasis: '45%', flexGrow: 1, gap: 2 },
  budget: { gap: space.xs + 2 },
  budgetHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});

export default withPro(AffordScreen, 'Can I afford it?');
