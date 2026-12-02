import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { deleteGoal, listGoals, saveGoal } from '@/db/planning-repository';
import { addDays, todayIso } from '@/domain/dates';
import { currencySymbol, minorToPlain, parseAmountToMinor } from '@/domain/money';
import { useSettings } from '@/features/settings/settings-context';
import { KeyboardView } from '@/ui/keyboard-view';
import { DateField } from '@/ui/date-field';
import { Icon, type IconName } from '@/ui/icon';
import { Button, Card, IconBadge, ListRow, Text, TextField } from '@/ui/primitives';
import { CATEGORY_COLORS, colorLabel, iconLabel, radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const GOAL_ICONS: IconName[] = ['plane', 'house', 'car', 'smartphone', 'graduation-cap', 'heart', 'gift', 'shield', 'piggy-bank', 'sparkles', 'baby', 'bike'];

export default function GoalFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { currency } = useSettings();

  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string>('plane');
  const [color, setColor] = useState<string>(CATEGORY_COLORS[6]);
  const [targetText, setTargetText] = useState('');
  const [savedText, setSavedText] = useState('');
  const [hasDate, setHasDate] = useState(true);
  const [targetDate, setTargetDate] = useState(() => addDays(todayIso(), 180));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!id) return;
    listGoals(db).then((goals) => {
      const g = goals.find((x) => x.id === id);
      if (!g) return;
      setName(g.name);
      setIcon(g.icon);
      setColor(g.color);
      setTargetText(minorToPlain(g.targetMinor));
      setSavedText(g.savedMinor ? minorToPlain(g.savedMinor) : '');
      setHasDate(g.targetDate !== null);
      if (g.targetDate) setTargetDate(g.targetDate);
    });
  }, [db, id]);

  const target = parseAmountToMinor(targetText);
  const saved = savedText.trim() === '' ? 0 : parseAmountToMinor(savedText);
  const valid = name.trim() !== '' && target !== null && target > 0 && saved !== null && saved >= 0;

  async function save() {
    if (!valid) return;
    setSaving(true);
    try {
      await saveGoal(db, { name, icon, color, targetMinor: target!, targetDate: hasDate ? targetDate : null, savedMinor: saved! }, id);
      toast({ message: id ? 'Goal updated' : 'Goal created' });
      router.back();
    } catch (e) {
      setSaving(false);
      Alert.alert('Could not save goal', e instanceof Error ? e.message : String(e));
    }
  }

  function confirmDelete() {
    if (!id) return;
    Alert.alert('Delete this goal?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteGoal(db, id);
          toast({ message: 'Goal deleted' });
          router.back();
        },
      },
    ]);
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <Stack.Screen options={{ title: id ? 'Edit goal' : 'New goal' }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.preview}>
          <IconBadge icon={icon} color={color} size={64} />
        </View>
        <TextField label="Goal" value={name} onChangeText={setName} placeholder="e.g. Goa trip" maxLength={60} autoFocus={!id} />
        <TextField label="Target amount" large prefix={currencySymbol(currency)} value={targetText} onChangeText={setTargetText} placeholder="0" keyboardType="decimal-pad" />
        <TextField label="Already saved (optional)" prefix={currencySymbol(currency)} value={savedText} onChangeText={setSavedText} placeholder="0" keyboardType="decimal-pad" />
        <Card>
          <ListRow
            title="Target date"
            subtitle={hasDate ? 'Finora shows how much to save each month' : 'No deadline'}
            right={<Switch value={hasDate} onValueChange={setHasDate} trackColor={{ true: t.primary, false: t.borderStrong }} thumbColor="#FFFFFF" accessibilityLabel="Has a target date" />}
          />
          {hasDate && <DateField label="Reach it by" value={targetDate} onChange={setTargetDate} quickPicks={false} />}
        </Card>
        <Text variant="caption" tone="muted">
          Icon
        </Text>
        <View style={styles.wrap}>
          {GOAL_ICONS.map((name) => (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityState={{ checked: icon === name }}
              accessibilityLabel={iconLabel(name)}
              onPress={() => setIcon(name)}
              style={[styles.iconCell, { backgroundColor: icon === name ? `${color}22` : t.surface, borderColor: icon === name ? color : t.border }]}>
              <Icon name={name} size={22} color={icon === name ? color : t.textMuted} />
            </Pressable>
          ))}
        </View>
        <Text variant="caption" tone="muted">
          Colour
        </Text>
        <View style={styles.wrap}>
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
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md, borderColor: t.border }]}>
        {id && <Button title="Delete" icon="trash-2" variant="danger" onPress={confirmDelete} style={styles.deleteButton} />}
        <Button title={id ? 'Save' : 'Create goal'} onPress={save} disabled={!valid} loading={saving} style={styles.flex} />
      </View>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  preview: { alignItems: 'center' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  iconCell: { width: 52, height: 52, borderRadius: radius.md, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  color: { width: 36, height: 36, borderRadius: 18, borderWidth: 3, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
  deleteButton: { paddingHorizontal: space.lg },
});
