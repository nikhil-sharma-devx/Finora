import { isQuiet, type QuietHours } from '@/features/notifications/quiet-hours';

const MINUTES_IN_DAY = 24 * 60;

/**
 * When to send memes over the next `days` days: `perDay` random times a day, anywhere in the day except inside
 * quiet hours, and never already past. The day's awake minutes are cut into `perDay` equal parts and one random
 * moment is picked in each, so a busy setting still spreads out instead of clustering.
 */
export function planMemeSlots(now: Date, quiet: QuietHours, perDay: number, days: number, rng: () => number = Math.random): Date[] {
  const slots: Date[] = [];
  for (let day = 0; day < days; day++) {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, 0, 0, 0, 0);
    const awake: number[] = [];
    for (let m = 0; m < MINUTES_IN_DAY; m++) {
      if (!isQuiet(new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(m / 60), m % 60), quiet)) awake.push(m);
    }
    if (awake.length === 0) continue;
    const part = awake.length / perDay;
    for (let i = 0; i < perDay; i++) {
      const minute = awake[Math.min(awake.length - 1, Math.floor(part * i + rng() * part))];
      const at = new Date(base.getFullYear(), base.getMonth(), base.getDate(), Math.floor(minute / 60), minute % 60, 0, 0);
      if (at.getTime() > now.getTime() + 2 * 60_000) slots.push(at);
    }
  }
  return slots;
}
