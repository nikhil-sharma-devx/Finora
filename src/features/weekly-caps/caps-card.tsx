import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { daysLeftInWeek, capMessage, capTone } from './food-cap';
import { weekStatus } from './food-cap-repository';
import { todayIso } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, IconBadge, ProgressBar, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** Home card: this week's food delivery spending against the weekly cap. Nothing is shown until a cap is set. */
export function CapsCard({ currency }: { currency: CurrencyCode }) {
  const t = useTheme();
  const money = useFormatMoney();
  const { data } = useLiveQuery((db) => weekStatus(db, todayIso()), []);
  if (!data) return null;

  const tone = capTone(data.ratio);
  const color = tone === 'over' ? t.expense : tone === 'warning' ? t.warning : t.primary;
  const format = (minor: number) => money(minor, currency);

  return (
    <Card onPress={() => router.push('/tools/weekly-caps' as Href)} accessibilityLabel="Food delivery cap this week">
      <View style={styles.head}>
        <IconBadge icon="utensils" color={color} size={34} />
        <View style={styles.flex}>
          <Text variant="bodyStrong">Food delivery this week</Text>
          <Text variant="caption" tone="muted">
            {format(data.spentMinor)} of {format(data.cap.capMinor)} · {data.orders.length} order{data.orders.length === 1 ? '' : 's'}
          </Text>
        </View>
      </View>
      <ProgressBar value={data.ratio} color={color} />
      <Text variant="caption" tone={tone === 'over' ? 'expense' : 'muted'}>
        {capMessage(data.spentMinor, data.cap.capMinor, daysLeftInWeek(todayIso()), format)}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
