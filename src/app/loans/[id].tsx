import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { listLoans } from '@/db/planning-repository';
import { formatDay, todayIso } from '@/domain/dates';
import { amortisation } from '@/domain/loans';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, Divider, EmptyState, IconButton, ProgressBar, Screen, SectionHeader, Skeleton, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

const UPCOMING = 6;

export default function LoanDetailScreen() {
  const formatMinor = useFormatMoney();
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  const { currency } = useSettings();
  const { data, loading } = useLiveQuery(async (db) => (await listLoans(db, todayIso())).find((l) => l.id === id) ?? null, [id]);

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
  const repaid = (data.principalMinor - status.outstandingPrincipalMinor) / data.principalMinor;
  const upcoming = amortisation(data).slice(status.paidInstallments, status.paidInstallments + UPCOMING);
  const facts: [string, string][] = [
    ['EMI', formatMinor(status.emiMinor, currency)],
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

      {upcoming.length > 0 && (
        <>
          <SectionHeader title="Next EMIs" />
          <Card padded={false} style={styles.list}>
            {upcoming.map((row, i) => (
              <View key={row.date}>
                {i > 0 && <Divider />}
                <View style={styles.row}>
                  <Text variant="label" style={styles.flex}>
                    {formatDay(row.date)}
                  </Text>
                  <View style={styles.right}>
                    <Text variant="bodyStrong" tabular>
                      {formatMinor(row.emiMinor, currency)}
                    </Text>
                    <Text variant="caption" tone="muted" tabular>
                      {formatMinor(row.principalMinor, currency)} principal · {formatMinor(row.interestMinor, currency)} interest
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </Card>
        </>
      )}
      <Text variant="caption" tone="subtle" center>
        Assumes a reducing-balance loan with every EMI paid on time. Prepayments aren&apos;t included.
      </Text>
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
});
