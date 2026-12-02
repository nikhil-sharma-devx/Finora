/**
 * Keeps the scheduled daily digest in step with the data while the app runs.
 *
 * The digest is a local notification with fixed text, and on iOS background
 * refreshes happen only when the system chooses. The most reliable moment to
 * write fresh figures is therefore right as the app leaves the foreground,
 * which is what `startDigestAutoRefresh` does, besides re-planning after every
 * data change and on returning to the app.
 */
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { onLocalChange } from '@/db/changes';
import { usePrivacy } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';

import { rescheduleDailyDigest } from './daily-digest';

/** Short, so a quick run of edits re-plans once, but well within the time iOS allows before suspending. */
export const DIGEST_CHANGE_DEBOUNCE_MS = 1500;

/** What to do with the digest on an app-state change. */
export function digestActionFor(state: AppStateStatus): 'refresh' | 'flush' | null {
  if (state === 'active') return 'refresh';
  // 'inactive' (iOS: app switcher, incoming call, Control Centre) usually comes just before 'background';
  // re-planning on both gives the best chance of finishing before the app is suspended.
  if (state === 'background' || state === 'inactive') return 'flush';
  return null;
}

export interface DigestRefreshDeps {
  reschedule: (db: SQLiteDatabase) => Promise<void>;
  subscribeChanges: (listener: () => void) => () => void;
  subscribeAppState: (listener: (state: AppStateStatus) => void) => () => void;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

const defaultDeps: DigestRefreshDeps = {
  reschedule: rescheduleDailyDigest,
  subscribeChanges: onLocalChange,
  subscribeAppState: (listener) => {
    const sub = AppState.addEventListener('change', listener);
    return () => sub.remove();
  },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Re-plans the digest after data changes (transactions, budgets, accounts,
 * recurring items: everything that emits a local change), when the app comes
 * back, and immediately (skipping the debounce) when it goes to the
 * background or becomes inactive. Returns a function that stops it.
 */
export function startDigestAutoRefresh(db: SQLiteDatabase, deps: DigestRefreshDeps = defaultDeps): () => void {
  let timer: unknown = null;
  const run = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
    deps.reschedule(db).catch(() => {});
  };
  const unsubscribeChanges = deps.subscribeChanges(() => {
    if (timer !== null) deps.clearTimer(timer);
    timer = deps.setTimer(run, DIGEST_CHANGE_DEBOUNCE_MS);
  });
  const unsubscribeAppState = deps.subscribeAppState((state) => {
    if (digestActionFor(state)) run();
  });
  return () => {
    unsubscribeChanges();
    unsubscribeAppState();
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
}

/**
 * Mount once inside the database, settings and privacy providers (e.g. in
 * the root layout's housekeeping component). Also re-plans when the currency
 * or privacy mode changes, since those are settings that do not emit a
 * local change.
 */
export function useDailyDigestAutoRefresh(): void {
  const db = useSQLiteContext();
  const { currency } = useSettings();
  const { hidden, startHidden } = usePrivacy();

  useEffect(() => startDigestAutoRefresh(db), [db]);

  useEffect(() => {
    rescheduleDailyDigest(db);
  }, [db, currency, hidden, startHidden]);
}
