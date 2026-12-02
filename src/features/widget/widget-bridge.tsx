/**
 * Keeps the home-screen widget in step with the data while the app runs:
 * redraws it (debounced) after every local change, when the currency or
 * privacy mode changes (settings that emit no local change), when the app
 * comes back to the foreground (e.g. on a new day) and as it leaves it.
 */
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { onLocalChange } from '@/db/changes';
import { usePrivacy } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';

import { requestFinoraWidgetUpdate } from './widget-update';

/** A burst of edits (an import, a sync) redraws the widget once. */
export const WIDGET_CHANGE_DEBOUNCE_MS = 2000;

export interface WidgetRefreshDeps {
  update: (db: SQLiteDatabase) => Promise<void>;
  subscribeChanges: (listener: () => void) => () => void;
  subscribeAppState: (listener: (state: AppStateStatus) => void) => () => void;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

const defaultDeps: WidgetRefreshDeps = {
  update: requestFinoraWidgetUpdate,
  subscribeChanges: onLocalChange,
  subscribeAppState: (listener) => {
    const sub = AppState.addEventListener('change', listener);
    return () => sub.remove();
  },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Starts the automatic redraws. Returns a stop function and `schedule`, which
 * queues a debounced redraw (for changes the caller notices itself).
 */
export function startWidgetAutoRefresh(
  db: SQLiteDatabase,
  deps: WidgetRefreshDeps = defaultDeps,
): { stop: () => void; schedule: () => void } {
  let timer: unknown = null;
  const cancel = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  const run = () => {
    cancel();
    deps.update(db).catch(() => {});
  };
  const schedule = () => {
    cancel();
    timer = deps.setTimer(run, WIDGET_CHANGE_DEBOUNCE_MS);
  };
  const unsubscribeChanges = deps.subscribeChanges(schedule);
  const unsubscribeAppState = deps.subscribeAppState((state) => {
    // Leaving the app: draw now, before Android may freeze the process. Returning: catch up (a new day, a sync).
    if (state === 'background') run();
    else if (state === 'active') schedule();
  });
  return {
    stop: () => {
      unsubscribeChanges();
      unsubscribeAppState();
      cancel();
    },
    schedule,
  };
}

/**
 * Mount once inside the SQLite, settings and privacy providers (e.g. next to
 * the root layout's other housekeeping). Renders nothing.
 */
export function WidgetBridge(): null {
  const db = useSQLiteContext();
  const { currency } = useSettings();
  const { hidden, startHidden } = usePrivacy();

  useEffect(() => startWidgetAutoRefresh(db).stop, [db]);

  useEffect(() => {
    // Also the first draw at launch. Debounced: privacy and currency are saved just after the state changes.
    const timer = setTimeout(() => {
      requestFinoraWidgetUpdate(db).catch(() => {});
    }, WIDGET_CHANGE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [db, currency, hidden, startHidden]);

  return null;
}
