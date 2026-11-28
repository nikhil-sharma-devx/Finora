import { StyleSheet, View } from 'react-native';

import { formatDay } from '@/domain/dates';
import type { CardChoice } from '@/domain/card-rewards';
import type { AccountWithBalance } from '@/domain/types';
import { Card, IconBadge, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/**
 * "Use SBI today: 49 days to pay". Shown when the user has two or more cards with bill dates, since the
 * choice only matters then.
 */
export function BestCardToday({ choices, accounts }: { choices: readonly CardChoice[]; accounts: ReadonlyMap<string, AccountWithBalance> }) {
  const t = useTheme();
  if (choices.length < 2) return null;
  const [best, ...rest] = choices;
  const card = accounts.get(best.accountId);
  if (!card) return null;
  const overComfort = best.roomMinor !== null && best.roomMinor <= 0;
  const runnerUp = rest[0] ? accounts.get(rest[0].accountId) : undefined;

  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <IconBadge icon="sparkles" color={t.primary} size={36} />
        <View style={styles.flex}>
          <Text variant="label">
            {overComfort ? 'All cards are past your comfort limit' : `Use ${card.name} today`}
          </Text>
          <Text variant="caption" tone="muted" tabular>
            {best.interestFreeDays} days to pay: due {formatDay(best.dueDate)}
            {runnerUp && rest[0] ? ` · ${runnerUp.name}: ${rest[0].interestFreeDays} days` : ''}
          </Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  flex: { flex: 1 },
});
