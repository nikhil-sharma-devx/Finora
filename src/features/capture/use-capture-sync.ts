/**
 * Moves payment notifications from the native queue into the local
 * `captures` table: on app start, on every return to the foreground, and as
 * they arrive while the app is open. Nothing becomes a transaction here; the
 * user confirms each capture from the "To confirm" screen.
 */
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { addNotificationListener, drainPending, isCaptureAvailable } from '../../../modules/finora-notification-capture';
import { clearOldCaptures, insertCapture } from './captures-repository';
import { notificationText, parseNotification } from './parse-notification';

// The captures table has no account column: the account is picked from `account_hint` when a capture is
// opened in the form (see matchAccount in capture-draft.ts), so a newly added or renamed account still matches.

/** Drains, parses and stores queued notifications. Returns how many new captures were saved. */
export async function syncCaptures(db: SQLiteDatabase): Promise<number> {
  if (Platform.OS !== 'android' || !isCaptureAvailable()) return 0;
  let saved = 0;
  for (const item of drainPending()) {
    const text = notificationText(item.title ?? '', item.text ?? '');
    const parsed = parseNotification(text);
    // Not a completed payment: dropped here, never stored.
    if (!parsed) continue;
    try {
      const id = await insertCapture(db, { source: item.package, text, parsed, postedAt: new Date(item.postedAt) });
      if (id) saved++;
    } catch (e) {
      console.warn('Could not save a captured payment', e);
    }
  }
  await clearOldCaptures(db);
  return saved;
}

/** Runs one sync at a time; a request during a run triggers one more run after it. */
function makeRunner(db: SQLiteDatabase) {
  let running = false;
  let again = false;
  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        await syncCaptures(db);
      } while (again);
    } catch (e) {
      console.warn('Payment capture sync failed', e);
    } finally {
      running = false;
    }
  };
  return run;
}

export function useCaptureSync(): void {
  const db = useSQLiteContext();
  useEffect(() => {
    if (Platform.OS !== 'android' || !isCaptureAvailable()) return;
    const run = makeRunner(db);
    void run();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    // New notifications while the app is open are queued natively too; the event just says "drain now".
    const native = addNotificationListener(() => void run());
    return () => {
      appState.remove();
      native.remove();
    };
  }, [db]);
}

/**
 * Mount once inside the SQLite provider (e.g. next to the other background helpers in `src/app/_layout.tsx`).
 * Renders nothing.
 */
export function CaptureBridge() {
  useCaptureSync();
  return null;
}
