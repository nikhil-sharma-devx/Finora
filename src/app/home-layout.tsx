import { Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { DEFAULT_HOME_LAYOUT, HOME_SECTIONS, loadHomeLayout, moveItem, saveHomeLayout, type HomeLayoutItem } from '@/features/home/home-layout';
import { Button, Card, Divider, IconBadge, IconButton, Screen, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

/** Choose which sections Home shows, and in what order. Changes apply straight away. */
export default function HomeLayoutScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const [layout, setLayout] = useState<HomeLayoutItem[] | null>(null);

  useEffect(() => {
    loadHomeLayout(db).then(setLayout);
  }, [db]);

  function update(next: HomeLayoutItem[]) {
    setLayout(next);
    void saveHomeLayout(db, next);
  }

  if (!layout) return null;
  const info = new Map(HOME_SECTIONS.map((s) => [s.id, s]));

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Customise Home' }} />
      <Text variant="caption" tone="muted">
        Switch off what you don’t need and move what matters most to the top. The month summary always stays first.
      </Text>
      <Card padded={false}>
        {layout.map((item, i) => {
          const section = info.get(item.id);
          if (!section) return null;
          return (
            <View key={item.id}>
              {i > 0 && <Divider />}
              <View style={styles.row}>
                <IconBadge icon={section.icon} color={item.visible ? t.primary : t.textMuted} size={34} />
                <View style={styles.flex}>
                  <Text variant="label" tone={item.visible ? undefined : 'muted'}>
                    {section.title}
                  </Text>
                  <Text variant="caption" tone="subtle" numberOfLines={1}>
                    {section.hint}
                  </Text>
                </View>
                <IconButton icon="chevron-up" label={`Move ${section.title} up`} size={32} variant="plain" onPress={() => update(moveItem(layout, i, -1))} />
                <IconButton icon="chevron-down" label={`Move ${section.title} down`} size={32} variant="plain" onPress={() => update(moveItem(layout, i, 1))} />
                <Switch
                  value={item.visible}
                  onValueChange={(visible) => update(layout.map((x) => (x.id === item.id ? { ...x, visible } : x)))}
                  accessibilityLabel={`Show ${section.title}`}
                  trackColor={{ true: t.primary, false: t.border }}
                />
              </View>
            </View>
          );
        })}
      </Card>
      <Button title="Reset to default" variant="ghost" onPress={() => update(DEFAULT_HOME_LAYOUT)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
});
