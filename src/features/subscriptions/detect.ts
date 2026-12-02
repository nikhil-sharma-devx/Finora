/**
 * Finds subscriptions and other monthly payments hiding in your spending: the same merchant, paid about every
 * month, for about the same amount. It works on the transactions already in Finora (logged by hand, imported,
 * or captured from payment notifications). A direct SMS reader is not part of it.
 */
import { daysBetween } from '@/domain/credit-card';
import type { IsoDate } from '@/domain/dates';
import { merchantKey } from '@/domain/merchant';

export interface ExpenseLike {
  id: string;
  note: string;
  amountMinor: number;
  occurredOn: IsoDate;
}

/** Services people forget they pay for. Matching is by words in the payment's note. */
export const KNOWN_SERVICES: readonly { name: string; keywords: readonly string[] }[] = [
  { name: 'Netflix', keywords: ['netflix'] },
  { name: 'Spotify', keywords: ['spotify'] },
  { name: 'Hotstar / JioHotstar', keywords: ['hotstar', 'disney'] },
  { name: 'Amazon Prime', keywords: ['prime video', 'amazon prime', 'primevideo'] },
  { name: 'YouTube Premium', keywords: ['youtube', 'google youtube'] },
  { name: 'ChatGPT', keywords: ['chatgpt', 'openai'] },
  { name: 'Claude', keywords: ['anthropic', 'claude.ai'] },
  { name: 'Google One', keywords: ['google one', 'googleone', 'google storage'] },
  { name: 'iCloud / Apple', keywords: ['icloud', 'apple.com/bill', 'apple services', 'itunes'] },
  { name: 'Zee5', keywords: ['zee5'] },
  { name: 'SonyLIV', keywords: ['sonyliv', 'sony liv'] },
  { name: 'LinkedIn', keywords: ['linkedin'] },
  { name: 'Microsoft 365', keywords: ['microsoft', 'office 365'] },
  { name: 'Adobe', keywords: ['adobe'] },
  { name: 'Canva', keywords: ['canva'] },
  { name: 'Notion', keywords: ['notion'] },
  { name: 'Gym', keywords: ['gym', 'cult.fit', 'cultfit', 'fitness', 'crossfit'] },
  { name: 'Jio', keywords: ['jio', 'reliance jio'] },
  { name: 'Airtel', keywords: ['airtel'] },
  { name: 'Vi (Vodafone Idea)', keywords: ['vodafone', 'vi prepaid', 'vi postpaid'] },
  { name: 'Broadband', keywords: ['broadband', 'act fibernet', 'hathway', 'excitel'] },
];

export function knownServiceFor(note: string): string | null {
  const lower = note.toLowerCase();
  return KNOWN_SERVICES.find((s) => s.keywords.some((k) => lower.includes(k)))?.name ?? null;
}

export interface DetectedPayment {
  /** The merchant key; what a decision is stored against. */
  key: string;
  /** A readable name: the known service, or the latest note. */
  label: string;
  known: string | null;
  count: number;
  firstOn: IsoDate;
  lastOn: IsoDate;
  /** The usual amount (the median). */
  typicalMinor: number;
  monthlyMinor: number;
  annualMinor: number;
  /** False when the last payment was long ago: probably cancelled already. */
  active: boolean;
}

const MIN_OCCURRENCES = 3;
const MIN_OCCURRENCES_KNOWN = 2;
/** Gaps between payments that still count as "about monthly". */
const MONTHLY_GAP = { min: 24, max: 40 };
const AMOUNT_TOLERANCE = 0.1;
/** No payment for this many days: no longer running. */
const ACTIVE_WITHIN_DAYS = 45;

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

export function detectRecurring(expenses: readonly ExpenseLike[], today: IsoDate): DetectedPayment[] {
  const groups = new Map<string, ExpenseLike[]>();
  for (const e of expenses) {
    const key = merchantKey(e.note);
    if (!key || e.amountMinor <= 0) continue;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }

  const found: DetectedPayment[] = [];
  for (const [key, list] of groups) {
    const sorted = [...list].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));
    const latest = sorted[sorted.length - 1];
    const known = sorted.map((e) => knownServiceFor(e.note)).find((k) => k !== null) ?? null;
    if (sorted.length < (known ? MIN_OCCURRENCES_KNOWN : MIN_OCCURRENCES)) continue;

    const gaps = sorted.slice(1).map((e, i) => daysBetween(sorted[i].occurredOn, e.occurredOn));
    const monthlyGaps = gaps.filter((g) => g >= MONTHLY_GAP.min && g <= MONTHLY_GAP.max).length;
    if (monthlyGaps / gaps.length < 0.7) continue;

    const typicalMinor = median(sorted.map((e) => e.amountMinor));
    const close = sorted.filter((e) => Math.abs(e.amountMinor - typicalMinor) <= typicalMinor * AMOUNT_TOLERANCE).length;
    if (close / sorted.length < 0.75) continue;

    found.push({
      key,
      label: known ?? (latest.note.trim().slice(0, 40) || key),
      known,
      count: sorted.length,
      firstOn: sorted[0].occurredOn,
      lastOn: latest.occurredOn,
      typicalMinor,
      monthlyMinor: typicalMinor,
      annualMinor: typicalMinor * 12,
      active: daysBetween(latest.occurredOn, today) <= ACTIVE_WITHIN_DAYS,
    });
  }
  return found.sort((a, b) => Number(b.active) - Number(a.active) || b.monthlyMinor - a.monthlyMinor);
}

// ---------------------------------------------------------------- the user's decisions

export type Decision = 'subscription' | 'one-off';
export type Decisions = Record<string, Decision>;

export function parseDecisions(raw: string | null): Decisions {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => v === 'subscription' || v === 'one-off')) as Decisions;
  } catch {
    return {};
  }
}

export interface SubscriptionTotals {
  confirmedMonthlyMinor: number;
  confirmedAnnualMinor: number;
  confirmedCount: number;
  /** Detected and still running, but not yet confirmed or dismissed. */
  toReview: DetectedPayment[];
  confirmed: DetectedPayment[];
}

export function summariseSubscriptions(detected: readonly DetectedPayment[], decisions: Decisions): SubscriptionTotals {
  const active = detected.filter((d) => d.active);
  const confirmed = active.filter((d) => decisions[d.key] === 'subscription');
  return {
    confirmedMonthlyMinor: confirmed.reduce((s, d) => s + d.monthlyMinor, 0),
    confirmedAnnualMinor: confirmed.reduce((s, d) => s + d.annualMinor, 0),
    confirmedCount: confirmed.length,
    toReview: active.filter((d) => decisions[d.key] === undefined),
    confirmed,
  };
}
