/**
 * The daily-digest Edge Function's pure logic (supabase/functions/daily-digest/logic.ts):
 * due-device selection, the text (which must match the app's), and push batching.
 */
import { buildDigestText as appDigestText, type DigestFigures } from '@/features/digest/digest-text';
import { DIGEST_CHANNEL_ID as APP_DIGEST_CHANNEL_ID } from '@/features/notifications/notifications';

import {
  buildDigestText,
  chunk,
  DIGEST_CHANNEL_ID,
  digestMessage,
  dueLocalDate,
  localClock,
  PUSH_BATCH_SIZE,
  supersededRows,
  ticketAction,
  timingSafeEqual,
  type PushDeviceRow,
} from '../../../../supabase/functions/daily-digest/logic';

jest.mock('expo-notifications', () => ({ AndroidImportance: { DEFAULT: 3 } }));

const device = (over: Partial<PushDeviceRow> = {}): PushDeviceRow => ({
  user_id: 'u1',
  device_id: 'd1',
  expo_push_token: 'ExponentPushToken[a]',
  platform: 'android',
  time_zone: 'Asia/Kolkata',
  digest_enabled: true,
  digest_time: '21:00',
  hide_amounts: false,
  currency: 'INR',
  last_sent_on: null,
  updated_at: '2026-11-27T10:00:00Z',
  ...over,
});

/** 2026-11-27 15:35 UTC = 21:05 in India (UTC+5:30) = 10:35 in New York (UTC-5). */
const now = new Date('2026-11-27T15:35:00Z');

describe('local clock', () => {
  it('gives the date and 24-hour time in the device’s zone', () => {
    expect(localClock('Asia/Kolkata', now)).toEqual({ date: '2026-11-27', time: '21:05' });
    expect(localClock('America/New_York', now)).toEqual({ date: '2026-11-27', time: '10:35' });
    expect(localClock('Pacific/Kiritimati', now)).toEqual({ date: '2026-11-28', time: '05:35' });
    expect(localClock('UTC', new Date('2026-11-27T00:00:00Z'))).toEqual({ date: '2026-11-27', time: '00:00' });
  });
});

describe('due devices', () => {
  it('is due once the local time has reached the digest time and nothing was sent today', () => {
    expect(dueLocalDate(device(), now)).toBe('2026-11-27');
    expect(dueLocalDate(device({ digest_time: '21:05' }), now)).toBe('2026-11-27');
    expect(dueLocalDate(device({ last_sent_on: '2026-11-26' }), now)).toBe('2026-11-27');
  });

  it('is not due before the time, after today’s summary, or when off', () => {
    expect(dueLocalDate(device({ digest_time: '21:10' }), now)).toBeNull();
    expect(dueLocalDate(device({ last_sent_on: '2026-11-27' }), now)).toBeNull();
    expect(dueLocalDate(device({ digest_enabled: false }), now)).toBeNull();
  });

  it('uses each device’s own time zone', () => {
    expect(dueLocalDate(device({ time_zone: 'America/New_York' }), now)).toBeNull();
    expect(dueLocalDate(device({ time_zone: 'America/New_York', digest_time: '10:00' }), now)).toBe('2026-11-27');
    // Already the 28th there: yesterday's summary does not block today's.
    expect(dueLocalDate(device({ time_zone: 'Pacific/Kiritimati', digest_time: '05:00', last_sent_on: '2026-11-27' }), now)).toBe('2026-11-28');
  });

  it('skips bad data and installs not opened for 45 days', () => {
    expect(dueLocalDate(device({ time_zone: 'Not/AZone' }), now)).toBeNull();
    expect(dueLocalDate(device({ digest_time: '9:00' }), now)).toBeNull();
    expect(dueLocalDate(device({ updated_at: '2026-10-01T00:00:00Z' }), now)).toBeNull();
  });

  it('lets only the newest account on a phone send', () => {
    const rows = [
      device({ user_id: 'old', updated_at: '2026-11-01T00:00:00Z' }),
      device({ user_id: 'new', updated_at: '2026-11-20T00:00:00Z' }),
      device({ user_id: 'other', expo_push_token: 'ExponentPushToken[b]' }),
    ];
    expect([...supersededRows(rows)]).toEqual(['old/d1']);
  });
});

describe('summary text', () => {
  const figures = (over: Partial<DigestFigures> = {}): DigestFigures => ({
    spentTodayMinor: 124000,
    expenseCountToday: 3,
    spentThisMonthMinor: 1200000,
    monthlyBudgetMinor: 2000000,
    ...over,
  });

  const cases: DigestFigures[] = [
    figures(),
    figures({ spentThisMonthMinor: 2200000 }),
    figures({ spentThisMonthMinor: 2000000 }),
    figures({ monthlyBudgetMinor: null }),
    figures({ monthlyBudgetMinor: 0 }),
    figures({ spentTodayMinor: 0, expenseCountToday: 0 }),
    figures({ expenseCountToday: 1, spentTodayMinor: 5000 }),
    figures({ spentTodayMinor: 12345678901, spentThisMonthMinor: 12345678901 }),
  ];

  it.each(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD'] as const)('matches the app’s wording in %s, with and without amounts', (currency) => {
    for (const f of cases) {
      for (const hide of [false, true]) {
        expect(buildDigestText(f, currency, hide)).toEqual(appDigestText(f, currency, hide, null));
      }
    }
  });

  it('formats rupees with Indian grouping', () => {
    expect(buildDigestText(figures({ spentTodayMinor: 12345600 }), 'INR', false).body).toBe(
      'You spent ₹1,23,456.00 today · ₹8,000.00 left in your monthly budget.',
    );
  });

  it('leaves every amount out in privacy mode', () => {
    const { title, body } = buildDigestText(figures(), 'INR', true);
    expect(`${title} ${body}`).not.toMatch(/₹|\d{2,}|,/);
    expect(body).toBe('You logged 3 expenses today. Open Finora to see the details.');
  });
});

describe('push messages', () => {
  it('goes to the app’s Daily summary channel', () => {
    expect(DIGEST_CHANNEL_ID).toBe(APP_DIGEST_CHANNEL_ID);
    expect(digestMessage('ExponentPushToken[a]', { title: 't', body: 'b' })).toMatchObject({
      to: 'ExponentPushToken[a]',
      title: 't',
      body: 'b',
      channelId: 'digest',
    });
  });

  it('sends at most 100 per request', () => {
    const batches = chunk(Array.from({ length: 250 }, (_, i) => i), PUSH_BATCH_SIZE);
    expect(batches.map((b) => b.length)).toEqual([100, 100, 50]);
  });

  it('forgets devices Expo says are no longer registered', () => {
    expect(ticketAction({ status: 'ok', id: 'x' })).toBe('ok');
    expect(ticketAction({ status: 'error', details: { error: 'DeviceNotRegistered' } })).toBe('forget-device');
    expect(ticketAction({ status: 'error', details: { error: 'MessageRateExceeded' } })).toBe('failed');
    expect(ticketAction(undefined)).toBe('failed');
  });

  it('compares secrets byte by byte', () => {
    const bytes = (s: string) => new TextEncoder().encode(s);
    expect(timingSafeEqual(bytes('secret'), bytes('secret'))).toBe(true);
    expect(timingSafeEqual(bytes('secret'), bytes('secreT'))).toBe(false);
    expect(timingSafeEqual(bytes('secret'), bytes('secret!'))).toBe(false);
  });
});
