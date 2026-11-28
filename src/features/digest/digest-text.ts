/**
 * Wording and timing of the daily digest notification. Pure functions, so
 * they can be tested and used from the background task.
 */
import { formatMinor, type CurrencyCode } from '@/domain/money';

export interface DigestTime {
  hour: number;
  minute: number;
}

/** 9 pm: late enough to cover the day, early enough to still add a forgotten expense. */
export const DEFAULT_DIGEST_TIME: DigestTime = { hour: 21, minute: 0 };

/** "21:00" to { hour: 21, minute: 0 }; anything invalid gives the default time. */
export function parseDigestTime(value: string | null | undefined): DigestTime {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value ?? '');
  if (!match) return DEFAULT_DIGEST_TIME;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return DEFAULT_DIGEST_TIME;
  return { hour, minute };
}

export function serializeDigestTime({ hour, minute }: DigestTime): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** "9:00 pm" style label for settings. */
export function formatDigestTime({ hour, minute }: DigestTime): string {
  const suffix = hour < 12 ? 'am' : 'pm';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

/** The next moment the digest should fire: today at the chosen time if still ahead, otherwise tomorrow. */
export function nextDigestDate(now: Date, time: DigestTime): Date {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), time.hour, time.minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

export interface DigestFigures {
  /** Expenses on the digest's day. */
  spentTodayMinor: number;
  /** Number of expenses on the digest's day. */
  expenseCountToday: number;
  /** Expenses so far in the digest day's month. */
  spentThisMonthMinor: number;
  /** Overall monthly budget, or null when none is set. */
  monthlyBudgetMinor: number | null;
}

export interface DigestContent {
  title: string;
  body: string;
}

export interface DigestPlan {
  /** When the notification fires. */
  fireAt: Date;
  /**
   * True when it fires on the same calendar day it is planned, so today's
   * figures are known (up to now) and can go in the text.
   */
  sameDay: boolean;
}

/**
 * When the next digest fires and whether it can carry today's figures. A
 * digest planned for a later day falls back to general text: its day has not
 * started, so nothing about it is known yet.
 */
export function planDigest(now: Date, time: DigestTime): DigestPlan {
  const fireAt = nextDigestDate(now, time);
  const sameDay = fireAt.getFullYear() === now.getFullYear() && fireAt.getMonth() === now.getMonth() && fireAt.getDate() === now.getDate();
  return { fireAt, sameDay };
}

/** "6:40 pm" for the moment the figures were read. */
export function formatAsOf(at: Date): string {
  return formatDigestTime({ hour: at.getHours(), minute: at.getMinutes() });
}

/**
 * The digest's text.
 * - `figures` null means the digest fires on a later day than it is planned
 *   (its numbers are not known yet), so the text stays general.
 * - `hideAmounts` (privacy mode) leaves every amount out: notifications show
 *   on the lock screen.
 * - `asOf` is when the figures were read. Local notifications carry fixed
 *   text and the app may not run again before the digest fires (iOS decides
 *   when background refreshes happen), so the text says "so far … as of
 *   6:40 pm": it stays true however much is spent after that.
 */
export function buildDigestText(
  figures: DigestFigures | null,
  currency: CurrencyCode,
  hideAmounts: boolean,
  asOf?: Date | null,
): DigestContent {
  if (!figures) {
    return { title: 'Your day in Finora', body: 'Tap to see what you spent today and how your budget is holding up.' };
  }
  const { spentTodayMinor, expenseCountToday, spentThisMonthMinor, monthlyBudgetMinor } = figures;
  const money = (minor: number) => formatMinor(minor, currency);
  const asOfText = asOf ? ` (as of ${formatAsOf(asOf)})` : '';

  if (asOf && hideAmounts) {
    const n = expenseCountToday;
    return n === 0
      ? { title: 'Your daily check-in', body: `Nothing logged so far today${asOfText}. Anything to add before the day ends?` }
      : { title: 'Your daily check-in', body: `${n} expense${n === 1 ? '' : 's'} logged so far today${asOfText}. Open Finora to see the details.` };
  }

  if (hideAmounts) {
    if (expenseCountToday === 0) {
      return { title: 'Your daily check-in', body: 'No spending logged today. Anything to add before the day ends?' };
    }
    const n = expenseCountToday;
    return { title: 'Your daily check-in', body: `You logged ${n} expense${n === 1 ? '' : 's'} today. Open Finora to see the details.` };
  }

  let budgetPart: string;
  if (monthlyBudgetMinor !== null && monthlyBudgetMinor > 0) {
    const left = monthlyBudgetMinor - spentThisMonthMinor;
    budgetPart =
      left > 0
        ? `${money(left)} left in your monthly budget`
        : left === 0
          ? 'you’ve used all of your monthly budget'
          : `${money(-left)} over your monthly budget`;
  } else {
    budgetPart = `${money(spentThisMonthMinor)} spent so far this month`;
  }

  if (asOf) {
    return spentTodayMinor <= 0
      ? { title: 'No spending logged yet today', body: `Nothing logged so far today${asOfText} · ${budgetPart}. Anything to add before the day ends?` }
      : { title: 'Today so far', body: `${money(spentTodayMinor)} spent so far today${asOfText} · ${budgetPart}.` };
  }
  if (spentTodayMinor <= 0) {
    return { title: 'No spending today', body: `Nothing logged today · ${budgetPart}. Anything to add before the day ends?` };
  }
  return { title: 'Today’s spending', body: `You spent ${money(spentTodayMinor)} today · ${budgetPart}.` };
}
