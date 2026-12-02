/**
 * Finora design tokens. Every colour, size and type style in the app comes
 * from here; screens never hard-code them.
 */
import { useSyncExternalStore } from 'react';
import { AppState, Platform, type TextStyle, type ViewStyle } from 'react-native';

import { resolveAccent } from '@/features/theme/accents';
import { refreshDynamicColors } from '@/features/theme/dynamic-colors';
import { useThemePreference, type AccentId } from '@/features/theme/theme-preference';
import { useColorScheme } from '@/hooks/use-color-scheme';

const light = {
  background: '#F3F5F4',
  surface: '#FFFFFF',
  surfaceAlt: '#EDF1EF',
  border: '#E2E8E5',
  borderStrong: '#C9D3CF',
  text: '#0C1A17',
  textMuted: '#56665F',
  textSubtle: '#8A9893',
  primary: '#0F766E',
  primaryPressed: '#0B5F58',
  primarySoft: '#DDF1EE',
  onPrimary: '#FFFFFF',
  expense: '#D93F45',
  expenseSoft: '#FCE9EA',
  income: '#15803D',
  incomeSoft: '#E3F4E8',
  warning: '#B45309',
  warningSoft: '#FDF0DC',
  overlay: 'rgba(8, 20, 18, 0.45)',
  hero: '#0F766E',
  heroText: '#FFFFFF',
  heroMuted: 'rgba(255,255,255,0.75)',
};

export type Palette = typeof light;

const dark: Palette = {
  background: '#090F0E',
  surface: '#111917',
  surfaceAlt: '#18221F',
  border: '#202C29',
  borderStrong: '#2D3C38',
  text: '#E9F1EF',
  textMuted: '#9AADA8',
  textSubtle: '#6B7D78',
  primary: '#2DD4BF',
  primaryPressed: '#5EEAD4',
  primarySoft: '#0E2C28',
  onPrimary: '#03201C',
  expense: '#FF6B6E',
  expenseSoft: '#341A1C',
  income: '#4ADE80',
  incomeSoft: '#102A1A',
  warning: '#F5A524',
  warningSoft: '#33260E',
  overlay: 'rgba(0, 0, 0, 0.6)',
  hero: '#0F3B37',
  heroText: '#E9F1EF',
  heroMuted: 'rgba(233,241,239,0.7)',
};

/** The default (Finora teal) palettes. Prefer `useTheme()`, which applies the user's accent. */
export const palettes = { light, dark };

// Material You colours can change while the app is in the background (new
// wallpaper), so they are re-read each time the app returns to the foreground.
let dynamicVersion = 0;
const dynamicListeners = new Set<() => void>();
let appStateHooked = false;
function subscribeDynamic(listener: () => void): () => void {
  if (!appStateHooked) {
    appStateHooked = true;
    AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      refreshDynamicColors();
      paletteCache.clear();
      dynamicVersion++;
      dynamicListeners.forEach((l) => l());
    });
  }
  dynamicListeners.add(listener);
  return () => {
    dynamicListeners.delete(listener);
  };
}
const getDynamicVersion = () => dynamicVersion;

const paletteCache = new Map<string, Palette>();

/** The full palette for a scheme and accent. Results are cached, so the same object is returned each time. */
export function buildPalette(scheme: 'light' | 'dark', accent: AccentId): Palette {
  const key = `${scheme}|${accent}`;
  let palette = paletteCache.get(key);
  if (!palette) {
    palette = { ...(scheme === 'dark' ? dark : light), ...resolveAccent(accent, scheme) };
    paletteCache.set(key, palette);
  }
  return palette;
}

/** The current colours: light or dark (system or the user's choice) with the user's accent. */
export function useTheme(): Palette {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const { accent } = useThemePreference();
  // Subscribing re-renders on foreground when Material You colours may have changed.
  useSyncExternalStore(subscribeDynamic, getDynamicVersion, getDynamicVersion);
  return buildPalette(scheme, accent);
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export type TextVariant = 'display' | 'title' | 'headline' | 'body' | 'bodyStrong' | 'label' | 'caption' | 'overline';

export const type: Record<TextVariant, TextStyle> = {
  display: { fontFamily: fonts.bold, fontSize: 34, lineHeight: 40, letterSpacing: -0.6 },
  title: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  headline: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  overline: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.8, textTransform: 'uppercase' },
};

/** Soft card shadow; Android uses elevation. */
export const elevation: Record<'card' | 'raised', ViewStyle> = {
  card: Platform.select({
    android: { elevation: 1 },
    default: { shadowColor: '#0C1A17', shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 } },
  })!,
  raised: Platform.select({
    android: { elevation: 6 },
    default: { shadowColor: '#0C1A17', shadowOpacity: 0.16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  })!,
};

/** Height of the native bottom tab bar, so content and floating buttons clear it. */
export const TAB_BAR_INSET = Platform.select({ ios: 50, android: 80 }) ?? 0;

/** Colours offered for custom categories. */
export const CATEGORY_COLORS = [
  '#F97316', '#EF4444', '#EC4899', '#A855F7', '#6366F1', '#3B82F6', '#0EA5E9', '#06B6D4',
  '#14B8A6', '#10B981', '#84CC16', '#EAB308', '#B45309', '#64748B', '#78716C', '#0F766E',
] as const;

/** Spoken names for the colours above (screen readers would otherwise read hex codes). */
const COLOR_NAMES: Record<string, string> = {
  '#F97316': 'Orange', '#EF4444': 'Red', '#EC4899': 'Pink', '#A855F7': 'Purple',
  '#6366F1': 'Indigo', '#3B82F6': 'Blue', '#0EA5E9': 'Sky blue', '#06B6D4': 'Cyan',
  '#14B8A6': 'Teal', '#10B981': 'Green', '#84CC16': 'Lime', '#EAB308': 'Yellow',
  '#B45309': 'Brown', '#64748B': 'Slate grey', '#78716C': 'Stone grey', '#0F766E': 'Dark teal',
};

export function colorLabel(hex: string): string {
  return `${COLOR_NAMES[hex.toUpperCase()] ?? 'Custom'} colour`;
}

/** "shopping-basket" -> "Shopping basket icon", for screen readers. */
export function iconLabel(name: string): string {
  const words = name.replace(/-/g, ' ');
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} icon`;
}
