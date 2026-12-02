import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { emitLocalChange, onLocalChange } from '@/db/changes';
import { getSetting } from '@/db/repository';
import { useAuth } from '@/features/auth/auth-context';
import { useIsPro } from '@/features/pro/use-is-pro';
import { uploadPendingReceipts } from '@/features/receipts/receipts';
import { supabase } from '@/lib/supabase';

import { syncNow } from './sync-engine';

type SyncState = 'off' | 'idle' | 'syncing' | 'error';
type ActiveState = Exclude<SyncState, 'off'>;

interface SyncValue {
  state: SyncState;
  lastSyncedAt: string | null;
  error: string | null;
  requestSync: () => void;
}

const SyncContext = createContext<SyncValue | null>(null);

/** Wait this long after the last local edit before uploading, so a burst of edits becomes one sync. */
const DEBOUNCE_MS = 3000;

export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const isPro = useIsPro();
  const enabled = Boolean(user) && isPro;

  const [activeState, setState] = useState<ActiveState>('idle');
  const state: SyncState = enabled ? activeState : 'off';
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const running = useRef(false);
  const again = useRef(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userId = user?.id;

  const run = useCallback(async () => {
    if (!userId || !enabled) return;
    if (running.current) {
      again.current = true; // a change arrived mid-sync: run once more afterwards
      return;
    }
    running.current = true;
    setState('syncing');
    try {
      do {
        again.current = false;
        const { pulledChanges } = await syncNow(db, supabase, userId);
        // Receipt photos travel through cloud storage, after their transactions are uploaded.
        await uploadPendingReceipts(db, userId);
        // Let screens reload data that arrived from other devices.
        if (pulledChanges) emitLocalChange();
      } while (again.current);
      setLastSyncedAt(await getSetting(db, 'sync_last_synced_at'));
      setError(null);
      setState('idle');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
    } finally {
      running.current = false;
    }
  }, [db, enabled, userId]);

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

  const value = useMemo(() => ({ state, lastSyncedAt, error, requestSync: () => void run() }), [state, lastSyncedAt, error, run]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error('useSync must be used inside SyncProvider');
  return value;
}
