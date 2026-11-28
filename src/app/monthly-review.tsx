import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { CategoryBadge } from '@/components/finance';
import { getMonthSummary, listCategories } from '@/db/repository';
import { currentPeriod, formatPeriod, shiftMonth } from '@/domain/dates';
import { monthlyReview, type Tip } from '@/domain/monthly-review';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Button, Card, Divider, IconBadge, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

/** A month looked back on: totals, the biggest categories and changes, and one tip. Defaults to last month. */
export default function MonthlyReviewScreen() {
  const params = useLocalSearchParams<{ month?: string }>();
  const month = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : shiftMonth(currentPeriod(), -1);
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  const { data } = useLiveQuery(
    async (db) => {
      const [now, before, categories] = await Promise.all([getMonthSummary(db, month), getMonthSummary(db, shiftMonth(month, -1)), listCategories(db, { includeArchived: true })]);
      return {
        review: monthlyReview(now, before.expenseMinor > 0 || before.incomeMinor > 0 ? before : null),
        categories: new Map(categories.map((c) => [c.id, c])),
      };
    },
    [month],
  );

  const title = `${formatPeriod(month)} in review`;
  if (!data) {
    return (
      <Screen edges={[]}>
        <Stack.Screen options={{ title }} />
        <Skeleton height={200} radius={radius.lg} />
      </Screen>
    );
  }
  const { review, categories } = data;
  const name = (id: string) => categories.get(id)?.name ?? 'Other';
  const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;

  function tipText(tip: Tip): string {
    switch (tip.kind) {
      case 'cut_category':
        return `${name(tip.categoryId)} went up by ${money(tip.increaseMinor)}. A ${money(tip.budgetMinor)} budget for it this month would bring it back to normal.`;
      case 'overspent':
        return `You spent ${money(tip.overMinor)} more than you earned. Check "Where it went" and pick one category to cut first.`;
      case 'save_more':
        return `You saved ${tip.savedPct}% of your income. Setting aside ${money(tip.suggestMinor)} more on salary day would get you to 20%.`;
      case 'well_done':
        return `You saved ${tip.savedPct}% of your income. Well done: put it to work in a goal or an SIP before it gets spent.`;
      case 'no_data':
        return 'Nothing was recorded this month. Add transactions or import a statement to see your review.';
    }
  }

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title }} />
      <Card>
        <View style={styles.figures}>
          <Figure label="Spent" value={money(review.expenseMinor)} hint={review.expenseChange === null ? undefined : `${review.expenseChange >= 0 ? '▲' : '▼'} ${pct(review.expenseChange)} vs month before`} />
          <Figure label="Earned" value={money(review.incomeMinor)} />
          <Figure
            label="Saved"
            value={money(review.savedMinor)}
            tone={review.savedMinor < 0 ? 'expense' : undefined}
            hint={review.savedShare === null ? undefined : `${Math.round(review.savedShare * 100)}% of income`}
          />
        </View>
      </Card>

      <View style={[styles.tip, { backgroundColor: t.primarySoft }]}>
        <IconBadge icon="sparkles" color={t.primary} size={36} />
        <View style={styles.flex}>
          <Text variant="label">Tip for this month</Text>
          <Text>{tipText(review.tip)}</Text>
        </View>
      </View>
      {review.tip.kind === 'cut_category' && (
        <Button title={`Set a budget for ${name(review.tip.categoryId)}`} variant="secondary" icon="target" onPress={() => router.push('/budget')} />
      )}

      {review.top.length > 0 && (
        <>
          <SectionHeader title="Where it went" />
          <Card padded={false}>
            {review.top.map((c, i) => (
              <View key={c.categoryId}>
                {i > 0 && <Divider />}
                <View style={styles.row}>
                  <CategoryBadge category={categories.get(c.categoryId)} size={34} />
                  <View style={styles.flex}>
                    <Text variant="label">{name(c.categoryId)}</Text>
                    {c.previousMinor > 0 && (
                      <Text variant="caption" tone="muted" tabular>
                        {c.changeMinor >= 0 ? '+' : '−'}
                        {money(Math.abs(c.changeMinor))} vs month before
                      </Text>
                    )}
                  </View>
                  <Text variant="bodyStrong" tabular>
                    {money(c.totalMinor)}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        </>
      )}
      <Button title={`Your ${new Date().getFullYear()} in review`} variant="ghost" icon="sparkles" onPress={() => router.push('/year-review')} />
      <Text variant="caption" tone="subtle" center>
        Worked out on your phone from your transactions.
      </Text>
    </Screen>
  );
}

function Figure({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'expense' }) {
  return (
    <View style={styles.figure}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="headline" tone={tone} tabular numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint && (
        <Text variant="caption" tone="subtle">
          {hint}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  figures: { flexDirection: 'row', gap: space.lg },
  figure: { flex: 1, gap: 2 },
  tip: { flexDirection: 'row', gap: space.md, padding: space.lg, borderRadius: radius.lg, alignItems: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
});
