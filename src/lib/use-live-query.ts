import { useFocusEffect } from 'expo-router';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useRef, useState, type DependencyList } from 'react';

import { onLocalChange } from '@/db/changes';

export interface LiveQuery<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

/**
 * Runs a database read and keeps it fresh: it reloads when the screen regains
 * focus (e.g. after an editor closes) and whenever data changes while the
 * screen is visible (local edits or a sync bringing in another device's edits).
 * Out-of-date results from slower earlier loads are discarded.
 */
export function useLiveQuery<T>(load: (db: SQLiteDatabase) => Promise<T>, deps: DependencyList): LiveQuery<T> {
  const db = useSQLiteContext();
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const reloadRef = useRef<() => void>(() => {});

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const run = () => {
        const mine = ++generation.current;
        load(db)
          .then((result) => {
            if (active && mine === generation.current) {
              setData(result);
              setError(null);
              setLoading(false);
            }
          })
          .catch((e: unknown) => {
            console.warn('Live query failed', e);
            if (active && mine === generation.current) {
              setError(e instanceof Error ? e : new Error(String(e)));
              setLoading(false);
            }
          });
      };
      reloadRef.current = run;
      run();
      const unsubscribe = onLocalChange(run);
      return () => {
        active = false;
        unsubscribe();
      };
    // Like useEffect, the caller passes the values `load` depends on; the linter cannot see through that.
    // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
    }, [db, ...deps]),
  );

  return { data, error, loading, reload: useCallback(() => reloadRef.current(), []) };
}
