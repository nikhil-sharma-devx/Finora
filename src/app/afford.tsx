import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CategoryPicker } from '@/components/finance';
import { assessAffordability, type AffordabilityInput, type BudgetImpact } from '@/domain/affordability';
import { formatDay, formatPeriod, periodOf, todayIso } from '@/domain/dates';
import { currencySymbol, parseAmountToMinor } from '@/domain/money';
import { DEFAULT_EMI_RATE_BP, payOptions, recommendedOption, type EmiFeeMode } from '@/domain/pay-options';
import { describeReason } from '@/features/insights/afford-text';
import { signed } from '@/features/insights/format';
import { Columns, ScreenTitle } from '@/features/insights/ui';
import { PayOptionDetail, PayOptionsStrip } from '@/features/insights/pay-options-view';
import { useAffordData } from '@/features/insights/use-afford-data';
import { useFormatMoney } from '@/features/privacy/privacy';
import { withPro } from '@/features/pro/pro-lock';
import { useSettings } from '@/features/settings/settings-context';
import { DateField } from '@/ui/date-field';
import { Card, Divider, IconBadge, ListRow, ProgressBar, Screen, SectionHeader, Skeleton, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';


function AffordScreen() {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [emi, setEmi] = useState<{ tenureMonths: number; annualRateBp: number; rateText: string; feeText: string; feeMode: EmiFeeMode }>({
    tenureMonths: 6,
    annualRateBp: DEFAULT_EMI_RATE_BP,
    rateText: '',
    feeText: '',
    feeMode: 'first',
  });
  const [date, setDate] = useState(todayIso);
  const { data, error } = useAffordData(date);

  const amountMinor = parseAmountToMinor(amountText);
  const valid = amountMinor !== null && amountMinor > 0;
  const category = data?.categories.find((c) => c.id === categoryId) ?? null;

  const base = useMemo((): Omit<AffordabilityInput, 'amountMinor' | 'date'> | null => {
    if (!data) return null;
    const byCategory = data.month.byCategory;
    return {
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
    };
  }, [data, categoryId]);

  const result = useMemo(() => (base && valid && amountMinor ? assessAffordability({ ...base, amountMinor, date }) : null), [base, valid, amountMinor, date]);

  const rateBp = emi.rateText.trim() === '' ? emi.annualRateBp : Math.round(Number(emi.rateText) * 100);
  const feeMinor = emi.feeText.trim() === '' ? 0 : (parseAmountToMinor(emi.feeText) ?? 0);
  const options = useMemo(() => {
    if (!base || !result || !data || !amountMinor) return [];
    return payOptions({
      amountMinor,
      today: data.today,
      cashToday: result,
      // Paying a card bill later: that amount leaves your bank on the due date.
      cashOn: (payDate, payMinor) => assessAffordability({ ...base, amountMinor: payMinor, date: payDate }),
      cards: data.cards,
      monthly: data.monthly,
      emi: {
        tenureMonths: emi.tenureMonths,
        annualRateBp: Number.isFinite(rateBp) && rateBp >= 0 && rateBp <= 10000 ? rateBp : DEFAULT_EMI_RATE_BP,
        processingFeeMinor: feeMinor,
        feeMode: emi.feeMode,
      },
      money,
      day: formatDay,
    });
    // money is recreated each render; the amounts are what matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, result, data, amountMinor, emi.tenureMonths, rateBp, feeMinor, emi.feeMode]);
  const recommended = recommendedOption(options);
  const selected = options.find((o) => o.id === selectedId) ?? recommended ?? options[0] ?? null;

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

  const monthLabel = formatPeriod(periodOf(date));

  const analysis = !data ? (
    <Skeleton height={260} radius={radius.lg} />
  ) : !result || !selected ? (
    <Card>
      <View style={styles.intro}>
        <IconBadge icon="hand-coins" color={t.primary} size={48} />
        <Text variant="headline">Check a purchase before you make it</Text>
        <Text tone="muted">
          Enter an amount and Finora compares paying from your money, on each credit card, or on EMI: your budgets, bills before your
          next income, card limits against your comfort limit, and what an EMI does to your monthly fixed costs.
        </Text>
      </View>
    </Card>
  ) : (
    <>
      <SectionHeader title={recommended ? `Best way to pay: ${recommended.title}` : 'Ways to pay'} />
      <PayOptionsStrip options={options} selectedId={selected.id} recommendedId={recommended?.id ?? null} onSelect={setSelectedId} money={money} />
      <PayOptionDetail
        option={selected}
        extraReasons={
          selected.kind === 'money'
            ? result.reasons.filter((r) => !r.code.startsWith('cash_')).map((r) => ({ severity: r.severity, text: describeReason(r, money, category?.name ?? null) }))
            : undefined
        }
        money={money}
        amountMinor={amountMinor ?? 0}
        categoryId={categoryId}
        emi={emi}
        onEmiChange={(next) => setEmi((e) => ({ ...e, ...next }))}
      />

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
