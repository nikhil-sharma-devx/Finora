/**
 * "Who are these?" in the statement import review. Payments to people and small shops (an auto driver, a
 * thela, the kirana) carry only a name or a UPI ID, so Finora cannot guess their category. They are grouped
 * by payee: one tap sets the category for all their payments, and Finora remembers it for next time.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CategorySheet } from '@/components/finance';
import { OTHER_EXPENSE_ID, OTHER_INCOME_ID } from '@/domain/categories';
import { merchantKey, payeeLabel } from '@/domain/merchant';
import type { CurrencyCode } from '@/domain/money';
import type { Category, TxKind } from '@/domain/types';
import { useFormatMoney } from '@/features/privacy/privacy';
import { Button, Card, Divider, IconBadge, ListRow, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

export interface PayeeItem {
  line: { description: string; amountMinor: number };
  transaction: { kind: TxKind; categoryId: string | null };
  transferReason?: unknown;
  alreadyImported: boolean;
}

export interface PayeeGroup {
  /** "kind:payee", the same key a learned category uses. */
  id: string;
  kind: TxKind;
  label: string;
  /** One description from the group, for learning the category. */
  sample: string;
  count: number;
  totalMinor: number;
}

/** The payee group a statement line belongs to. */
export const payeeGroupId = (description: string, kind: TxKind) => `${kind}:${merchantKey(description) ?? description.trim().toLowerCase()}`;

const isUnknown = (item: PayeeItem) =>
  !item.alreadyImported &&
  !item.transferReason &&
  item.transaction.kind !== 'transfer' &&
  (item.transaction.categoryId === null || item.transaction.categoryId === OTHER_EXPENSE_ID || item.transaction.categoryId === OTHER_INCOME_ID);

/** Payees whose category Finora could not tell, most payments first. */
export function unknownPayees(items: readonly PayeeItem[]): PayeeGroup[] {
  const groups = new Map<string, PayeeGroup>();
  for (const item of items) {
    if (!isUnknown(item)) continue;
    const { description, amountMinor } = item.line;
    const id = payeeGroupId(description, item.transaction.kind);
    const group = groups.get(id) ?? { id, kind: item.transaction.kind, label: payeeLabel(description), sample: description, count: 0, totalMinor: 0 };
    group.count++;
    group.totalMinor += amountMinor;
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || b.totalMinor - a.totalMinor);
}

const SHOWN = 5;

export function WhoPaidSection({
  groups,
  categories,
  currency,
  onAssign,
}: {
  groups: readonly PayeeGroup[];
  categories: readonly Category[];
  currency: CurrencyCode;
  onAssign: (group: PayeeGroup, categoryId: string) => void;
}) {
  const t = useTheme();
  const money = useFormatMoney();
  const [all, setAll] = useState(false);
  const [naming, setNaming] = useState<PayeeGroup | null>(null);
  if (groups.length === 0) return null;
  const shown = all ? groups : groups.slice(0, SHOWN);

  return (
    <Card padded={false} style={styles.card}>
      <View style={styles.header}>
        <Text variant="bodyStrong">Who are these?</Text>
        <Text variant="caption" tone="muted">
          Payments to people and small shops show only a name or UPI ID. Choose a category once and Finora remembers it.
        </Text>
      </View>
      {shown.map((group) => (
        <View key={group.id}>
          <Divider />
          <ListRow
            left={<IconBadge icon="user" color={t.primary} size={34} />}
            title={group.label}
            subtitle={`${group.count} ${group.count === 1 ? 'payment' : 'payments'} · ${money(group.totalMinor, currency)}`}
            chevron
            onPress={() => setNaming(group)}
          />
        </View>
      ))}
      {groups.length > SHOWN && (
        <Button title={all ? 'Show fewer' : `Show all ${groups.length}`} variant="ghost" size="md" onPress={() => setAll(!all)} />
      )}
      <CategorySheet
        visible={naming !== null}
        title={naming ? `${naming.label}: what is it?` : ''}
        message="e.g. an auto driver is Transport, a vegetable cart is Groceries. This applies to all their payments in this file and in future."
        categories={categories.filter((c) => c.kind === (naming?.kind === 'income' ? 'income' : 'expense'))}
        value={null}
        onPick={(id) => naming && onAssign(naming, id)}
        onClose={() => setNaming(null)}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: space.md, marginBottom: space.sm },
  header: { padding: space.lg, gap: space.xs },
});
