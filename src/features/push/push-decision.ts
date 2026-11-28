/**
 * Pure decisions for the server-sent daily digest: whether this install
 * should use it, what to register, and what to do after trying.
 */
import type { CurrencyCode } from '@/domain/money';
import { serializeDigestTime, type DigestTime } from '@/features/digest/digest-text';

export type DigestDelivery = 'server' | 'local';

export interface PushDigestContext {
  /** The signed-in user, or null for guests. */
  userId: string | null;
  /**
   * Whether cloud sync runs for this user (signed in and Pro, as SyncProvider
   * decides). The server works from synced data, so without sync its figures
   * would be wrong.
   */
  syncEnabled: boolean;
  /** Daily digest switched on in Settings. */
  digestOn: boolean;
  /** Push is only possible on Android and iOS. */
  platformSupported: boolean;
}

/** True when this install should ask the server to send its digest. */
export function wantsServerDigest(ctx: PushDigestContext): boolean {
  return ctx.userId !== null && ctx.syncEnabled && ctx.digestOn && ctx.platformSupported;
}

export type RegistrationOutcome =
  /** The push_devices row is saved with current settings. */
  | 'registered'
  /** No push token (permission off, no FCM/APNs setup in this build, Expo Go…). */
  | 'no-token'
  /** Saving the row failed (offline, server error). */
  | 'save-failed'
  /** Server digest not wanted, and the row was removed (or never existed). */
  | 'removed'
  /** Server digest not wanted, but removing the row failed (offline). */
  | 'remove-failed';

/**
 * Who sends the digest after a registration attempt.
 * - A failed save keeps whatever was true before: if the row was already on
 *   the server it still sends (with slightly older settings), and switching
 *   to the local digest would show two.
 * - A failed removal also keeps the server flag, so the local digest is not
 *   scheduled on top of a push the server may still send; the removal is
 *   retried on the next refresh.
 * - Without a token the server cannot reach this phone: local.
 */
export function deliveryAfter(outcome: RegistrationOutcome, wasServer: boolean): DigestDelivery {
  switch (outcome) {
    case 'registered':
      return 'server';
    case 'save-failed':
    case 'remove-failed':
      return wasServer ? 'server' : 'local';
    case 'no-token':
    case 'removed':
      return 'local';
  }
}

/**
 * Privacy for the pushed digest: amounts are left out while they are hidden
 * now OR the user hides them at every launch. Same rule as the local digest
 * (isPrivacyModeOn): a notification shows on the lock screen, and someone who
 * starts every session hidden clearly does not want amounts there, even if
 * they revealed them for a moment in the app.
 */
export function hideAmountsFor(privacy: { hidden: boolean; startHidden: boolean }): boolean {
  return privacy.hidden || privacy.startHidden;
}

/** The device's IANA time zone, or 'UTC' when the system does not report a usable one. */
export function resolveTimeZone(read: () => string | undefined): string {
  try {
    const zone = read();
    if (!zone || zone.length > 64) return 'UTC';
    // Rejects names this engine does not know.
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}

export interface PushDeviceInput {
  userId: string;
  deviceId: string;
  token: string;
  platform: 'android' | 'ios';
  timeZone: string;
  digestTime: DigestTime;
  hideAmounts: boolean;
  currency: CurrencyCode;
}

/** The push_devices row the app writes (the server owns last_sent_on and the timestamps). */
export function pushDeviceRow(input: PushDeviceInput) {
  return {
    user_id: input.userId,
    device_id: input.deviceId,
    expo_push_token: input.token,
    platform: input.platform,
    time_zone: input.timeZone,
    digest_enabled: true,
    digest_time: serializeDigestTime(input.digestTime),
    hide_amounts: input.hideAmounts,
    currency: input.currency,
  };
}

export type PushDeviceRow = ReturnType<typeof pushDeviceRow>;

/** Re-register at least this often even when nothing changed, so the server knows the install is still in use. */
export const REREGISTER_AFTER_MS = 12 * 60 * 60 * 1000;

/** Whether the row must be written again: it changed, or the last write is old. */
export function needsUpsert(row: PushDeviceRow, last: { key: string; at: number } | null, now: number): boolean {
  if (!last) return true;
  return last.key !== JSON.stringify(row) || now - last.at >= REREGISTER_AFTER_MS;
}
