/**
 * One-tap template chips shown at the top of a new transaction. A template
 * with an amount is logged immediately (with Undo); one without an amount
 * fills the form so the user only types the amount.
 */
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { listCategories } from '@/db/repository';
import { listTemplates, type Template } from '@/db/templates-repository';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useLiveQuery } from '@/lib/use-live-query';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';

import { compactMoney } from './use-quick-log';

export function TemplateStrip({ onPick }: { onPick: (template: Template) => void }) {
  const t = useTheme();
  const money = useFormatMoney();
  const { currency } = useSettings();
  const { data } = useLiveQuery(async (db) => {
    const [templates, categories] = await Promise.all([listTemplates(db), listCategories(db, { includeArchived: true })]);
    return { templates, categoriesById: new Map(categories.map((c) => [c.id, c])) };
  }, []);

  if (!data || data.templates.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text variant="caption" tone="muted" style={styles.flex}>
          Quick add
        </Text>
        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push('/templates')}>
          <Text variant="caption" tone="primary">
            Edit
          </Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} keyboardShouldPersistTaps="handled">
        {data.templates.map((template) => {
          const category = template.categoryId ? data.categoriesById.get(template.categoryId) : undefined;
          const icon = template.kind === 'transfer' ? 'arrow-left-right' : (category?.icon ?? 'zap');
          const color = template.kind === 'transfer' ? t.textMuted : (category?.color ?? t.primary);
          const amount = template.amountMinor === null ? null : compactMoney(money(template.amountMinor, currency));
          return (
            <Pressable
              key={template.id}
              accessibilityRole="button"
              accessibilityLabel={amount ? `Add ${template.name}, ${amount}` : `Fill in ${template.name}`}
              accessibilityHint={amount ? 'Adds it right away for today' : 'Fills the form; enter the amount'}
              onPress={() => {
                Haptics.selectionAsync().catch(() => {});
                onPick(template);
              }}
              style={({ pressed }) => [styles.chip, { backgroundColor: t.surface, borderColor: t.border }, pressed && { opacity: 0.7 }]}>
              <View style={[styles.dot, { backgroundColor: `${color}1F` }]}>
                <Icon name={icon} size={14} color={color} />
              </View>
              <Text variant="label" numberOfLines={1}>
                {template.name}
              </Text>
              {amount ? (
                <Text variant="label" tone="muted" tabular>
                  {amount}
                </Text>
              ) : (
                <Icon name="pencil" size={13} color={t.textSubtle} />
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: space.xs + 2 },
  header: { flexDirection: 'row', alignItems: 'center' },
  row: { gap: space.sm, paddingRight: space.lg },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs + 2,
    paddingVertical: space.xs + 2,
    paddingLeft: space.xs + 2,
    paddingRight: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    maxWidth: 240,
  },
  dot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
