import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';

import { newPasswordProblem } from '@/domain/password';
import { useAuth } from '@/features/auth/auth-context';
import { NewPasswordFields } from '@/features/auth/password-fields';
import { displayName, nameProblem, type ProfileName } from '@/features/profile/profile-name';
import { loadProfileName, saveProfileName } from '@/features/profile/profile-store';
import { supabase } from '@/lib/supabase';
import { Button, Card, IconBadge, Screen, SectionHeader, Text, TextField } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

/** Your profile: name and nickname (works signed out too), and, when signed in, password and deleting the account. */
export default function ProfileScreen() {
  const t = useTheme();
  const db = useSQLiteContext();
  const toast = useToast();
  const { user, deleteAccount } = useAuth();

  const [name, setName] = useState<ProfileName | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<'password' | 'code' | 'delete' | null>(null);
  // Which action the emailed code unlocks; null while the code sheet is closed.
  const [codeFor, setCodeFor] = useState<'password' | 'delete' | null>(null);
  const [code, setCode] = useState('');

  useEffect(() => {
    loadProfileName(db).then(setName);
  }, [db]);

  const email = user?.email ?? null;
  const problem = name ? nameProblem(name) : null;
  const passwordProblem = password || confirm ? newPasswordProblem(password, confirm) : 'empty';

  async function saveName() {
    if (!name || problem) return;
    setSavingName(true);
    try {
      await saveProfileName(db, name, { toAccount: user !== null });
      toast({ message: `Saved. Home will greet you as ${displayName(name)}` });
    } catch (e) {
      Alert.alert('Saved on this phone only', `Could not save it to your account: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSavingName(false);
    }
  }

  /** Emails a 6-digit code to the account's address and opens the code sheet for `purpose`. */
  async function sendCode(purpose: 'password' | 'delete') {
    if (!email) return;
    setBusy('code');
    try {
      const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
      if (error) throw error;
      setCode('');
      setCodeFor(purpose);
    } catch (e) {
      Alert.alert('Could not send the code', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  /** Changing the password first needs a code emailed to the account, so a borrowed phone cannot change it. */
  function changePassword() {
    if (passwordProblem) return;
    void sendCode('password');
  }

  /** Step 1: confirm, then email a 6-digit code to the account's address. */
  function startDelete() {
    if (!email) return;
    Alert.alert(
      'Delete your account?',
      `This permanently deletes your Finora account and all data backed up to the cloud, and removes it from this phone. It cannot be undone.\n\nTo confirm it’s you, we’ll email a code to ${email}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send code',
          style: 'destructive',
          onPress: () => void sendCode('delete'),
        },
      ],
    );
  }

  /** Step 2: the code proves whoever is acting owns the email; only then is the password changed or the account deleted. */
  async function confirmCode() {
    if (!email || code.length < 6 || !codeFor) return;
    const purpose = codeFor;
    setBusy(purpose);
    try {
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' });
      if (error) throw new Error('That code is wrong or has expired. Request a new one.');
      if (purpose === 'password') {
        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) throw updateError;
        setPassword('');
        setConfirm('');
        setCodeFor(null);
        toast({ message: 'Password updated' });
      } else {
        await deleteAccount();
        setCodeFor(null);
        router.dismissAll();
        toast({ message: 'Your account and data have been deleted' });
      }
    } catch (e) {
      Alert.alert(purpose === 'password' ? 'Password not changed' : 'Account not deleted', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const update = (changes: Partial<ProfileName>) => setName((n) => n && { ...n, ...changes });

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: 'Your profile' }} />
      <Card>
        <View style={styles.row}>
          <IconBadge icon="user" color={t.primary} size={48} />
          <View style={styles.flex}>
            <Text variant="headline" numberOfLines={1}>
              {name && displayName(name) ? displayName(name) : 'Your name'}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {email ?? 'Not signed in. Your name is kept on this phone.'}
            </Text>
          </View>
        </View>
      </Card>

      <SectionHeader title="Name" />
      {name && (
        <Card>
          <View style={styles.names}>
            <View style={styles.flex}>
              <TextField label="First name" value={name.firstName} onChangeText={(v) => update({ firstName: v })} placeholder="Required" autoCapitalize="words" maxLength={40} />
            </View>
            <View style={styles.flex}>
              <TextField label="Last name" value={name.lastName} onChangeText={(v) => update({ lastName: v })} placeholder="Optional" autoCapitalize="words" maxLength={40} />
            </View>
          </View>
          <TextField label="Nickname" value={name.nickname} onChangeText={(v) => update({ nickname: v })} placeholder="Optional, e.g. Nik" maxLength={30} />
          <View style={styles.switchRow}>
            <View style={styles.flex}>
              <Text variant="label">Greet me by my nickname</Text>
              <Text variant="caption" tone="muted">
                Home shows “Hi {name.useNickname && name.nickname.trim() ? name.nickname.trim() : [name.firstName, name.lastName].filter((s) => s.trim()).join(' ') || '…'}”
              </Text>
            </View>
            <Switch
              value={name.useNickname}
              disabled={!name.nickname.trim()}
              onValueChange={(v) => update({ useNickname: v })}
              trackColor={{ true: t.primary, false: t.border }}
              accessibilityLabel="Greet me by my nickname"
            />
          </View>
          {problem && (
            <Text variant="caption" color={t.expense}>
              {problem}
            </Text>
          )}
          <Button title="Save name" variant="secondary" onPress={saveName} loading={savingName} disabled={problem !== null} />
        </Card>
      )}

      {user ? (
        <>
          <SectionHeader title="Password" />
          <Card>
            <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} label="New password" />
            <Button title="Email me a code to change it" variant="secondary" onPress={changePassword} loading={busy === 'code'} disabled={passwordProblem !== null || busy !== null} />
          </Card>

          <SectionHeader title="Danger zone" />
          <Card>
            <Text variant="bodyStrong">Delete account</Text>
            <Text variant="caption" tone="muted">
              Permanently removes your account and everything stored in the cloud. We’ll email you a code to confirm it’s you.
            </Text>
            <Button title="Delete my account" icon="trash-2" variant="danger" onPress={startDelete} loading={busy === 'code'} disabled={busy !== null} />
          </Card>
        </>
      ) : (
        <Button title="Sign in to back up and sync" variant="ghost" onPress={() => router.push('/sign-in')} />
      )}

      <Sheet visible={codeFor !== null} title="Enter the code" onClose={() => busy === null && setCodeFor(null)}>
        <Text tone="muted">
          We emailed a 6-digit code to {email}. Enter it to {codeFor === 'password' ? 'change your password' : 'permanently delete your account'}. Not there? Check your spam folder.
        </Text>
        <TextField
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
          placeholder="000000"
          keyboardType="number-pad"
          autoComplete="one-time-code"
          maxLength={6}
          accessibilityLabel="Email code"
          style={styles.code}
        />
        {codeFor === 'password' ? (
          <Button title="Change password" icon="lock" onPress={confirmCode} loading={busy === 'password'} disabled={code.length < 6 || busy !== null} />
        ) : (
          <Button title="Delete my account" variant="danger" icon="trash-2" onPress={confirmCode} loading={busy === 'delete'} disabled={code.length < 6 || busy !== null} />
        )}
        <Button title="Send a new code" variant="ghost" onPress={() => codeFor && void sendCode(codeFor)} disabled={busy !== null} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  names: { flexDirection: 'row', gap: space.md },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  code: { fontSize: 28, letterSpacing: 10, textAlign: 'center', fontFamily: 'Inter_700Bold' },
});
