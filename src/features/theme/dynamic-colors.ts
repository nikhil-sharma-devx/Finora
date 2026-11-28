/**
 * Material You (wallpaper-based) colours. Only Android 12+ has them; this
 * default implementation (iOS, web, tests) reports them as unavailable, and
 * the theme falls back to Finora teal.
 */
export interface DynamicAccentColors {
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
}

export function isDynamicColorSupported(): boolean {
  return false;
}

export function getDynamicAccentColors(_scheme: 'light' | 'dark'): DynamicAccentColors | null {
  return null;
}

/** Forgets cached colours, e.g. after the user changes wallpaper while the app was in the background. */
export function refreshDynamicColors(): void {}
