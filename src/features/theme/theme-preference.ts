/**
 * The user's appearance and accent choice, held in a tiny module-level store
 * so `useTheme()` and `useColorScheme()` can read it anywhere, including the
 * root layout, which renders outside the database and settings providers.
 * SettingsProvider loads it from the settings table at startup and saves
 * changes back.
 */
import { useSyncExternalStore } from 'react';
import { Appearance as RNAppearance, Platform } from 'react-native';

export type AppearanceMode = 'system' | 'light' | 'dark';

export const ACCENT_IDS = ['teal', 'dynamic', 'indigo', 'ocean', 'violet', 'berry', 'graphite'] as const;
export type AccentId = (typeof ACCENT_IDS)[number];

export interface ThemePreference {
  appearance: AppearanceMode;
  accent: AccentId;
}

export const DEFAULT_THEME_PREFERENCE: ThemePreference = { appearance: 'system', accent: 'teal' };

export const THEME_SETTING_KEYS = { appearance: 'theme_appearance', accent: 'theme_accent' } as const;

export function parseAppearance(value: string | null | undefined): AppearanceMode {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function parseAccent(value: string | null | undefined): AccentId {
  return (ACCENT_IDS as readonly string[]).includes(value ?? '') ? (value as AccentId) : 'teal';
}

let current: ThemePreference = DEFAULT_THEME_PREFERENCE;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getThemePreference(): ThemePreference {
  return current;
}

/** Applies a preference everywhere at once (React state, native pickers, alerts and system bars). */
export function setThemePreference(next: Partial<ThemePreference>): void {
  const merged = { ...current, ...next };
  if (merged.appearance === current.appearance && merged.accent === current.accent) return;
  const appearanceChanged = merged.appearance !== current.appearance;
  current = merged;
  if (appearanceChanged && Platform.OS !== 'web') {
    try {
      // Makes native UI (date pickers, alerts, keyboard) follow the in-app choice too.
      RNAppearance.setColorScheme(merged.appearance === 'system' ? 'unspecified' : merged.appearance);
    } catch {
      // Older native runtimes without the override: the app's own colours still follow the choice.
    }
  }
  listeners.forEach((l) => l());
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getThemePreference, getThemePreference);
}
