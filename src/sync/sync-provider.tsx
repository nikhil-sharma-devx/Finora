import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { emitLocalChange, onLocalChange } from '@/db/changes';
import { getSetting } from '@/db/repository';
import { useAuth } from '@/features/auth/auth-context';
import { useIsPro } from '@/features/pro/use-is-pro';
import { supabase } from '@/lib/supabase';

import { syncNow } from './sync-engine';

type SyncState = 'off' | 'idle' | 'syncing' | 'error';
type ActiveState = Exclude<SyncState, 'off'>;

interface SyncValue {
  state: SyncState;
  lastSyncedAt: string | null;
  error: string | null;
  requestSync: () => void;
  /** Syncs now and waits for it. True when everything reached the cloud. */
  syncAndWait: () => Promise<boolean>;
}

const SyncContext = createContext<SyncValue | null>(null);

/** Wait this long after the last local edit before uploading, so a burst of edits becomes one sync. */
const DEBOUNCE_MS = 3000;
/**
 * After a failed sync (usually: offline), try again after these delays while the app is open, so
 * coming back online uploads pending changes without the user tapping retry. The last one repeats.
 */
const RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 300_000];

/** Delay before the automatic retry after ailures failed syncs in a row (1 or more). */
export function retryDelayMs(failures: number): number {
  return RETRY_DELAYS_MS[Math.min(Math.max(failures, 1), RETRY_DELAYS_MS.length) - 1];
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const isPro = useIsPro();
  const enabled = Boolean(user) && isPro;

  const [activeState, setState] = useState<ActiveState>('idle');
  const state: SyncState = enabled ? activeState : 'off';
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const running = useRef<Promise<boolean> | null>(null);
  const again = useRef(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Failed syncs in a row; drives the automatic retry below. */
  const [failures, setFailures] = useState(0);
  const userId = user?.id;

  /** Resolves true when the sync finished without an error (e.g. not offline). */
  const run = useCallback((): Promise<boolean> => {
    if (!userId || !enabled) return Promise.resolve(false);
    if (running.current) {
      again.current = true; // a change arrived mid-sync: run once more afterwards
      return running.current;
    }
    const job = (async () => {
      setState('syncing');
      try {
        do {
          again.current = false;
          const { pulledChanges } = await syncNow(db, supabase, userId);
          // Let screens reload data that arrived from other devices.
          if (pulledChanges) emitLocalChange();
        } while (again.current);
        setLastSyncedAt(await getSetting(db, 'sync_last_synced_at'));
        setError(null);
        setState('idle');
        setFailures(0);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setState('error');
        setFailures((n) => n + 1);
        return false;
      } finally {
        running.current = null;
      }
    })();
    running.current = job;
    return job;
  }, [db, enabled, userId]);

  // After a failure (usually: offline), try again on a growing delay, so pending changes upload once
  // the phone is back online without the user tapping retry. Each new failure re-arms it; success,
  // signing out or leaving the provider clears it. Returning to the app also syncs (below).
  useEffect(() => {
    if (!enabled || activeState !== 'error' || failures === 0) return;
    const timer = setTimeout(() => void run(), retryDelayMs(failures));
    return () => clearTimeout(timer);
  }, [activeState, enabled, failures, run]);

  // Sync on sign-in / launch, and whenever the app returns to the foreground.
  useEffect(() => {
    if (!enabled) return;
    getSetting(db, 'sync_last_synced_at').then(setLastSyncedAt);
    const initial = setTimeout(run, 0);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run();
    });
    return () => {
      clearTimeout(initial);
      sub.remove();
    };
  }, [db, enabled, run]);

  // Upload shortly after local edits. Changes emitted by sync itself are ignored while it runs.
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = onLocalChange(() => {
      if (running.current) return;
      if (debounce.current) clearTimeout(debounce.current);
      debounce.current = setTimeout(run, DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [enabled, run]);

  const value = useMemo(
    () => ({ state, lastSyncedAt, error, requestSync: () => void run(), syncAndWait: run }),
    [state, lastSyncedAt, error, run],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync must be used inside SyncProvider');
  return value;
}
