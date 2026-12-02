import { Stack } from 'expo-router';

import { fonts, useTheme } from '@/ui/theme';

/** Every tool is a normal screen with a header; each sets its own title with `<Stack.Screen options={{ title }} />`. */
export default function ToolsLayout() {
  const t = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: t.background },
        headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17 },
        headerTintColor: t.text,
        contentStyle: { backgroundColor: t.background },
      }}>
      <Stack.Screen name="index" options={{ title: 'Tools' }} />
    </Stack>
  );
}
