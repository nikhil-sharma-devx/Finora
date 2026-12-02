import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { formatDay, type IsoDate } from '@/domain/dates';
import { emiProgress, type CardEmi } from '@/domain/emi';
import type { CurrencyCode } from '@/domain/money';
import { useFormatMoney } from '@/features/privacy/privacy';
import { Icon } from '@/ui/icon';
import { Button, Card, Divider, ListRow, ProgressBar, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** EMIs on a credit card: active ones with their progress, then finished ones as a past record. */
export function CardEmiSection({
  accountId,
  statementDay,
  emis,
  today,
  currency,
}: {
  accountId: string;
  statementDay: number;
  emis: readonly CardEmi[];
  today: IsoDate;
  currency: CurrencyCode;
}) {
  const t = useTheme();
  const formatMoney = useFormatMoney();
  const withProgress = emis.map((emi) => ({ emi, p: emiProgress(emi, statementDay, today) }));
  const active = withProgress.filter((x) => !x.p.completed);
  const done = withProgress.filter((x) => x.p.completed);
  const open = (id: string) => router.push({ pathname: '/emi-form', params: { id } });

  return (
    <>
      <SectionHeader
        title="EMIs"
        action={emis.length > 0 ? 'Add' : undefined}
        onAction={() => router.push({ pathname: '/emi-form', params: { accountId } })}
      />
      {emis.length === 0 ? (
        <Card>
          <View style={styles.row}>
            <Icon name="calendar-range" size={20} color={t.primary} />
            <Text variant="caption" tone="muted" style={styles.flex}>
              Bought something on EMI with this card? Add it, and each bill will ask only for that month’s instalment.
            </Text>
          </View>
          <Button title="Add an EMI" variant="secondary" icon="plus" onPress={() => router.push({ pathname: '/emi-form', params: { accountId } })} />
        </Card>
      ) : (
        <Card padded={false}>
          {active.map(({ emi, p }, i) => (
            <View key={emi.id}>
              {i > 0 && <Divider />}
              <ListRow
                title={emi.name}
                subtitle={`${formatMoney(p.nextDueMinor ?? p.monthlyMinor, currency)} next · ${p.billedCount} of ${emi.tenureMonths} billed${
                  p.nextBillDate ? ` · next ${formatDay(p.nextBillDate)}` : ''
                }`}
                right={
                  <View style={styles.right}>
                    <Text variant="bodyStrong" tabular>
                      {formatMoney(p.remainingPrincipalMinor, currency)}
                    </Text>
                    <Text variant="caption" tone="muted">
                      to come
                    </Text>
                  </View>
                }
                onPress={() => open(emi.id)}
              />
              <View style={styles.progress}>
                <ProgressBar value={p.billedCount / emi.tenureMonths} />
              </View>
            </View>
          ))}
          {done.length > 0 && (
            <>
              {active.length > 0 && <Divider />}
              <Text variant="overline" tone="muted" style={styles.doneTitle}>
                Completed
              </Text>
              {done.map(({ emi, p }) => (
                <ListRow
                  key={emi.id}
                  title={emi.name}
                  subtitle={`${emi.tenureMonths} instalments of ${formatMoney(p.monthlyMinor, currency)} · finished ${formatDay(p.lastBillDate)}`}
                  right={<Icon name="circle-check" size={18} color={t.income} />}
                  onPress={() => open(emi.id)}
                />
              ))}
            </>
          )}
        </Card>
      )}
    </>
  );
}

/** "₹2,700 of this is in EMIs, billed monthly": the part of the card's balance not yet due. */
export function emiOutstandingMinor(emis: readonly CardEmi[], statementDay: number, today: IsoDate): number {
  return emis.reduce((sum, emi) => sum + emiProgress(emi, statementDay, today).remainingPrincipalMinor * (emi.startDate <= today ? 1 : 0), 0);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  right: { alignItems: 'flex-end' },
  progress: { paddingHorizontal: space.lg, paddingBottom: space.md },
  doneTitle: { paddingHorizontal: space.lg, paddingTop: space.md },
});
