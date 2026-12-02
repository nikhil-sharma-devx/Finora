import { daysBetween, nextStatementDate } from '@/domain/credit-card';
import type { IsoDate } from '@/domain/dates';

/** Lenders and bureaus like to see a card using no more than about 30% of its limit. */
export const UTILIZATION_TARGET = 0.3;

export type UtilizationLevel = 'good' | 'watch' | 'high' | 'unknown';

export interface UtilizationInput {
  /** Owed on the card, including running EMIs that use up the limit. */
  usedMinor: number;
  limitMinor: number | null;
  statementDay: number | null;
}

export interface UtilizationResult {
  usedMinor: number;
  limitMinor: number | null;
  /** used / limit, or null when the limit is unknown. */
  ratio: number | null;
  level: UtilizationLevel;
  /** How much to pay off to get to 30% or less (0 when already there or unknown). */
  payDownMinor: number;
  nextStatementDate: IsoDate | null;
  daysToStatement: number | null;
}

export function utilizationLevel(ratio: number | null): UtilizationLevel {
  if (ratio === null) return 'unknown';
  if (ratio <= UTILIZATION_TARGET) return 'good';
  if (ratio <= 0.5) return 'watch';
  return 'high';
}

export function computeUtilization(input: UtilizationInput, today: IsoDate): UtilizationResult {
  const used = Math.max(input.usedMinor, 0);
  const limit = input.limitMinor !== null && input.limitMinor > 0 ? input.limitMinor : null;
  const ratio = limit === null ? null : used / limit;
  const target = limit === null ? 0 : Math.floor(limit * UTILIZATION_TARGET);
  const next = input.statementDay ? nextStatementDate(today, input.statementDay) : null;
  return {
    usedMinor: used,
    limitMinor: limit,
    ratio,
    level: utilizationLevel(ratio),
    payDownMinor: limit === null ? 0 : Math.max(used - target, 0),
    nextStatementDate: next,
    daysToStatement: next ? daysBetween(today, next) : null,
  };
}
