/**
 * Small colour helpers for the theme. Every palette colour is a plain hex
 * string (accents included, even Material You ones), so these are safe to use
 * on anything `useTheme()` returns.
 */
import type { ColorValue } from 'react-native';

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value);
}

/** "#abc", "#aabbcc" or "#aabbccdd" to [r, g, b, a] (0-255, alpha 0-1). Null for anything else. */
export function parseHex(value: string): [number, number, number, number] | null {
  if (!HEX.test(value)) return null;
  let hex = value.slice(1);
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), hex.length === 8 ? n(6) / 255 : 1];
}

const to2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0').toUpperCase();

/** Normalises any hex colour to opaque "#RRGGBB" (drops alpha), or returns `fallback`. */
export function toHex6(value: ColorValue | null | undefined, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const rgba = parseHex(value);
  return rgba ? `#${to2(rgba[0])}${to2(rgba[1])}${to2(rgba[2])}` : fallback;
}

/** Mixes `color` towards `target` by `amount` (0 = color, 1 = target). Both must be hex. */
export function mix(color: string, target: string, amount: number): string {
  const a = parseHex(color);
  const b = parseHex(target);
  if (!a || !b) return color;
  const ch = (i: number) => a[i] + (b[i] - a[i]) * amount;
  return `#${to2(ch(0))}${to2(ch(1))}${to2(ch(2))}`;
}

/**
 * The colour at an opacity, for soft tints like icon badges. Non-hex inputs
 * (named colours, `PlatformColor` objects) cannot be blended in JS, so they
 * return `fallback` instead of producing an invalid colour string.
 */
export function withAlpha(color: ColorValue, alpha: number, fallback: ColorValue = 'transparent'): ColorValue {
  if (typeof color !== 'string') return fallback;
  const rgba = parseHex(color);
  if (!rgba) return fallback;
  return `#${to2(rgba[0])}${to2(rgba[1])}${to2(rgba[2])}${to2(alpha * rgba[3] * 255)}`;
}

/** WCAG relative luminance (0 = black, 1 = white). */
export function luminance(color: string): number {
  const rgba = parseHex(color);
  if (!rgba) return 0;
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(rgba[0]) + 0.7152 * lin(rgba[1]) + 0.0722 * lin(rgba[2]);
}

/** WCAG contrast ratio between two hex colours (1-21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
