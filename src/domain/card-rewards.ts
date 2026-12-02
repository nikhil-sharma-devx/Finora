/**
 * Per-card preferences: how much of the limit the user is comfortable using, and reward points. Points are
 * entered from the card's statement or app (balance as of a date) and estimated since then from spending
 * at the card's earn rate. Amounts are in minor units.
 */
import { daysBetween, lastStatementDate, nextStatementDate, dueDateFor } from './credit-card';
import type { IsoDate } from './dates';

export interface CardSettings {
  accountId: string;
  /** Share of the limit the user is comfortable using, 1-100; null = not set (30% is the usual advice). */
  comfortLimitPct: number | null;
  rewardPoints: number | null;
  rewardPointsAsOf: IsoDate | null;
  /** Points per 100 of spending, times 100 (1.33 points per ₹100 -> 133). */
  earnRateX100: number | null;
  /** Value of one point in minor units, times 100 (25 paise -> 2500). */
  pointValueX100: number | null;
  expiringPoints: number | null;
  pointsExpireOn: IsoDate | null;
}

/** The usual advice: keep card use under 30% of the limit (it also helps the credit score). */
export const DEFAULT_COMFORT_PCT = 30;

export const comfortPct = (s: Pick<CardSettings, 'comfortLimitPct'> | undefined) => s?.comfortLimitPct ?? DEFAULT_COMFORT_PCT;

export interface RewardStatus {
  /** Entered balance plus points estimated from spending since. */
  points: number;
  /** Points estimated from spending since the entered balance. */
  estimatedPoints: number;
  /** What the points are worth, in minor units; null when the point value is not set. */
  valueMinor: number | null;
  expiring: { points: number; on: IsoDate; days: number } | null;
}

/** Points per 100 of currency, in minor units: 100 rupees = 10000 paise. */
const PER_100_MINOR = 10000;

export function rewardStatus(s: CardSettings, spendSinceMinor: number, today: IsoDate): RewardStatus | null {
  if (s.rewardPoints === null) return null;
  const estimated = s.earnRateX100 ? Math.floor((spendSinceMinor * s.earnRateX100) / (PER_100_MINOR * 100)) : 0;
  const points = s.rewardPoints + estimated;
  const expiring =
    s.expiringPoints && s.pointsExpireOn && s.pointsExpireOn >= today
      ? { points: s.expiringPoints, on: s.pointsExpireOn, days: daysBetween(today, s.pointsExpireOn) }
      : null;
  return {
    points,
    estimatedPoints: estimated,
    valueMinor: s.pointValueX100 === null ? null : Math.round((points * s.pointValueX100) / 100),
    expiring,
  };
}

export interface CardChoice {
  accountId: string;
  /** Days from today until the bill that will include a purchase made today is due. */
  interestFreeDays: number;
  dueDate: IsoDate;
  /** Limit still free within the user's comfort limit (minor units); null when the card has no limit. */
  roomMinor: number | null;
}

/**
 * Which card to use today: a purchase lands on the next statement and is due on that statement's due
 * date, so the card whose statement has just been generated gives the most interest-free days. Cards
 * already past the user's comfort limit go last.
 */
export function bestCardToday(
  cards: readonly { id: string; statementDay: number | null; dueDay: number | null; owedMinor: number; creditLimitMinor: number | null; comfortPct: number }[],
  today: IsoDate,
): CardChoice[] {
  const choices: CardChoice[] = [];
  for (const c of cards) {
    if (!c.statementDay || !c.dueDay) continue;
    // A purchase on the statement day itself is billed on that day's statement.
    const statement = lastStatementDate(today, c.statementDay) === today ? today : nextStatementDate(today, c.statementDay);
    const due = dueDateFor(statement, c.statementDay, c.dueDay);
    const room = c.creditLimitMinor === null ? null : Math.round((c.creditLimitMinor * c.comfortPct) / 100) - c.owedMinor;
    choices.push({ accountId: c.id, interestFreeDays: daysBetween(today, due), dueDate: due, roomMinor: room });
  }
  return choices.sort((a, b) => {
    const aOk = a.roomMinor === null || a.roomMinor > 0;
    const bOk = b.roomMinor === null || b.roomMinor > 0;
    if (aOk !== bOk) return aOk ? -1 : 1;
    return b.interestFreeDays - a.interestFreeDays;
  });
}
