import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { cardSpendSinceMinor, getCardSettings } from '@/db/card-settings-repository';
import { comfortPct, rewardStatus } from '@/domain/card-rewards';
import { formatDay, todayIso } from '@/domain/dates';
import type { CurrencyCode } from '@/domain/money';
import { useFormatMoney, usePrivacy } from '@/features/privacy/privacy';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, Divider, IconBadge, ListRow, ProgressBar, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** On a credit card's page: limit use against the user's comfort limit, reward points, and the way to set both. */
export function CardRewardsSection({
  accountId,
  owedMinor,
  creditLimitMinor,
  currency,
}: {
  accountId: string;
  owedMinor: number;
  creditLimitMinor: number | null;
  currency: CurrencyCode;
}) {
  const t = useTheme();
  const money = useFormatMoney();
  const { hidden } = usePrivacy();
  const { data } = useLiveQuery(
    async (db) => {
      const today = todayIso();
      const settings = await getCardSettings(db, accountId);
      const spend = settings.rewardPointsAsOf ? await cardSpendSinceMinor(db, accountId, settings.rewardPointsAsOf) : 0;
      return { settings, rewards: rewardStatus(settings, spend, today) };
    },
    [accountId],
  );
  if (!data) return null;

  const pct = comfortPct(data.settings);
  const comfortMinor = creditLimitMinor === null ? null : Math.round((creditLimitMinor * pct) / 100);
  const used = comfortMinor ? owedMinor / comfortMinor : 0;
  const open = () => router.push({ pathname: '/card-settings', params: { id: accountId } });
  const rewards = data.rewards;

  return (
    <>
      <SectionHeader title="Limit & rewards" action="Edit" onAction={open} />
      <Card padded={false}>
        {comfortMinor !== null && (
          <View style={styles.block}>
            <Text variant="label">
              Your comfort limit: {pct}% ({money(comfortMinor, currency)})
            </Text>
            <ProgressBar value={Math.min(used, 1)} color={used > 1 ? t.expense : used > 0.8 ? t.warning : t.primary} />
            <Text variant="caption" tone={used > 1 ? undefined : 'muted'} color={used > 1 ? t.expense : undefined} tabular>
              {used > 1
                ? `${money(owedMinor - comfortMinor, currency)} over your comfort limit`
                : `${money(comfortMinor - owedMinor, currency)} left before your comfort limit`}
            </Text>
          </View>
        )}
        {comfortMinor !== null && <Divider />}
        {rewards ? (
          <ListRow
            left={<IconBadge icon="gift" color={t.primary} size={36} />}
            title={`${hidden ? '••••' : rewards.points.toLocaleString('en-IN')} points`}
            subtitle={[
              rewards.valueMinor !== null ? `worth about ${money(rewards.valueMinor, currency)}` : null,
              rewards.estimatedPoints > 0 ? `incl. ~${rewards.estimatedPoints.toLocaleString('en-IN')} estimated from recent spending` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            onPress={open}
          />
        ) : (
          <ListRow
            left={<IconBadge icon="gift" color={t.primary} size={36} />}
            title="Track reward points"
            subtitle="Add your points balance to see what it’s worth and when points expire"
            chevron
            onPress={open}
          />
        )}
        {rewards?.expiring && (
          <View style={[styles.expiring, { backgroundColor: t.surfaceAlt }]}>
            <Text variant="caption" color={rewards.expiring.days <= 30 ? t.warning : t.textMuted}>
              {rewards.expiring.points.toLocaleString('en-IN')} points expire {formatDay(rewards.expiring.on)}
              {rewards.expiring.days <= 30 ? ` (in ${rewards.expiring.days} days): redeem them soon` : ''}
            </Text>
          </View>
        )}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  block: { padding: space.lg, gap: space.sm },
  expiring: { paddingHorizontal: space.lg, paddingVertical: space.sm },
});
