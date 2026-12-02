import type { SQLiteDatabase } from 'expo-sqlite';

import { emitLocalChange } from '@/db/changes';
import type { IsoDate } from '@/domain/dates';

import type { JournalEntry } from './journal';

interface Row {
  id: string;
  week_start: string;
  spent_on: string;
  feeling: string;
  mood: string;
}

const toEntry = (r: Row): JournalEntry => ({ id: r.id, weekStart: r.week_start, spentOn: r.spent_on, feeling: r.feeling, mood: r.mood });

export const JOURNAL_FIELD_MAX = 200;

/** Saves the entry for a week, replacing what was there. Throws when there is nothing to save. */
export async function saveJournalEntry(db: SQLiteDatabase, input: { weekStart: IsoDate; spentOn: string; feeling: string; mood: string }): Promise<void> {
  const spentOn = input.spentOn.trim().slice(0, JOURNAL_FIELD_MAX);
  const feeling = input.feeling.trim().slice(0, JOURNAL_FIELD_MAX);
  if (spentOn === '' && feeling === '' && input.mood === '') throw new Error('Write a line or pick a mood first.');
  const stamp = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO journal_entries (id, week_start, spent_on, feeling, mood, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT (week_start) DO UPDATE SET spent_on = excluded.spent_on, feeling = excluded.feeling, mood = excluded.mood,
       deleted_at = NULL, updated_at = excluded.updated_at, dirty = 1`,
    [`journal-${input.weekStart}`, input.weekStart, spentOn, feeling, input.mood, stamp, stamp],
  );
  emitLocalChange();
}

export async function getJournalEntry(db: SQLiteDatabase, weekStart: IsoDate): Promise<JournalEntry | null> {
  const row = await db.getFirstAsync<Row>(
    `SELECT id, week_start, spent_on, feeling, mood FROM journal_entries WHERE week_start = ? AND deleted_at IS NULL`,
    [weekStart],
  );
  return row ? toEntry(row) : null;
}

/** Newest week first. */
export async function listJournalEntries(db: SQLiteDatabase, limit = 52): Promise<JournalEntry[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT id, week_start, spent_on, feeling, mood FROM journal_entries WHERE deleted_at IS NULL ORDER BY week_start DESC LIMIT ?`,
    [limit],
  );
  return rows.map(toEntry);
}

export async function deleteJournalEntry(db: SQLiteDatabase, id: string): Promise<void> {
  const stamp = new Date().toISOString();
  await db.runAsync(`UPDATE journal_entries SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [stamp, stamp, id]);
  emitLocalChange();
}
