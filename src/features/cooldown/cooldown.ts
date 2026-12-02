/** "Think it over": a wanted purchase is locked for 24 hours before you may decide. */
export const COOLDOWN_MS = 24 * 60 * 60 * 1000;

export type CooldownStatus = 'waiting' | 'bought' | 'skipped';

export interface CooldownItem {
  id: string;
  name: string;
  amountMinor: number;
  note: string;
  /** ISO timestamp of when the item was added. */
  wantedAt: string;
  status: CooldownStatus;
  resolvedAt: string | null;
  notificationId: string | null;
}

export function unlockTime(wantedAt: string): Date {
  return new Date(Date.parse(wantedAt) + COOLDOWN_MS);
}

export function remainingMs(now: Date, wantedAt: string): number {
  // Never more than the lock itself: a screen clock a moment behind the item's timestamp must not read "25h".
  return Math.min(Math.max(unlockTime(wantedAt).getTime() - now.getTime(), 0), COOLDOWN_MS);
}

/** Whether the 24 hours are over, so "Bought it" and "Skip it" can be used. */
export function canDecide(now: Date, wantedAt: string): boolean {
  return remainingMs(now, wantedAt) === 0;
}

/** "Decide in 18h", "Decide in 45m", or "Ready to decide". */
export function decideLabel(now: Date, wantedAt: string): string {
  const ms = remainingMs(now, wantedAt);
  if (ms === 0) return 'Ready to decide';
  if (ms < 60 * 60 * 1000) return `Decide in ${Math.ceil(ms / 60_000)}m`;
  return `Decide in ${Math.ceil(ms / 3_600_000)}h`;
}
