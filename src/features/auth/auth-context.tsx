import type { Session, User } from '@supabase/supabase-js';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getSetting, setSetting, wipeLocalData as wipeDatabase } from '@/db/repository';
import { unregisterPushDigestForSignOut } from '@/features/push/push-registration';
import { clearLocalReceipts } from '@/features/receipts/receipts';
import { supabase } from '@/lib/supabase';

/** Removes everything personal from this phone: the database and receipt photos. */
async function wipeLocalData(db: Parameters<typeof wipeDatabase>[0]): Promise<void> {
  await wipeDatabase(db);
  clearLocalReceipts();
}

/** The account whose data is currently stored on this phone. Absent = guest data. */
export const SYNC_USER_KEY = 'sync_user_id';

interface AuthValue {
  user: User | null;
  /** False until the stored session has been read on launch. */
  ready: boolean;
  /** Signs out and removes this account's data from the phone. */
  signOut: () => Promise<void>;
  /** Permanently deletes the account and its cloud data, then signs out. */
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  /**
   * Guest data is adopted by the first account that signs in. If a different
   * account signs in later, the previous account's data is removed from the
   * phone first, so it is never uploaded into the wrong account.
   */
  const claimLocalData = useCallback(
    async (user: User) => {
      const owner = await getSetting(db, SYNC_USER_KEY);
      if (owner && owner !== user.id) await wipeLocalData(db);
      if (owner !== user.id) await setSetting(db, SYNC_USER_KEY, user.id);
    },
    [db],
  );

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      if (data.session) await claimLocalData(data.session.user);
      setSession(data.session);
      setReady(true);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, next) => {
      // Never await Supabase calls inside this callback; defer the work instead.
      setTimeout(async () => {
        if (next) await claimLocalData(next.user);
        if (active) setSession(next);
      }, 0);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [claimLocalData]);

  const signOut = useCallback(async () => {
    // While the session still exists: stop the server sending this account's daily summary to this phone.
    await unregisterPushDigestForSignOut(db);
    await supabase.auth.signOut();
    await wipeLocalData(db);
  }, [db]);

  const deleteAccount = useCallback(async () => {
    const { error } = await supabase.functions.invoke('delete-account', { method: 'POST' });
    if (error) throw new Error('Could not delete your account. Check your connection and try again.');
    await supabase.auth.signOut({ scope: 'local' });
    await wipeLocalData(db);
  }, [db]);

  const value = useMemo(
    () => ({ user: session?.user ?? null, ready, signOut, deleteAccount }),
    [session, ready, signOut, deleteAccount],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
