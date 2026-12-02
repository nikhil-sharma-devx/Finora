/**
 * Pure parts of the daily-digest function: which devices are due, the text,
 * and the Expo push batches. No Deno or npm imports, so the app's Jest suite
 * can test them (src/features/push/__tests__/server-digest.test.ts) and check
 * that the wording stays the same as the app's src/features/digest/digest-text.ts.
 */

export interface PushDeviceRow {
  user_id: string;
  device_id: string;
  expo_push_token: string;
  platform: 'android' | 'ios';
  time_zone: string;
  digest_enabled: boolean;
  /** Local "HH:MM". */
  digest_time: string;
  hide_amounts: boolean;
  currency: string;
  /** Local "YYYY-MM-DD" of the last summary, or null. */
  last_sent_on: string | null;
  updated_at: string;
}

/** Devices not registered for this long (the app re-registers on every launch) get no summaries. */
export const STALE_DEVICE_DAYS = 45;

export interface LocalClock {
  /** "YYYY-MM-DD" in the device's time zone. */
  date: string;
  /** "HH:MM" (24-hour) in the device's time zone. */
  time: string;
}

/** The date and time at `now` in an IANA time zone. Throws a RangeError for an unknown zone. */
export function localClock(timeZone: string, now: Date): LocalClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00';
  // Some engines print midnight as "24" even with h23.
  const hour = get('hour') === '24' ? '00' : get('hour');
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${hour}:${get('minute')}` };
}

/**
 * Whether a device should get its summary now: digest on, its local time has
 * reached the digest time, nothing sent yet for its local date, and the app
 * registered it recently. Returns the local date to mark as sent, or null.
 * Mirrors the finora_due_push_devices SQL function (checked again here).
 */
export function dueLocalDate(device: PushDeviceRow, now: Date): string | null {
  if (!device.digest_enabled) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(device.digest_time)) return null;
  const registeredAt = Date.parse(device.updated_at);
  if (!Number.isFinite(registeredAt) || now.getTime() - registeredAt > STALE_DEVICE_DAYS * 86_400_000) return null;
  let clock: LocalClock;
  try {
    clock = localClock(device.time_zone, now);
  } catch {
    return null;
  }
  if (clock.time < device.digest_time) return null;
  if (device.last_sent_on !== null && device.last_sent_on >= clock.date) return null;
  return clock.date;
}

/**
 * When one phone has rows under several accounts (someone signed out offline,
 * then another account signed in), only the most recently registered row may
 * send. Returns the keys ("user_id/device_id") of the other rows.
 */
export function supersededRows(rows: Pick<PushDeviceRow, 'user_id' | 'device_id' | 'expo_push_token' | 'updated_at'>[]): Set<string> {
  const newest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const best = newest.get(row.expo_push_token);
    if (!best || Date.parse(row.updated_at) > Date.parse(best.updated_at)) newest.set(row.expo_push_token, row);
  }
  const losers = new Set<string>();
  for (const row of rows) {
    if (newest.get(row.expo_push_token) !== row) losers.add(deviceKey(row));
  }
  return losers;
}

export function deviceKey(row: Pick<PushDeviceRow, 'user_id' | 'device_id'>): string {
  return `${row.user_id}/${row.device_id}`;
}

// ------------------------------------------------------------------ text (mirrors digest-text.ts)

export interface DigestFigures {
  spentTodayMinor: number;
  expenseCountToday: number;
  spentThisMonthMinor: number;
  monthlyBudgetMinor: number | null;
}

export interface DigestContent {
  title: string;
  body: string;
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Same as the app's formatMinor: Indian grouping for INR, US style otherwise. Unknown codes fall back to INR. */
export function formatMinor(minor: number, currency: string): string {
  let formatter = formatters.get(currency);
  if (!formatter) {
    try {
      formatter = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch {
      return formatMinor(minor, 'INR');
    }
    formatters.set(currency, formatter);
  }
  return formatter.format(minor / 100);
}

/**
 * The summary text, worked out at send time, so it is the app's wording for
 * a digest whose figures are current (buildDigestText without "as of").
 * With hideAmounts (privacy mode) only the number of expenses is mentioned.
 */
export function buildDigestText(figures: DigestFigures, currency: string, hideAmounts: boolean): DigestContent {
  const { spentTodayMinor, expenseCountToday, spentThisMonthMinor, monthlyBudgetMinor } = figures;

  if (hideAmounts) {
    if (expenseCountToday === 0) {
      return { title: 'Your daily check-in', body: 'No spending logged today. Anything to add before the day ends?' };
    }
    const n = expenseCountToday;
    return { title: 'Your daily check-in', body: `You logged ${n} expense${n === 1 ? '' : 's'} today. Open Finora to see the details.` };
  }

  const money = (minor: number) => formatMinor(minor, currency);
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

  if (spentTodayMinor <= 0) {
    return { title: 'No spending today', body: `Nothing logged today · ${budgetPart}. Anything to add before the day ends?` };
  }
  return { title: 'Today’s spending', body: `You spent ${money(spentTodayMinor)} today · ${budgetPart}.` };
}

// ------------------------------------------------------------------ Expo push

/** The app's "Daily summary" Android channel (src/features/notifications/notifications.ts). */
export const DIGEST_CHANNEL_ID = 'digest';
/** The Expo push service accepts at most 100 messages per request. */
export const PUSH_BATCH_SIZE = 100;
/** A summary that cannot be delivered within 4 hours is no longer worth showing. */
export const PUSH_TTL_SECONDS = 4 * 60 * 60;

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  channelId: string;
  priority: 'high';
  ttl: number;
  data: { type: 'daily-digest' };
}

export function digestMessage(token: string, content: DigestContent): ExpoPushMessage {
  return {
    to: token,
    title: content.title,
    body: content.body,
    channelId: DIGEST_CHANNEL_ID,
    priority: 'high',
    ttl: PUSH_TTL_SECONDS,
    data: { type: 'daily-digest' },
  };
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type PushTicket = { status: 'ok'; id: string } | { status: 'error'; message?: string; details?: { error?: string } };

/** What to do after a ticket: nothing, or forget the device (its token is no longer valid). */
export function ticketAction(ticket: PushTicket | undefined): 'ok' | 'forget-device' | 'failed' {
  if (!ticket) return 'failed';
  if (ticket.status === 'ok') return 'ok';
  return ticket.details?.error === 'DeviceNotRegistered' ? 'forget-device' : 'failed';
}

/** Compares two byte strings in time that does not depend on where they differ. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
