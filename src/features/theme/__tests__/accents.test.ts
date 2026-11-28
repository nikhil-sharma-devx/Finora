import { archiveWarning } from '@/features/accounts/archive-warning';
import { contrastRatio, isHexColor, mix, toHex6, withAlpha } from '@/ui/color';
import { buildPalette, palettes } from '@/ui/theme';

import { ACCENT_OPTIONS, CURATED_ACCENTS, resolveAccent } from '../accents';
import { parseAccent, parseAppearance } from '../theme-preference';

describe('accent colours', () => {
  const schemes = ['light', 'dark'] as const;

  it.each(Object.keys(CURATED_ACCENTS))('%s keeps text readable in light and dark', (id) => {
    for (const scheme of schemes) {
      const a = CURATED_ACCENTS[id as keyof typeof CURATED_ACCENTS][scheme];
      const bg = palettes[scheme].background;
      // Buttons: label on the accent.
      expect(contrastRatio(a.onPrimary, a.primary)).toBeGreaterThanOrEqual(4.5);
      // Hero cards: text on the hero.
      expect(contrastRatio(a.heroText, a.hero)).toBeGreaterThanOrEqual(4.5);
      // Accent-coloured text and selected chips.
      expect(contrastRatio(a.primary, bg)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(a.primary, a.primarySoft)).toBeGreaterThanOrEqual(3);
      for (const c of [a.primary, a.primaryPressed, a.primarySoft, a.onPrimary, a.hero, a.heroText]) expect(isHexColor(c)).toBe(true);
    }
  });

  it('teal is the default and matches the original palette', () => {
    expect(buildPalette('light', 'teal')).toEqual(palettes.light);
    expect(buildPalette('dark', 'teal')).toEqual(palettes.dark);
    expect(ACCENT_OPTIONS[0].id).toBe('teal');
  });

  it('falls back to teal where Material You is unavailable (iOS, web, tests)', () => {
    expect(resolveAccent('dynamic', 'light')).toEqual(CURATED_ACCENTS.teal.light);
  });

  it('applies an accent over the neutral palette', () => {
    const p = buildPalette('dark', 'violet');
    expect(p.primary).toBe(CURATED_ACCENTS.violet.dark.primary);
    expect(p.background).toBe(palettes.dark.background);
    expect(buildPalette('dark', 'violet')).toBe(p); // cached, stable identity
  });

  it('parses stored preferences defensively', () => {
    expect(parseAppearance('dark')).toBe('dark');
    expect(parseAppearance('purple')).toBe('system');
    expect(parseAccent('ocean')).toBe('ocean');
    expect(parseAccent(null)).toBe('teal');
  });
});

describe('colour helpers', () => {
  it('normalises, mixes and fades hex colours, and refuses what it cannot blend', () => {
    expect(toHex6('#0f766eff', '#000000')).toBe('#0F766E');
    expect(toHex6('red', '#000000')).toBe('#000000');
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(withAlpha('#0F766E', 0.12)).toBe('#0F766E1F');
    expect(withAlpha('#0F766ECC', 1)).toBe('#0F766ECC');
    expect(withAlpha({ semantic: ['label'] } as never, 0.12, '#EEEEEE')).toBe('#EEEEEE');
    expect(Math.round(contrastRatio('#000000', '#FFFFFF'))).toBe(21);
  });
});

describe('archive warning', () => {
  it('warns when money is still in or owed on the account', () => {
    expect(archiveWarning({ type: 'bank', balanceMinor: 0 }, '₹0.00')).not.toMatch(/net worth/);
    expect(archiveWarning({ type: 'bank', balanceMinor: 250000 }, '₹2,500.00')).toMatch(/^This account still has ₹2,500.00\. .*net worth/);
    expect(archiveWarning({ type: 'bank', balanceMinor: -1000 }, '₹10.00')).toMatch(/^This account is overdrawn by ₹10.00/);
    expect(archiveWarning({ type: 'credit_card', balanceMinor: -500000 }, '₹5,000.00')).toMatch(/^₹5,000.00 is still owed on this card/);
    expect(archiveWarning({ type: 'credit_card', balanceMinor: 2000 }, '₹20.00')).toMatch(/^This card is ₹20.00 in credit/);
  });
});
