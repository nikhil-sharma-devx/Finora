/**
 * The weekly food delivery cap. A spend counts as food delivery when its note contains one of the cap's
 * keywords (Swiggy, Zomato...). Finora has no delivery category (only "Food & Dining", which also holds
 * restaurant bills and groceries), so the whole category is NOT counted; the note decides. Pure rules, no I/O.
 */
import { addDays, type IsoDate } from '@/domain/dates';

export const DEFAULT_FOOD_KEYWORDS: readonly string[] = ['Swiggy', 'Zomato', 'Blinkit', 'Zepto', 'Instamart', 'BigBasket', 'EatSure', 'Domino'];

export interface FoodCap {
  /** The weekly limit, in minor units. */
  capMinor: number;
  keywords: string[];
}

/** Nudges fire when spending first reaches 70% and again at 100% of the cap, once each per week. */
export const FOOD_CAP_THRESHOLDS = [0.7, 1] as const;

export function normalizeKeyword(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 30);
}

/** A saved cap, or null when none is set. A cap without keywords falls back to the defaults. */
export function parseFoodCap(raw: string | null): FoodCap | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<FoodCap>;
    const capMinor = Number(v.capMinor);
    if (!Number.isSafeInteger(capMinor) || capMinor <= 0) return null;
    const keywords = Array.isArray(v.keywords) ? dedupeKeywords(v.keywords.filter((k): k is string => typeof k === 'string')) : [];
    return { capMinor, keywords: keywords.length > 0 ? keywords : [...DEFAULT_FOOD_KEYWORDS] };
  } catch {
    return null;
  }
}

export function dedupeKeywords(keywords: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const k of keywords.map(normalizeKeyword)) {
    if (k === '' || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    result.push(k);
  }
  return result;
}

/** Whether a transaction note is food delivery. */
export function matchesKeywords(note: string, keywords: readonly string[]): boolean {
  const text = note.toLowerCase();
  return keywords.some((k) => k.trim() !== '' && text.includes(k.toLowerCase()));
}

/** Monday to Sunday (IST calendar dates) of the week containing `today`. */
export function weekRange(today: IsoDate): { start: IsoDate; end: IsoDate } {
  const [y, m, d] = today.split('-').map(Number);
  const daysSinceMonday = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const start = addDays(today, -daysSinceMonday);
  return { start, end: addDays(start, 6) };
}

/** Days left in the week including today (Sunday = 1). */
export function daysLeftInWeek(today: IsoDate): number {
  const { end } = weekRange(today);
  const [y, m, d] = today.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  return Math.round((new Date(ey, em - 1, ed).getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000) + 1;
}

/** The threshold to nudge for now, or null when nothing new was crossed since the last nudge. */
export function foodCapNudge(ratio: number, lastAlerted: number): number | null {
  const crossed = FOOD_CAP_THRESHOLDS.filter((t) => ratio >= t && t > lastAlerted);
  return crossed.length > 0 ? crossed[crossed.length - 1] : null;
}

export type CapTone = 'ok' | 'warning' | 'over';

export function capTone(ratio: number): CapTone {
  return ratio >= 1 ? 'over' : ratio >= 0.7 ? 'warning' : 'ok';
}

export function capMessage(spentMinor: number, capMinor: number, daysLeft: number, format: (minor: number) => string): string {
  if (spentMinor >= capMinor) return `Over the cap by ${format(spentMinor - capMinor)}`;
  const left = capMinor - spentMinor;
  return `${format(left)} left for ${daysLeft} more day${daysLeft === 1 ? '' : 's'}`;
}
