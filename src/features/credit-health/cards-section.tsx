import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { accountLabel } from '@/domain/accounts';
import { formatDay } from '@/domain/dates';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { TargetMeter } from '@/features/insights/ui';
import { Button, Card, EmptyState, Pill, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

import type { CardHealth } from './credit-health-data';
import { UTILIZATION_TARGET, type UtilizationLevel } from './utilization';

const LEVEL_PILL: Record<UtilizationLevel, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  good: { label: 'Healthy', tone: 'success' },
  watch: { label: 'Watch it', tone: 'warning' },
  high: { label: 'Too high', tone: 'danger' },
  unknown: { label: 'No limit set', tone: 'neutral' },
};

const COACH = [
  'Keep each card under about 30% of its limit. Lenders read high usage as stress.',
  'Pay the full bill by the due date. Paying only the minimum starts interest at 36 to 42% a year.',
  'Never miss a due date. A single late payment can pull your score down for months.',
  'Do not apply for many cards or loans close together; every hard enquiry leaves a mark.',
  'Keep your first card for years, even if you rarely use it. A longer history helps your score.',
];

export function CardsSection({ cards }: { cards: CardHealth[] }) {
  const t = useTheme();
  const { currency } = useSettings();
  const format = useFormatMoney();
  const money = (minor: number) => format(minor, currency);

  return (
    <View style={styles.stack}>
      {cards.length === 0 ? (
        <Card>
          <EmptyState
            icon="credit-card"
            title="No credit card added"
            message="Add a card with its limit and bill dates to see how much of the limit you are using."
            action="Add a card"
            onAction={() => router.push('/account-form' as Href)}
          />
        </Card>
      ) : (
        cards.map(({ card, utilization: u }) => {
          const pill = LEVEL_PILL[u.level];
          const color = u.level === 'good' ? t.income : u.level === 'watch' ? t.warning : t.expense;
          return (
            <Card key={card.id} onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: card.id } })} accessibilityLabel={`${accountLabel(card)} usage`}>
              <View style={styles.head}>
                <Text variant="bodyStrong" style={styles.flex} numberOfLines={1}>
                  {accountLabel(card)}
                </Text>
                <Pill label={pill.label} tone={pill.tone} />
              </View>
              {u.ratio === null ? (
                <Text tone="muted">
                  Add this card&apos;s credit limit to see how much of it you use. You currently owe {money(u.usedMinor)}.
                </Text>
              ) : (
                <>
                  <Text variant="headline" tabular color={color}>
                    {Math.round(u.ratio * 100)}% used
                  </Text>
                  <TargetMeter value={u.ratio} target={UTILIZATION_TARGET} color={color} />
                  <Text variant="caption" tone="muted">
                    {money(u.usedMinor)} of {money(u.limitMinor ?? 0)}. The line marks 30%.
                  </Text>
                  {u.payDownMinor > 0 ? (
                    <Text variant="label">
                      Pay down {money(u.payDownMinor)}
                      {u.nextStatementDate ? ` before ${formatDay(u.nextStatementDate)}` : ''} to get under 30%.
                    </Text>
                  ) : (
                    <Text variant="label" tone="income">
                      You are under 30%. Keep it there.
                    </Text>
                  )}
                  {u.daysToStatement !== null && (
                    <Text variant="caption" tone="muted">
                      Your next statement is in {u.daysToStatement} day{u.daysToStatement === 1 ? '' : 's'}. The balance on that day is what is usually reported.
                    </Text>
                  )}
                </>
              )}
            </Card>
          );
        })
      )}

      <SectionHeader title="First credit card coach" />
      <Card>
        {COACH.map((line, i) => (
          <View key={i} style={styles.coachRow}>
            <Text variant="bodyStrong" tone="primary">
              {i + 1}
            </Text>
            <Text style={styles.flex}>{line}</Text>
          </View>
        ))}
      </Card>
      <Button title="Add or edit a card" variant="secondary" icon="credit-card" onPress={() => router.push('/account-form' as Href)} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  coachRow: { flexDirection: 'row', gap: space.md, paddingVertical: space.xs },
});
