import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { onLocalChange } from '@/db/changes';
import { processDueRecurring } from '@/db/planning-repository';
import { todayIso } from '@/domain/dates';
import { isDailyDigestOn, rescheduleDailyDigest, syncDigestBackgroundTask } from '@/features/digest/daily-digest';
import { useDailyDigestAutoRefresh } from '@/features/digest/digest-refresh';
// Defines the digest's background task at bundle load (see the module).
import '@/features/digest/digest-task';
import { usePrivacy } from '@/features/privacy/privacy';
import { usePushDigest } from '@/features/push/use-push-digest';
import { rescheduleRecurringReminders } from '@/features/reminders/recurring-reminders';
import { useSettings } from '@/features/settings/settings-context';

import { rescheduleCardReminders } from './card-reminders';
import { catchUpEmis } from './emi-catch-up';

const DEBOUNCE_MS = 5000;

/**
 * Background housekeeping, rendering nothing:
 * - records automatic recurring transactions that have come due (at launch and on returning to the app);
 * - keeps card due-date reminders, bill reminders, the weekly summary and the daily digest in step with the data;
 * - refreshes the daily digest's figures each time the app comes back to the foreground.
 */
export function CardRemindersScheduler() {
  const db = useSQLiteContext();
  const { currency } = useSettings();
  const { hidden, startHidden } = usePrivacy();
  // Re-plans the digest on data changes, on return, and the instant the app goes to the background (key on iOS).
  useDailyDigestAutoRefresh();
  // Signed in with sync: Finora's server sends the digest as a push instead (and the local one stays cancelled).
  usePushDigest();

  useEffect(() => {
    const reschedule = () => {
      rescheduleCardReminders(db, currency);
      rescheduleRecurringReminders(db, currency);
      rescheduleDailyDigest(db);
    };
    const catchUp = () =>
      processDueRecurring(db, todayIso())
        .catch((e) => console.warn('Recurring catch-up failed', e))
        .then(() => catchUpEmis(db))
        .catch((e) => console.warn('EMI catch-up failed', e));

    let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      catchUp().finally(reschedule);
      // Re-register the background refresh if needed (e.g. after a reinstall restored settings).
      isDailyDigestOn(db)
        .then(syncDigestBackgroundTask)
        .catch(() => {});
    }, 0);
    const unsubscribe = onLocalChange(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(reschedule, DEBOUNCE_MS);
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') catchUp().finally(() => rescheduleDailyDigest(db));
    });
    return () => {
      unsubscribe();
      appState.remove();
      if (timer) clearTimeout(timer);
    };
  }, [db, currency]);

  // Notifications show on the lock screen: re-plan them with or without amounts when privacy mode changes.
  useEffect(() => {
    const timer = setTimeout(() => {
      rescheduleCardReminders(db, currency);
      rescheduleRecurringReminders(db, currency);
      rescheduleDailyDigest(db);
    }, 500);
    return () => clearTimeout(timer);
  }, [db, currency, hidden, startHidden]);

  return null;
}
