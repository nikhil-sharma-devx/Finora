/**
 * Accent colours the user can pick. An accent drives the primary colour,
 * its pressed and soft variants, the text on it, and the hero cards. Each
 * curated accent is hand-tuned for both light and dark so text on it stays
 * readable (WCAG AA); Material You is derived from the wallpaper palette.
 */
import { mix, withAlpha } from '@/ui/color';

import { getDynamicAccentColors, isDynamicColorSupported } from './dynamic-colors';
import type { AccentId } from './theme-preference';

export interface AccentColors {
  primary: string;
  primaryPressed: string;
  primarySoft: string;
  onPrimary: string;
  hero: string;
  heroText: string;
  heroMuted: string;
}

type Scheme = 'light' | 'dark';

const LIGHT_HERO_TEXT = '#FFFFFF';
const DARK_HERO_TEXT = '#E9F1EF';

function curated(light: Omit<AccentColors, 'heroText' | 'heroMuted'>, dark: Omit<AccentColors, 'heroText' | 'heroMuted'>): Record<Scheme, AccentColors> {
  return {
    light: { ...light, heroText: LIGHT_HERO_TEXT, heroMuted: 'rgba(255,255,255,0.75)' },
    dark: { ...dark, heroText: DARK_HERO_TEXT, heroMuted: 'rgba(233,241,239,0.7)' },
  };
}

export const CURATED_ACCENTS: Record<Exclude<AccentId, 'dynamic'>, Record<Scheme, AccentColors>> = {
  teal: curated(
    { primary: '#0F766E', primaryPressed: '#0B5F58', primarySoft: '#DDF1EE', onPrimary: '#FFFFFF', hero: '#0F766E' },
    { primary: '#2DD4BF', primaryPressed: '#5EEAD4', primarySoft: '#0E2C28', onPrimary: '#03201C', hero: '#0F3B37' },
  ),
  indigo: curated(
    { primary: '#4F46E5', primaryPressed: '#4338CA', primarySoft: '#E7E6FD', onPrimary: '#FFFFFF', hero: '#4338CA' },
    { primary: '#A5B4FC', primaryPressed: '#C7D2FE', primarySoft: '#1E1F45', onPrimary: '#13154A', hero: '#272A63' },
  ),
  ocean: curated(
    { primary: '#1D4ED8', primaryPressed: '#1E40AF', primarySoft: '#E0E9FC', onPrimary: '#FFFFFF', hero: '#1D4ED8' },
    { primary: '#7CB0FF', primaryPressed: '#A9CBFF', primarySoft: '#0F2240', onPrimary: '#06193A', hero: '#14305C' },
  ),
  violet: curated(
    { primary: '#7C3AED', primaryPressed: '#6D28D9', primarySoft: '#EEE5FD', onPrimary: '#FFFFFF', hero: '#6D28D9' },
    { primary: '#C4A5FF', primaryPressed: '#DCC8FF', primarySoft: '#251A3E', onPrimary: '#1F0B47', hero: '#35215E' },
  ),
  berry: curated(
    { primary: '#BE185D', primaryPressed: '#9D174D', primarySoft: '#FBE4EF', onPrimary: '#FFFFFF', hero: '#9D174D' },
    { primary: '#F9A8D4', primaryPressed: '#FBCFE8', primarySoft: '#381328', onPrimary: '#3B0A24', hero: '#4C1733' },
  ),
  graphite: curated(
    { primary: '#334155', primaryPressed: '#1E293B', primarySoft: '#E3E8EF', onPrimary: '#FFFFFF', hero: '#1E293B' },
    { primary: '#CBD5E1', primaryPressed: '#E2E8F0', primarySoft: '#1E2733', onPrimary: '#0F172A', hero: '#243041' },
  ),
};

export interface AccentOption {
  id: AccentId;
  label: string;
  /** Swatch shown in the picker (the light-mode primary). */
  swatch: string;
}

export const ACCENT_OPTIONS: readonly AccentOption[] = [
  { id: 'teal', label: 'Finora teal', swatch: CURATED_ACCENTS.teal.light.primary },
  { id: 'indigo', label: 'Indigo', swatch: CURATED_ACCENTS.indigo.light.primary },
  { id: 'ocean', label: 'Ocean', swatch: CURATED_ACCENTS.ocean.light.primary },
  { id: 'violet', label: 'Violet', swatch: CURATED_ACCENTS.violet.light.primary },
  { id: 'berry', label: 'Berry', swatch: CURATED_ACCENTS.berry.light.primary },
  { id: 'graphite', label: 'Graphite', swatch: CURATED_ACCENTS.graphite.light.primary },
];

export function accentLabel(id: AccentId): string {
  if (id === 'dynamic') return 'Dynamic (Material You)';
  return ACCENT_OPTIONS.find((o) => o.id === id)?.label ?? 'Finora teal';
}

/** Whether "Dynamic (Material You)" can be offered on this device. */
export function canUseDynamicAccent(): boolean {
  return isDynamicColorSupported();
}

/** Material You: tone 40/80 primary, container tones for the soft fill and the dark hero. */
function dynamicAccent(scheme: Scheme): AccentColors | null {
  const m = getDynamicAccentColors(scheme);
  if (!m) return null;
  if (scheme === 'light') {
    return {
      primary: m.primary,
      primaryPressed: mix(m.primary, '#000000', 0.18),
      primarySoft: m.primaryContainer,
      onPrimary: m.onPrimary,
      hero: m.primary,
      heroText: m.onPrimary,
      heroMuted: withAlpha(m.onPrimary, 0.75) as string,
    };
  }
  return {
    primary: m.primary,
    primaryPressed: mix(m.primary, '#FFFFFF', 0.25),
    primarySoft: mix(m.primaryContainer, '#000000', 0.35),
    onPrimary: m.onPrimary,
    hero: m.primaryContainer,
    heroText: m.onPrimaryContainer,
    heroMuted: withAlpha(m.onPrimaryContainer, 0.72) as string,
  };
}

/** Resolves an accent to concrete colours, falling back to Finora teal where Material You is unavailable. */
export function resolveAccent(id: AccentId, scheme: Scheme): AccentColors {
  if (id === 'dynamic') return dynamicAccent(scheme) ?? CURATED_ACCENTS.teal[scheme];
  return CURATED_ACCENTS[id][scheme];
}
