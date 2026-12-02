import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import type { CurrencyCode } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, IconBadge, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import { loadInHand } from './load-in-hand';

/** Home card: what is left to spend per day until the next salary. Shows nothing until there is an account to count. */
export function InHandCard({ currency }: { currency: CurrencyCode }) {
  const t = useTheme();
  const format = useFormatMoney();
  const { data } = useLiveQuery(loadInHand, []);
  if (!data) return null;

  // Whole rupees: paise are noise in a daily allowance.
  const money = (minor: number) => format(minor, currency).replace(/\.00$/, '');
  const days = `${data.daysToSalary} day${data.daysToSalary === 1 ? '' : 's'} to salary`;
  const headline = data.short ? `Short by ${money(data.shortByMinor)} before payday` : `${money(data.leftMinor)} left`;
  const detail = data.short ? `${days} · bills due before then are more than you have` : `${days} · ${money(data.perDayMinor)}/day`;

  return (
    <>
      <SectionHeader title="In hand until payday" />
      <Card onPress={() => router.push('/cash-flow')} accessibilityLabel={`${headline}. ${detail}. Opens the cash flow calendar`}>
        <View style={styles.row}>
          <IconBadge icon="timer" color={data.short ? t.expense : t.primary} size={40} />
          <View style={styles.flex}>
            <Text variant="headline" tabular color={data.short ? t.expense : undefined} numberOfLines={1} adjustsFontSizeToFit>
              {headline}
            </Text>
            <Text variant="caption" tone="muted" tabular>
              {detail}
            </Text>
          </View>
        </View>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
