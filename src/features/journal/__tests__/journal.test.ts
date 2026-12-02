import { makeMigratedDb } from '@/test-utils/sqlite';

import { formatWeek, journalReminderTime, weekStartOf } from '../journal';
import { deleteJournalEntry, getJournalEntry, listJournalEntries, saveJournalEntry } from '../repository';

jest.mock('expo-crypto', () => jest.requireActual('@/test-utils/sqlite').nodeCryptoMock());
jest.mock('@/db/changes', () => ({ emitLocalChange: jest.fn(), onLocalChange: jest.fn(() => () => {}) }));

describe('week math', () => {
  it('starts weeks on Monday, so Sunday belongs to the week before', () => {
    expect(weekStartOf('2026-12-07')).toBe('2026-12-07'); // Monday
    expect(weekStartOf('2026-12-09')).toBe('2026-12-07'); // Wednesday
    expect(weekStartOf('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(weekStartOf('2026-12-14')).toBe('2026-12-14');
    expect(weekStartOf('2027-01-01')).toBe('2026-12-28'); // across the year end
  });

  it('formats a week range', () => {
    expect(formatWeek('2026-12-28')).toBe('28 Dec – 3 Jan');
  });
});

describe('reminder time', () => {
  it('is 8 pm unless quiet hours cover it', () => {
    expect(journalReminderTime({ enabled: false, startMin: 22 * 60, endMin: 8 * 60 })).toEqual({ hour: 20, minute: 0 });
    expect(journalReminderTime({ enabled: true, startMin: 22 * 60, endMin: 8 * 60 })).toEqual({ hour: 20, minute: 0 });
  });

  it('moves to the end of a same-evening quiet window, or an hour before an overnight one', () => {
    expect(journalReminderTime({ enabled: true, startMin: 19 * 60, endMin: 21 * 60 })).toEqual({ hour: 21, minute: 0 });
    expect(journalReminderTime({ enabled: true, startMin: 19 * 60, endMin: 8 * 60 })).toEqual({ hour: 18, minute: 0 });
  });
});

describe('journal entries', () => {
  it('saves one entry per week and replaces it on a second save', async () => {
    const db = await makeMigratedDb();
    await saveJournalEntry(db, { weekStart: '2026-12-07', spentOn: ' food ', feeling: 'ok', mood: 'calm' });
    await saveJournalEntry(db, { weekStart: '2026-12-07', spentOn: 'food and a trip', feeling: 'great', mood: 'happy' });
    await saveJournalEntry(db, { weekStart: '2026-12-14', spentOn: 'rent', feeling: 'tight', mood: 'stressed' });
    expect(await getJournalEntry(db, '2026-12-07')).toMatchObject({ spentOn: 'food and a trip', feeling: 'great', mood: 'happy' });
    expect((await listJournalEntries(db)).map((e) => e.weekStart)).toEqual(['2026-12-14', '2026-12-07']);
  });

  it('refuses an empty entry, and a deleted week can be written again', async () => {
    const db = await makeMigratedDb();
    await expect(saveJournalEntry(db, { weekStart: '2026-12-07', spentOn: ' ', feeling: '', mood: '' })).rejects.toThrow();
    await saveJournalEntry(db, { weekStart: '2026-12-07', spentOn: 'a', feeling: '', mood: '' });
    const entry = await getJournalEntry(db, '2026-12-07');
    await deleteJournalEntry(db, entry!.id);
    expect(await getJournalEntry(db, '2026-12-07')).toBeNull();
    await saveJournalEntry(db, { weekStart: '2026-12-07', spentOn: 'b', feeling: '', mood: '' });
    expect((await getJournalEntry(db, '2026-12-07'))?.spentOn).toBe('b');
  });
});
