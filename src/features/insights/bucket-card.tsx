import { StyleSheet, View } from 'react-native';

import { BUCKET_LABEL, BUCKET_TARGET, BUCKETS, bucketStatus, type Bucket, type BucketSplit } from '@/domain/buckets';
import { Card, Text } from '@/ui/primitives';
import { radius, space, useTheme, type Palette } from '@/ui/theme';

import { TargetMeter } from './ui';

export function bucketColor(t: Palette, bucket: Bucket): string {
  return bucket === 'need' ? t.primary : bucket === 'want' ? t.warning : t.income;
}

function amountOf(split: BucketSplit, bucket: Bucket): number {
  return bucket === 'need' ? split.needMinor : bucket === 'want' ? split.wantMinor : split.savedMinor;
}

/**
 * Needs / wants / savings against the 50/30/20 rule. `compact` is the Home
 * card (one stacked bar); the full version shows a meter per bucket.
 */
export function BucketCard({
  split,
  money,
  compact,
  onPress,
}: {
  split: BucketSplit;
  money: (minor: number) => string;
  compact?: boolean;
  onPress?: () => void;
}) {
  const t = useTheme();
  const shares = split.shares;
  const spendTotal = split.needMinor + split.wantMinor + split.savingsSpendMinor;
  // Without income, show how spending divides instead.
  const shareOf = (b: Bucket) =>
    shares ? shares[b] : spendTotal > 0 ? (b === 'savings' ? split.savingsSpendMinor : amountOf(split, b)) / spendTotal : 0;
  const rate = split.savingsRate;

  const headline = (
    <View style={styles.head}>
      <View style={styles.flex}>
        <Text variant="caption" tone="muted">
          Savings rate
        </Text>
        <Text variant="headline" tabular tone={rate === null ? undefined : rate < 0 ? 'expense' : rate >= BUCKET_TARGET.savings ? 'income' : 'warning'}>
          {rate === null ? '—' : `${Math.round(rate * 100)}%`}
        </Text>
      </View>
      <Text variant="caption" tone="subtle" style={styles.target}>
        Target 50 / 30 / 20
      </Text>
    </View>
  );

  const stacked = (
    <View style={[styles.stack, { backgroundColor: t.surfaceAlt }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {BUCKETS.map((b) => {
        const share = Math.max(shareOf(b), 0);
        return share > 0 ? <View key={b} style={{ flex: share, backgroundColor: bucketColor(t, b) }} /> : null;
      })}
      {shares && shares.need + shares.want + shares.savings < 1 && <View style={{ flex: 1 - (shares.need + shares.want + shares.savings) }} />}
    </View>
  );

  const legend = (
    <View style={styles.legend}>
      {BUCKETS.map((b) => {
        const share = shareOf(b);
        const status = shares ? bucketStatus(b, share) : 'on_track';
        return (
          <View key={b} style={styles.legendItem} accessible accessibilityLabel={`${BUCKET_LABEL[b]} ${Math.round(share * 100)}%, target ${Math.round(BUCKET_TARGET[b] * 100)}%`}>
            <View style={styles.legendHead}>
              <View style={[styles.dot, { backgroundColor: bucketColor(t, b) }]} />
              <Text variant="caption" tone="muted">
                {BUCKET_LABEL[b]}
              </Text>
            </View>
            <Text variant="bodyStrong" tabular tone={status === 'on_track' ? undefined : status === 'over' ? 'expense' : 'warning'}>
              {Math.round(share * 100)}%
            </Text>
          </View>
        );
      })}
    </View>
  );

  if (compact) {
    return (
      <Card onPress={onPress} accessibilityLabel="Needs, wants and savings">
        {headline}
        {stacked}
        {legend}
        {!shares && (
          <Text variant="caption" tone="subtle">
            Add your income to compare with the 50/30/20 rule.
          </Text>
        )}
      </Card>
    );
  }

  return (
    <Card>
      {headline}
      {BUCKETS.map((b) => {
        const share = shareOf(b);
        const status = shares ? bucketStatus(b, share) : 'on_track';
        return (
          <View key={b} style={styles.row}>
            <View style={styles.rowHead}>
              <View style={[styles.dot, { backgroundColor: bucketColor(t, b) }]} />
              <Text variant="bodyStrong" style={styles.flex}>
                {BUCKET_LABEL[b]}
              </Text>
              <Text variant="bodyStrong" tabular>
                {money(amountOf(split, b))}
              </Text>
            </View>
            <TargetMeter value={share} target={BUCKET_TARGET[b]} color={bucketColor(t, b)} />
            <Text variant="caption" tone={status === 'on_track' ? 'subtle' : status === 'over' ? 'expense' : 'warning'}>
              {Math.round(share * 100)}% {shares ? 'of income' : 'of spending'} · {b === 'savings' ? 'aim for at least' : 'aim for at most'}{' '}
              {Math.round(BUCKET_TARGET[b] * 100)}%
              {b === 'savings' && split.leftoverMinor > 0 ? ` · includes ${money(split.leftoverMinor)} left unspent` : ''}
            </Text>
          </View>
        );
      })}
      {!shares && (
        <Text variant="caption" tone="subtle">
          No income recorded in this period, so shares are of spending.
        </Text>
      )}
      <Text variant="caption" tone="subtle">
        Change which bucket a category counts towards in Settings › Categories.
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md },
  target: { marginBottom: 3 },
  stack: { flexDirection: 'row', height: 10, borderRadius: radius.pill, overflow: 'hidden', gap: 2 },
  legend: { flexDirection: 'row', gap: space.md },
  legendItem: { flex: 1, gap: 2 },
  legendHead: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  row: { gap: space.xs + 2 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
