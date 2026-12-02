import type { Session, User } from '@supabase/supabase-js';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { getSetting, setSetting, wipeLocalData } from '@/db/repository';
import { finishPendingSignOut, forgetSessionOnThisPhone, readStoredSession, savePendingSignOut } from '@/features/auth/pending-sign-out';
import { captureOutbox, deleteLegacyReceiptPhotos } from '@/features/auth/sign-out-outbox';
import { getDeviceId, unregisterPushDigestForSignOut } from '@/features/push/push-registration';
import { supabase } from '@/lib/supabase';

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
        // Signing in means the phone is online: deliver anything left from an offline sign-out.
        if (next) void finishPendingSignOut();
      }, 0);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [claimLocalData]);

  // Finish any sign-out that happened offline, at launch and whenever the app comes back to the foreground.
  useEffect(() => {
    deleteLegacyReceiptPhotos();
    finishPendingSignOut();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') finishPendingSignOut();
    });
    return () => sub.remove();
  }, []);

  const signOut = useCallback(async () => {
    const stored = await readStoredSession();
    // Changes that never reached the cloud are moved out of the database before it is wiped,
    // and uploaded to this account later (see sign-out-outbox).
    const kept = stored ? await captureOutbox(db, stored.userId).catch(() => 0) : 0;
    // While the session still exists: stop the server sending this account's daily summary to this phone.
    const pushRemoved = await unregisterPushDigestForSignOut(db);
    const deviceId = await getDeviceId();

    if (kept > 0) {
      // The session must stay valid on the server to upload the outbox, so only this phone forgets it.
      const session = (await forgetSessionOnThisPhone()) ?? stored;
      if (session) await savePendingSignOut(session, deviceId).catch(() => {});
    } else {
      // 'local' forgets the session on this phone first, so it works offline, then asks the server to end it.
      // Other devices signed in to the account stay signed in.
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if ((error || !pushRemoved) && stored) {
        // Offline: the server could not be told. Finish it the next time the app is online.
        await savePendingSignOut(stored, deviceId).catch(() => {});
      }
    }
    await wipeLocalData(db);
    // If the phone is online after all, deliver the outbox right away.
    void finishPendingSignOut();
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
