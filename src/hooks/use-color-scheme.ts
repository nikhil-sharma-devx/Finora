import { useColorScheme as useSystemColorScheme, type ColorSchemeName } from 'react-native';

import { useThemePreference } from '@/features/theme/theme-preference';

/**
 * The colour scheme the app is shown in: the user's Light / Dark choice from
 * Settings, or the system setting when they chose "System".
 */
export function useColorScheme(): ColorSchemeName | null {
  const system = useSystemColorScheme();
  const { appearance } = useThemePreference();
  return appearance === 'system' ? system : appearance;
}
