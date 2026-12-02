/**
 * Material You colours on Android 12+, read through @expo/ui's Material 3
 * palette. It resolves the wallpaper colours to real hex strings, unlike
 * `PlatformColor('@android:color/system_accent1_…')`, which yields opaque
 * values that cannot be tinted, blended or given an alpha in JS (the app
 * does that for badges, tab indicators and navigation colours).
 */
import { Platform } from 'react-native';

import { toHex6 } from '@/ui/color';

import type { DynamicAccentColors } from './dynamic-colors';

export type { DynamicAccentColors } from './dynamic-colors';

type MaterialModule = {
  isDynamicColorAvailable: boolean;
  getMaterialColors: (options: { scheme: 'light' | 'dark' }) => Record<string, string>;
};

let material: MaterialModule | null | undefined;

function loadMaterial(): MaterialModule | null {
  if (material !== undefined) return material;
  try {
    // Loaded lazily: the native module is missing in some runtimes (e.g. an old dev client), and requiring it would throw.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@expo/ui/jetpack-compose') as MaterialModule;
    material = typeof mod.getMaterialColors === 'function' ? mod : null;
  } catch {
    material = null;
  }
  return material;
}

export function isDynamicColorSupported(): boolean {
  return typeof Platform.Version === 'number' && Platform.Version >= 31 && loadMaterial()?.isDynamicColorAvailable === true;
}

const cache = new Map<'light' | 'dark', DynamicAccentColors | null>();

export function getDynamicAccentColors(scheme: 'light' | 'dark'): DynamicAccentColors | null {
  if (cache.has(scheme)) return cache.get(scheme)!;
  let colors: DynamicAccentColors | null = null;
  if (isDynamicColorSupported()) {
    try {
      const m = loadMaterial()!.getMaterialColors({ scheme });
      const primary = toHex6(m.primary, '');
      const onPrimary = toHex6(m.onPrimary, '');
      const primaryContainer = toHex6(m.primaryContainer, '');
      const onPrimaryContainer = toHex6(m.onPrimaryContainer, '');
      if (primary && onPrimary && primaryContainer && onPrimaryContainer) colors = { primary, onPrimary, primaryContainer, onPrimaryContainer };
    } catch {
      colors = null;
    }
  }
  cache.set(scheme, colors);
  return colors;
}

export function refreshDynamicColors(): void {
  cache.clear();
}
