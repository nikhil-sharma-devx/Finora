import type { SQLiteDatabase } from 'expo-sqlite';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import { useLiveQuery } from '@/lib/use-live-query';

import { displayName, EMPTY_PROFILE, nameFromAccount, PROFILE_KEYS, toMetadata, type ProfileName } from './profile-name';

export async function loadProfileName(db: SQLiteDatabase): Promise<ProfileName> {
  const [firstName, lastName, nickname, useNickname] = await Promise.all([
    getSetting(db, PROFILE_KEYS.firstName),
    getSetting(db, PROFILE_KEYS.lastName),
    getSetting(db, PROFILE_KEYS.nickname),
    getSetting(db, PROFILE_KEYS.useNickname),
  ]);
  return { firstName: firstName ?? '', lastName: lastName ?? '', nickname: nickname ?? '', useNickname: useNickname === '1' };
}

/** Saves on the phone, and to the account when signed in (so another phone gets it). */
export async function saveProfileName(db: SQLiteDatabase, p: ProfileName, options: { toAccount: boolean }): Promise<void> {
  await Promise.all([
    setSetting(db, PROFILE_KEYS.firstName, p.firstName.trim()),
    setSetting(db, PROFILE_KEYS.lastName, p.lastName.trim()),
    setSetting(db, PROFILE_KEYS.nickname, p.nickname.trim()),
    setSetting(db, PROFILE_KEYS.useNickname, p.useNickname ? '1' : '0'),
  ]);
  emitLocalChange();
  if (options.toAccount) {
    const { error } = await supabase.auth.updateUser({ data: toMetadata(p) });
    if (error) throw error;
  }
}

/** The name Home greets the user with ('' until known). */
export function useDisplayName(): string {
  const { data } = useLiveQuery(loadProfileName, []);
  return displayName(data ?? EMPTY_PROFILE);
}

/**
 * On sign-in: takes the name saved in the account (from another phone), or gives the account one from
 * Google or the email address, so every user is greeted by name. Renders nothing.
 */
export function ProfileNameSync() {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const email = user?.email ?? null;
  const metadata = user?.user_metadata;
  useEffect(() => {
    if (!userId) return;
    (async () => {
      const fromAccount = nameFromAccount(metadata, email);
      if (fromAccount.fromFinora) {
        await saveProfileName(db, fromAccount, { toAccount: false });
        return;
      }
      // Not saved in the account yet: keep a name typed on this phone, else use Google's or the email's.
      const local = await loadProfileName(db);
      const name = local.firstName ? local : fromAccount;
      if (name.firstName) await saveProfileName(db, name, { toAccount: true });
    })().catch((e) => console.warn('Profile name sync failed', e));
    // Once per signed-in user; metadata changes made here would otherwise re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, userId]);
  return null;
}
