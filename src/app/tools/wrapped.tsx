import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { listCategories, listTransactions } from '@/db/repository';
import { todayIso } from '@/domain/dates';
import { getFlavour } from '@/features/ai/flavour';
import { useFormatMoney, usePrivacy } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { ShareableCard } from '@/features/share-card/shareable-card';
import { buildWrapped } from '@/features/wrapped/wrapped';
import { useLiveQuery } from '@/lib/use-live-query';
import { EmptyState, IconButton, Screen, Skeleton, Text } from '@/ui/primitives';
import { space } from '@/ui/theme';

export default function WrappedScreen() {
  const { currency } = useSettings();
  const { hidden } = usePrivacy();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);
  const thisYear = Number(todayIso().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const { data } = useLiveQuery(
    async (db) => {
      const [transactions, categories] = await Promise.all([
        listTransactions(db, { start: `${year}-01-01`, end: `${year}-12-31` }),
        listCategories(db, { includeArchived: true }),
      ]);
      return buildWrapped(year, transactions, categories, todayIso());
    },
    [year],
  );
  const [closing, setClosing] = useState<string | null>(null);
  const noSpendDays = data?.noSpendDays;
  useEffect(() => {
    if (noSpendDays === undefined) return;
    let active = true;
    getFlavour({ kind: 'roast', language: 'hinglish', facts: { noSpendDays } })
      .then((line) => active && setClosing(line))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [noSpendDays]);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Finora Wrapped' }} />
      <View style={styles.yearRow}>
        <IconButton icon="chevron-left" label="Previous year" onPress={() => setYear((y) => Math.max(2000, y - 1))} />
        <Text variant="title" style={styles.year}>
          {year}
        </Text>
        <IconButton icon="chevron-right" label="Next year" onPress={() => setYear((y) => Math.min(thisYear, y + 1))} />
      </View>
      {hidden && <Text tone="muted">Amounts are hidden. Tap the eye on Home to show them on your cards.</Text>}

      {!data ? (
        <Skeleton height={180} />
      ) : data.transactionCount === 0 ? (
        <EmptyState icon="party-popper" title={`Nothing logged in ${year}`} message="Add a few transactions and your year in money will show up here." />
      ) : (
        <>
          <ShareableCard eyebrow={`Finora Wrapped ${year}`} headline={`You logged ${data.transactionCount} moves of money this year.`} lines={data.noSpendDays > 0 ? [`And you had ${data.noSpendDays} days with no spending at all.`] : undefined} />
          <ShareableCard
            eyebrow="The big picture"
            headline={`Earned ${money(data.earnedMinor)}, spent ${money(data.spentMinor)}.`}
            lines={[data.savedMinor >= 0 ? `Saved ${money(data.savedMinor)}${data.savingsRatePct !== null ? ` (${data.savingsRatePct}% of what you earned).` : '.'}` : `Spent ${money(-data.savedMinor)} more than you earned.`]}
          />
          {data.topCategory && <ShareableCard eyebrow="Top category" headline={data.topCategory.name} lines={[`${money(data.topCategory.totalMinor)} went here.`]} />}
          {data.topMerchant && <ShareableCard eyebrow="Most visited" headline={data.topMerchant.name} lines={[`${data.topMerchant.count} payments, ${money(data.topMerchant.totalMinor)} in total.`]} />}
          <ShareableCard
            eyebrow="Fun facts"
            headline={data.busiestWeekday ? `${data.busiestWeekday}s are your spending day.` : 'Your spending days'}
            lines={[
              ...(data.biggestSpend ? [`Biggest spend: ${data.biggestSpend.note}, ${money(data.biggestSpend.amountMinor)}.`] : []),
              ...(data.priciestMonth ? [`Priciest month: ${data.priciestMonth.name}, ${money(data.priciestMonth.totalMinor)}.`] : []),
            ]}
          />
          {closing && <ShareableCard eyebrow="One last thing" headline={closing} />}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  yearRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  year: { flex: 1, textAlign: 'center' },
});
