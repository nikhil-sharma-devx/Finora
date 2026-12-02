import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';
import type { FlavourLanguage } from '@/features/ai/local-lines';

/** How many memes a day the user can pick. */
export const MEMES_PER_DAY_CHOICES = [1, 2, 3, 5] as const;
export type MemesPerDay = (typeof MEMES_PER_DAY_CHOICES)[number];

/** Both are off until the user turns them on. Keys start with `tool_` so "delete my data" clears them. */
export interface RoastSettings {
  /** A friendly tease right after a spending streak (for example the 4th delivery order of the week). */
  roast: boolean;
  /** A funny money meme at a random time of day, never inside quiet hours. */
  memes: boolean;
  language: FlavourLanguage;
  memesPerDay: MemesPerDay;
}

export const ROAST_KEYS = {
  roast: 'tool_roast_enabled',
  memes: 'tool_meme_enabled',
  language: 'tool_roast_language',
  perDay: 'tool_meme_per_day',
  scheduledAt: 'tool_meme_scheduled_at',
  lastRoastDay: 'tool_roast_last_day',
} as const;

export const DEFAULT_ROAST_SETTINGS: RoastSettings = { roast: false, memes: false, language: 'hinglish', memesPerDay: 1 };

export function parseRoastSettings(raw: Partial<Record<keyof typeof ROAST_KEYS, string | null>>): RoastSettings {
  const language = raw.language === 'en' || raw.language === 'hi' || raw.language === 'hinglish' ? raw.language : DEFAULT_ROAST_SETTINGS.language;
  return { roast: raw.roast === '1', memes: raw.memes === '1', language, memesPerDay: MEMES_PER_DAY_CHOICES.find((n) => String(n) === raw.perDay) ?? 1 };
}

export async function loadRoastSettings(db: SQLiteDatabase): Promise<RoastSettings> {
  const [roast, memes, language, perDay] = await Promise.all([
    getSetting(db, ROAST_KEYS.roast),
    getSetting(db, ROAST_KEYS.memes),
    getSetting(db, ROAST_KEYS.language),
    getSetting(db, ROAST_KEYS.perDay),
  ]);
  return parseRoastSettings({ roast, memes, language, perDay });
}

export async function saveRoastSettings(db: SQLiteDatabase, next: RoastSettings): Promise<void> {
  await Promise.all([
    setSetting(db, ROAST_KEYS.roast, next.roast ? '1' : '0'),
    setSetting(db, ROAST_KEYS.memes, next.memes ? '1' : '0'),
    setSetting(db, ROAST_KEYS.language, next.language),
    setSetting(db, ROAST_KEYS.perDay, String(next.memesPerDay)),
  ]);
}
