import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { TOOL_GROUPS, TOOLS } from '@/features/tools/registry';
import { Card, Divider, IconBadge, ListRow, Screen, SectionHeader, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';

export default function ToolsHubScreen() {
  const t = useTheme();
  return (
    <Screen edges={[]}>
      <Text tone="muted">Small tools that help you understand and grow your money. Open any of them whenever you need.</Text>
      {TOOL_GROUPS.map((group) => (
        <View key={group.id} style={styles.group}>
          <SectionHeader title={group.title} />
          <Card padded={false} style={styles.card}>
            {TOOLS.filter((tool) => tool.group === group.id).map((tool, i) => (
              <View key={tool.id}>
                {i > 0 && <Divider inset={52} />}
                <ListRow
                  left={<IconBadge icon={tool.icon} color={t.primary} />}
                  title={tool.title}
                  subtitle={tool.subtitle}
                  chevron
                  onPress={() => router.push(tool.href as Href)}
                />
              </View>
            ))}
          </Card>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  card: { paddingHorizontal: space.lg, gap: 0 },
});
