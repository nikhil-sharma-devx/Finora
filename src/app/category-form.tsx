import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getCategoryBucket, setCategoryBucket } from '@/db/insights-repository';
import { archiveCategory, listCategories, saveCategory } from '@/db/repository';
import { BUCKET_LABEL, defaultBucket, type Bucket } from '@/domain/buckets';
import type { CategoryKind } from '@/domain/types';
import { KeyboardView } from '@/ui/keyboard-view';
import { CATEGORY_ICON_CHOICES, Icon } from '@/ui/icon';
import { Button, IconBadge, Segmented, Text, TextField } from '@/ui/primitives';
import { CATEGORY_COLORS, colorLabel, iconLabel, radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

export default function CategoryFormScreen() {
  const params = useLocalSearchParams<{ id?: string; kind?: CategoryKind }>();
  const id = params.id;
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();

  const [kind, setKind] = useState<CategoryKind>(params.kind ?? 'expense');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string>('sparkles');
  const [color, setColor] = useState<string>(CATEGORY_COLORS[0]);
  const [bucket, setBucket] = useState<Bucket | 'auto'>('auto');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    listCategories(db, { includeArchived: true }).then((all) => {
      const c = all.find((x) => x.id === id);
      if (!c) return;
      setKind(c.kind);
      setName(c.name);
      setIcon(c.icon);
      setColor(c.color);
    });
    getCategoryBucket(db, id).then((b) => setBucket(b ?? 'auto'));
  }, [db, id]);

  async function save() {
    setSaving(true);
    try {
      const savedId = await saveCategory(db, { name, kind, icon, color }, id);
      if (kind === 'expense') await setCategoryBucket(db, savedId, bucket === 'auto' ? null : bucket);
      toast({ message: id ? 'Category updated' : 'Category added' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save category', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmArchive() {
    if (!id) return;
    Alert.alert('Hide this category?', 'Past transactions keep it. It just won’t appear when you add new ones.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Hide',
        style: 'destructive',
        onPress: async () => {
          try {
            await archiveCategory(db, id);
            toast({ message: 'Category hidden' });
            router.back();
          } catch (e) {
            Alert.alert('Could not hide category', e instanceof Error ? e.message : String(e));
          }
        },
      },
    ]);
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: id ? 'Edit category' : `New ${kind === 'expense' ? 'spending' : 'income'} category` }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.preview}>
          <IconBadge icon={icon} color={color} size={64} />
          <Text variant="headline">{name.trim() || 'Category name'}</Text>
        </View>

        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Pets" maxLength={40} autoFocus={!id} />

        {kind === 'expense' && (
          <View style={styles.bucket}>
            <Text variant="caption" tone="muted">
              Counts towards (50/30/20)
            </Text>
            <Segmented
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'need', label: 'Need' },
                { value: 'want', label: 'Want' },
                { value: 'savings', label: 'Savings' },
              ]}
              value={bucket}
              onChange={setBucket}
            />
            <Text variant="caption" tone="subtle">
              {bucket === 'auto'
                ? `Auto counts it as ${BUCKET_LABEL[defaultBucket(id ?? '')].toLowerCase()}.`
                : bucket === 'need'
                  ? 'Essentials you can’t skip: rent, groceries, bills, EMIs.'
                  : bucket === 'want'
                    ? 'Nice to have: eating out, shopping, entertainment.'
                    : 'Money put away: investments, deposits, savings.'}
            </Text>
          </View>
        )}

        <Text variant="caption" tone="muted">
          Colour
        </Text>
        <View style={styles.colors}>
          {CATEGORY_COLORS.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="radio"
              accessibilityState={{ checked: color === c }}
              accessibilityLabel={colorLabel(c)}
              onPress={() => setColor(c)}
              style={[styles.color, { backgroundColor: c, borderColor: color === c ? t.text : 'transparent' }]}>
              {color === c && <Icon name="check" size={16} color="#FFFFFF" strokeWidth={3} />}
            </Pressable>
          ))}
        </View>

        <Text variant="caption" tone="muted">
          Icon
        </Text>
        <View style={styles.icons}>
          {CATEGORY_ICON_CHOICES.map((name) => {
            const selected = icon === name;
            return (
              <Pressable
                key={name}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={iconLabel(name)}
                onPress={() => setIcon(name)}
                style={[styles.iconCell, { backgroundColor: selected ? `${color}22` : t.surface, borderColor: selected ? color : t.border }]}>
                <Icon name={name} size={22} color={selected ? color : t.textMuted} />
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {id && <Button title="Hide" icon="trash-2" variant="danger" onPress={confirmArchive} style={styles.hide} />}
        <Button title={id ? 'Save' : 'Add category'} onPress={save} loading={saving} disabled={name.trim() === ''} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.huge },
  bucket: { gap: space.xs + 2 },
  preview: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  color: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  iconCell: { width: 52, height: 52, borderRadius: radius.md, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  hide: { paddingHorizontal: space.lg },
});
