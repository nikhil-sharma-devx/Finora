import { isQuiet, type QuietHours } from '@/features/notifications/quiet-hours';

/** Memes arrive between 11:00 and 20:30 local time: after the morning rush, before the evening wind-down. */
export const MEME_WINDOW = { startMin: 11 * 60, endMin: 20 * 60 + 30 } as const;

const REROLLS = 8;

/**
 * When to send memes over the next `days` days: `perDay` random times a day inside the window, never inside
 * quiet hours, and never already past. Two a day are placed in the two halves of the window so they are
 * spread out. A day whose random times keep landing in quiet hours simply gets fewer.
 */
export function planMemeSlots(now: Date, quiet: QuietHours, perDay: number, days: number, rng: () => number = Math.random): Date[] {
  const slots: Date[] = [];
  const span = MEME_WINDOW.endMin - MEME_WINDOW.startMin;
  const part = span / perDay;
  for (let day = 0; day < days; day++) {
    for (let i = 0; i < perDay; i++) {
      for (let attempt = 0; attempt < REROLLS; attempt++) {
        const minute = Math.floor(MEME_WINDOW.startMin + part * i + rng() * part);
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, Math.floor(minute / 60), minute % 60, 0, 0);
        if (at.getTime() <= now.getTime() + 2 * 60_000 || isQuiet(at, quiet)) continue;
        slots.push(at);
        break;
      }
    }
  }
  return slots;
}
