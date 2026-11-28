import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { getMonthSummary, listBudgets, listCategories } from '@/db/repository';
import { budgetStatuses } from '@/domain/budgets';
import { daysBetween } from '@/domain/credit-card';
import { currentPeriod, periodRange, todayIso } from '@/domain/dates';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, EmptyState, IconBadge, ProgressBar, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

export function BudgetsView() {
  const formatMinor = useFormatMoney();
  const t = useTheme();
  const { currency } = useSettings();
  const month = currentPeriod();
  const { data } = useLiveQuery(async (db) => {
    const [budgets, summary, categories] = await Promise.all([listBudgets(db), getMonthSummary(db, month), listCategories(db, { includeArchived: true })]);
    return { statuses: budgetStatuses(budgets, summary), categories: new Map(categories.map((c) => [c.id, c])) };
  }, [month]);

  const daysLeft = daysBetween(todayIso(), periodRange(month).end) + 1;
  const overall = data?.statuses.find((s) => s.budget.categoryId === null);
  const perCategory = data?.statuses.filter((s) => s.budget.categoryId !== null) ?? [];
  const tone = (ratio: number) => (ratio >= 1 ? t.expense : ratio >= 0.8 ? t.warning : t.primary);
  const open = (categoryId: string | null) => router.push({ pathname: '/budget', params: { categoryId: categoryId ?? 'overall' } });

  if (!data) return <Skeleton height={140} radius={radius.xl} />;
  if (data.statuses.length === 0) {
    return (
      <Card>
        <EmptyState
          icon="target"
          title="Plan your month"
          message="Set a limit for your total spending or for a category. Finora alerts you at 80% and when you go over."
          action="Create a budget"
          onAction={() => router.push('/budget')}
        />
      </Card>
    );
  }

  return (
    <>
      {overall && (
        <Card onPress={() => open(null)} accessibilityLabel="Monthly budget">
          <Text variant="overline" tone="muted">
            Monthly budget · {daysLeft} day{daysLeft === 1 ? '' : 's'} left
          </Text>
          <Text variant="display" tabular color={overall.ratio >= 1 ? t.expense : t.text} numberOfLines={1} adjustsFontSizeToFit>
            {formatMinor(Math.abs(overall.budget.amountMinor - overall.spentMinor), currency)}
          </Text>
          <Text tone="muted">{overall.ratio >= 1 ? 'over budget' : 'left to spend'}</Text>
          <ProgressBar value={overall.ratio} color={tone(overall.ratio)} height={10} />
          <View style={styles.row}>
            <Text variant="caption" tone="muted" style={styles.flex} tabular>
              {formatMinor(overall.spentMinor, currency)} of {formatMinor(overall.budget.amountMinor, currency)}
            </Text>
            {overall.ratio < 1 && daysLeft > 0 && (
              <Text variant="caption" tone="muted" tabular>
                ≈ {formatMinor(Math.floor((overall.budget.amountMinor - overall.spentMinor) / daysLeft), currency)} / day
              </Text>
            )}
          </View>
        </Card>
      )}

      {perCategory.length > 0 && <SectionHeader title="By category" />}
      {perCategory.map(({ budget, spentMinor, ratio }) => {
        const category = data.categories.get(budget.categoryId!);
        const remaining = budget.amountMinor - spentMinor;
        return (
          <Card key={budget.id} onPress={() => open(budget.categoryId)} accessibilityLabel={`${category?.name ?? 'Category'} budget`}>
            <View style={styles.row}>
              <CategoryBadge category={category} />
              <View style={styles.flex}>
                <Text variant="bodyStrong">{category?.name ?? 'Category'}</Text>
                <Text variant="caption" tone="muted" tabular>
                  {formatMinor(spentMinor, currency)} of {formatMinor(budget.amountMinor, currency)}
                </Text>
              </View>
              <Text variant="label" tabular color={remaining < 0 ? t.expense : t.textMuted}>
                {remaining < 0 ? `${formatMinor(-remaining, currency)} over` : `${formatMinor(remaining, currency)} left`}
              </Text>
            </View>
            <ProgressBar value={ratio} color={tone(ratio)} />
          </Card>
        );
      })}

      {!overall && (
        <Card onPress={() => open(null)} accessibilityLabel="Add an overall monthly budget">
          <View style={styles.row}>
            <IconBadge icon="target" color={t.primary} />
            <View style={styles.flex}>
              <Text variant="bodyStrong">Set an overall budget</Text>
              <Text variant="caption" tone="muted">
                A single limit for everything you spend this month
              </Text>
            </View>
          </View>
        </Card>
      )}
      <Button title="Add budget" icon="plus" variant="secondary" onPress={() => router.push('/budget')} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
