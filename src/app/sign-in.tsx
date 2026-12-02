import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { SignInCancelledError, signInWithGoogle } from '@/features/auth/oauth';
import { NewPasswordFields } from '@/features/auth/password-fields';
import { isGoogleSignInEnabled } from '@/features/auth/providers';
import { nameProblem } from '@/features/profile/profile-name';
import { saveProfileName } from '@/features/profile/profile-store';
import { newPasswordProblem } from '@/domain/password';
import { supabase } from '@/lib/supabase';
import { KeyboardView } from '@/ui/keyboard-view';
import { Icon } from '@/ui/icon';
import { Button, Card, Segmented, Text, TextField } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

type Busy = 'google' | 'password' | 'code' | 'verify' | null;
type Mode = 'signin' | 'signup';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignInScreen() {
  const t = useTheme();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const db = useSQLiteContext();
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  /** 'signup' confirms a new account; 'email' signs in an existing one. */
  const [codeType, setCodeType] = useState<'email' | 'signup'>('email');
  const [busy, setBusy] = useState<Busy>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);

  useEffect(() => {
    isGoogleSignInEnabled().then(setGoogleEnabled);
  }, []);

  const trimmedEmail = email.trim();
  const emailValid = EMAIL_PATTERN.test(trimmedEmail);
  // A new account needs a first name and a strong password typed twice.
  const signupProblem = mode === 'signup' ? (nameProblem({ firstName, lastName, nickname: '' }) ?? newPasswordProblem(password, confirm)) : null;
  const passwordValid = mode === 'signup' ? signupProblem === null : password.length > 0;

  async function attempt(kind: Exclude<Busy, null>, action: () => Promise<void>) {
    setBusy(kind);
    try {
      await action();
    } catch (e) {
      if (!(e instanceof SignInCancelledError)) Alert.alert('Sign-in failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const done = () => {
    toast({ message: 'Signed in. Your data is syncing' });
    // When the app sent the user here because their session ended there is nothing behind this screen: go Home.
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const google = () =>
    attempt('google', async () => {
      await signInWithGoogle();
      done();
    });

  const submitPassword = () =>
    attempt('password', async () => {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password });
        if (error) throw error;
        done();
        return;
      }
      const name = { firstName: firstName.trim(), lastName: lastName.trim(), nickname: '', useNickname: false };
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: { data: { first_name: name.firstName, last_name: name.lastName } },
      });
      if (error) throw error;
      await saveProfileName(db, name, { toAccount: false });
      if (data.session) {
        done();
      } else {
        // Email confirmation is on: the email contains a 6-digit code to enter below.
        setCodeType('signup');
        setCodeSent(true);
      }
    });

  const sendCode = () =>
    attempt('code', async () => {
      const { error } = await supabase.auth.signInWithOtp({ email: trimmedEmail });
      if (error) throw error;
      setCodeType('email');
      setCodeSent(true);
    });

  const verifyCode = () =>
    attempt('verify', async () => {
      const { error } = await supabase.auth.verifyOtp({ email: trimmedEmail, token: code.trim(), type: codeType });
      if (error) throw error;
      done();
    });

  if (codeSent) {
    return (
      <ScrollView style={{ backgroundColor: t.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.badge, { backgroundColor: t.primarySoft }]}>
          <Icon name="mail" size={28} color={t.primary} />
        </View>
        <Text variant="title" center>
          Check your email
        </Text>
        <Text tone="muted" center>
          {codeType === 'signup' ? 'To confirm your account, enter' : 'Enter'} the 6-digit code we sent to {trimmedEmail}. It expires in 10
          minutes. Not there? Check your spam folder.
        </Text>
        <TextField
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
          placeholder="000000"
          keyboardType="number-pad"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          accessibilityLabel="Email code"
          style={styles.code}
        />
        <Button title="Verify" onPress={verifyCode} loading={busy === 'verify'} disabled={code.length < 6 || busy !== null} />
        <Button title="Use a different email" variant="ghost" onPress={() => setCodeSent(false)} disabled={busy !== null} />
      </ScrollView>
    );
  }

  return (
    <KeyboardView style={[styles.flex, { backgroundColor: t.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card>
          <View style={styles.benefits}>
            {[
              ['cloud', 'Automatic backup of all your data'],
              ['smartphone', 'Use Finora on more than one phone'],
              ['sparkles', 'AI detection for unfamiliar statements'],
            ].map(([icon, text]) => (
              <View key={text} style={styles.benefit}>
                <Icon name={icon} size={18} color={t.primary} />
                <Text variant="label" style={styles.flex}>
                  {text}
                </Text>
              </View>
            ))}
          </View>
        </Card>

        {googleEnabled && (
          <>
            <Button title="Continue with Google" variant="secondary" onPress={google} loading={busy === 'google'} disabled={busy !== null} />
            <View style={styles.divider}>
              <View style={[styles.line, { backgroundColor: t.border }]} />
              <Text variant="caption" tone="subtle">
                or with email
              </Text>
              <View style={[styles.line, { backgroundColor: t.border }]} />
            </View>
          </>
        )}

        <Segmented
          options={[
            { value: 'signin', label: 'Sign in' },
            { value: 'signup', label: 'Create account' },
          ]}
          value={mode}
          onChange={setMode}
        />
        {mode === 'signup' && (
          <View style={styles.names}>
            <View style={styles.flex}>
              <TextField label="First name" value={firstName} onChangeText={setFirstName} placeholder="Required" autoComplete="given-name" autoCapitalize="words" maxLength={40} />
            </View>
            <View style={styles.flex}>
              <TextField label="Last name" value={lastName} onChangeText={setLastName} placeholder="Optional" autoComplete="family-name" autoCapitalize="words" maxLength={40} />
            </View>
          </View>
        )}
        <TextField label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
        {mode === 'signup' ? (
          <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
        ) : (
          <TextField label="Password" value={password} onChangeText={setPassword} placeholder="Your password" secureTextEntry autoComplete="password" />
        )}
        <Button
          title={mode === 'signin' ? 'Sign in' : 'Create account'}
          onPress={submitPassword}
          loading={busy === 'password'}
          disabled={!emailValid || !passwordValid || busy !== null}
        />
        <Button title="Email me a sign-in code instead" variant="ghost" onPress={sendCode} loading={busy === 'code'} disabled={!emailValid || busy !== null} />
        <Text variant="caption" tone="subtle" center>
          Forgot your password? Sign in with an email code, then set a new one in your profile.
        </Text>
      </ScrollView>
    </KeyboardView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  names: { flexDirection: 'row', gap: space.md },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.huge },
  benefits: { gap: space.md },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  divider: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  line: { flex: 1, height: StyleSheet.hairlineWidth },
  badge: { alignSelf: 'center', width: 64, height: 64, borderRadius: radius.xl, alignItems: 'center', justifyContent: 'center', marginTop: space.xl },
  code: { fontSize: 28, letterSpacing: 10, textAlign: 'center', fontFamily: 'Inter_700Bold' },
});
