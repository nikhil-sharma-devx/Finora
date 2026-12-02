import type { IsoDate } from '@/domain/dates';

/** CIBIL and other Indian bureau scores run from 300 to 900. */
export const SCORE_MIN = 300;
export const SCORE_MAX = 900;

export interface CreditScoreEntry {
  id: string;
  score: number;
  recordedOn: IsoDate;
  reason: string;
}

export type ScoreBand = 'poor' | 'fair' | 'good' | 'excellent';

export const BAND_LABEL: Record<ScoreBand, string> = { poor: 'Needs work', fair: 'Fair', good: 'Good', excellent: 'Excellent' };

/** Rough bands; lenders set their own cut-offs. */
export function scoreBand(score: number): ScoreBand {
  if (score >= 750) return 'excellent';
  if (score >= 700) return 'good';
  if (score >= 650) return 'fair';
  return 'poor';
}

export function isValidScore(score: number): boolean {
  return Number.isInteger(score) && score >= SCORE_MIN && score <= SCORE_MAX;
}

/** Oldest first, so the trend reads left to right. */
export function sortByDate(entries: readonly CreditScoreEntry[]): CreditScoreEntry[] {
  return [...entries].sort((a, b) => a.recordedOn.localeCompare(b.recordedOn) || a.id.localeCompare(b.id));
}

/** Change of the latest reading against the one before it, or null with fewer than two readings. */
export function latestChange(entries: readonly CreditScoreEntry[]): { delta: number; from: CreditScoreEntry; to: CreditScoreEntry } | null {
  const sorted = sortByDate(entries);
  if (sorted.length < 2) return null;
  const to = sorted[sorted.length - 1];
  const from = sorted[sorted.length - 2];
  return { delta: to.score - from.score, from, to };
}

/** Points for a small line chart, scaled into a box (the y axis spans the readings, never the full 300 to 900). */
export function trendPoints(entries: readonly CreditScoreEntry[], width: number, height: number, pad = 6): { x: number; y: number }[] {
  const sorted = sortByDate(entries);
  if (sorted.length === 0) return [];
  const scores = sorted.map((e) => e.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const span = Math.max(max - min, 20);
  const mid = (max + min) / 2;
  const lo = mid - span / 2;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  return sorted.map((e, i) => ({
    x: pad + (sorted.length === 1 ? innerW / 2 : (i / (sorted.length - 1)) * innerW),
    y: pad + innerH - ((e.score - lo) / span) * innerH,
  }));
}

/** A reminder is on the 1st of every month. */
export const CIBIL_REMINDER_DAY = 1;
