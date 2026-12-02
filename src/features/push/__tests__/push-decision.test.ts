import {
  deliveryAfter,
  hideAmountsFor,
  needsUpsert,
  pushDeviceRow,
  REREGISTER_AFTER_MS,
  resolveTimeZone,
  wantsServerDigest,
  type PushDigestContext,
} from '../push-decision';

const ctx = (over: Partial<PushDigestContext> = {}): PushDigestContext => ({
  userId: 'user-1',
  syncEnabled: true,
  digestOn: true,
  platformSupported: true,
  ...over,
});

describe('choosing between the server and the local digest', () => {
  it('uses the server only for signed-in, syncing users with the digest on, on a phone', () => {
    expect(wantsServerDigest(ctx())).toBe(true);
    expect(wantsServerDigest(ctx({ userId: null }))).toBe(false);
    expect(wantsServerDigest(ctx({ syncEnabled: false }))).toBe(false);
    expect(wantsServerDigest(ctx({ digestOn: false }))).toBe(false);
    expect(wantsServerDigest(ctx({ platformSupported: false }))).toBe(false);
  });

  it('switches to the server once registered, and back to the phone without a token or after removal', () => {
    expect(deliveryAfter('registered', false)).toBe('server');
    expect(deliveryAfter('no-token', true)).toBe('local');
    expect(deliveryAfter('removed', true)).toBe('local');
  });

  it('keeps the previous delivery when the server could not be reached, so nothing arrives twice', () => {
    expect(deliveryAfter('save-failed', true)).toBe('server');
    expect(deliveryAfter('save-failed', false)).toBe('local');
    expect(deliveryAfter('remove-failed', true)).toBe('server');
    expect(deliveryAfter('remove-failed', false)).toBe('local');
  });

  it('hides amounts when they are hidden now or at every launch', () => {
    expect(hideAmountsFor({ hidden: false, startHidden: false })).toBe(false);
    expect(hideAmountsFor({ hidden: true, startHidden: false })).toBe(true);
    expect(hideAmountsFor({ hidden: false, startHidden: true })).toBe(true);
  });
});

describe('the registered row', () => {
  const row = pushDeviceRow({
    userId: 'user-1',
    deviceId: 'device-123',
    token: 'ExponentPushToken[abc]',
    platform: 'android',
    timeZone: 'Asia/Kolkata',
    digestTime: { hour: 9, minute: 5 },
    hideAmounts: true,
    currency: 'INR',
  });

  it('carries the settings the server needs, with a zero-padded local time', () => {
    expect(row).toEqual({
      user_id: 'user-1',
      device_id: 'device-123',
      expo_push_token: 'ExponentPushToken[abc]',
      platform: 'android',
      time_zone: 'Asia/Kolkata',
      digest_enabled: true,
      digest_time: '09:05',
      hide_amounts: true,
      currency: 'INR',
    });
    expect(row).not.toHaveProperty('last_sent_on');
  });

  it('is written again when something changed or the last write is old', () => {
    const now = 1_000_000_000;
    const last = { key: JSON.stringify(row), at: now };
    expect(needsUpsert(row, null, now)).toBe(true);
    expect(needsUpsert(row, last, now + 1000)).toBe(false);
    expect(needsUpsert({ ...row, time_zone: 'Europe/London' }, last, now + 1000)).toBe(true);
    expect(needsUpsert({ ...row, hide_amounts: false }, last, now + 1000)).toBe(true);
    expect(needsUpsert(row, last, now + REREGISTER_AFTER_MS)).toBe(true);
  });

  it('falls back to UTC for a missing or unknown time zone', () => {
    expect(resolveTimeZone(() => 'Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(resolveTimeZone(() => undefined)).toBe('UTC');
    expect(resolveTimeZone(() => 'Not/AZone')).toBe('UTC');
    expect(
      resolveTimeZone(() => {
        throw new Error('no Intl');
      }),
    ).toBe('UTC');
  });
});
