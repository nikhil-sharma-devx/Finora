import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { todayIso } from '@/domain/dates';
import { parseQuickLine, quickItemsToDrafts } from '@/domain/quick-line';
import type { TxDraft } from '@/features/voice/drafts';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/primitives';
import { fonts, radius, space, useTheme } from '@/ui/theme';

/**
 * "chai 20 auto 10 sabzi 60" in one go: each becomes an entry to review in turn, like voice entry.
 * Collapsed to a single row until tapped, so it doesn't crowd the form.
 */
export function QuickLineInput({ onDrafts }: { onDrafts: (drafts: TxDraft[], text: string) => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const items = parseQuickLine(text);

  if (!open) {
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.collapsed} hitSlop={6}>
        <Icon name="keyboard" size={16} color={t.primary} />
        <Text variant="caption" tone="primary">
          Add several at once, e.g. “chai 20 auto 10”
        </Text>
      </Pressable>
    );
  }

  function submit() {
    if (items.length === 0) return;
    onDrafts(quickItemsToDrafts(items, todayIso()), text);
    setText('');
    setOpen(false);
  }

  return (
    <View style={[styles.box, { borderColor: t.border, backgroundColor: t.surface }]}>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="chai 20 auto 10 sabzi 60"
        placeholderTextColor={t.textSubtle}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={submit}
        style={[styles.input, { color: t.text, fontFamily: fonts.regular }]}
        accessibilityLabel="Several expenses in one line"
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={items.length ? `Review ${items.length} entries` : 'Type items and amounts'}
        disabled={items.length === 0}
        onPress={submit}
        style={[styles.go, { backgroundColor: items.length ? t.primary : t.surfaceAlt }]}>
        <Text variant="caption" color={items.length ? t.onPrimary : t.textMuted}>
          {items.length ? `Review ${items.length}` : 'Add'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  collapsed: { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start' },
  box: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.md, paddingLeft: space.md, padding: space.xs },
  input: { flex: 1, fontSize: 16, paddingVertical: space.sm },
  go: { borderRadius: radius.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
});
