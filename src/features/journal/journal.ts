/** Weekly journal: one short entry per week (Monday to Sunday), written on Sunday night. */
import { addDays, type IsoDate } from '@/domain/dates';
import { isQuiet, outOfQuietHours, type QuietHours } from '@/features/notifications/quiet-hours';

export const MOODS = [
  { id: 'happy', label: 'Happy' },
  { id: 'calm', label: 'Calm' },
  { id: 'proud', label: 'Proud' },
  { id: 'stressed', label: 'Stressed' },
  { id: 'anxious', label: 'Worried' },
  { id: 'guilty', label: 'Guilty' },
] as const;

export type MoodId = (typeof MOODS)[number]['id'];

export const isMood = (value: string): value is MoodId => MOODS.some((m) => m.id === value);

export interface JournalEntry {
  id: string;
  /** Monday of the week the entry is about. */
  weekStart: IsoDate;
  spentOn: string;
  feeling: string;
  mood: string;
}

/** The Monday of the week a date falls in. Sunday belongs to the week that started six days before. */
export function weekStartOf(iso: IsoDate): IsoDate {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  return addDays(iso, -((weekday + 6) % 7));
}

/** "2 Dec – 8 Dec" for the week starting on `weekStart`. */
export function formatWeek(weekStart: IsoDate): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const label = (iso: IsoDate) => `${Number(iso.slice(8))} ${months[Number(iso.slice(5, 7)) - 1]}`;
  return `${label(weekStart)} – ${label(addDays(weekStart, 6))}`;
}

export const JOURNAL_REMINDER_DEFAULT = { hour: 20, minute: 0 } as const;

/**
 * When the Sunday reminder fires: 8 pm, unless that is inside quiet hours. Then the end of the quiet window
 * if it ends the same evening, otherwise an hour before the window starts.
 */
export function journalReminderTime(quiet: QuietHours): { hour: number; minute: number } {
  const eight = new Date(2026, 0, 4, JOURNAL_REMINDER_DEFAULT.hour, JOURNAL_REMINDER_DEFAULT.minute);
  if (!isQuiet(eight, quiet)) return { ...JOURNAL_REMINDER_DEFAULT };
  const end = outOfQuietHours(eight, quiet);
  if (end.getDate() === eight.getDate()) return { hour: end.getHours(), minute: end.getMinutes() };
  const before = Math.max(quiet.startMin - 60, 0);
  return { hour: Math.floor(before / 60), minute: before % 60 };
}
