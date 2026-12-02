import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';
import { Button, Card, EmptyState, IconBadge, Screen, SectionHeader, Text, TextField } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

const MIN_PASSWORD_LENGTH = 8;

export default function ProfileScreen() {
  const t = useTheme();
  const toast = useToast();
  const { user, deleteAccount } = useAuth();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'password' | 'delete' | null>(null);

  if (!user) {
    return (
      <Screen edges={[]}>
        <EmptyState icon="user" title="Not signed in" message="Sign in to back up your data and sync it across phones." action="Sign in" onAction={() => router.replace('/sign-in')} />
      </Screen>
    );
  }

  async function changePassword() {
    setBusy('password');
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setPassword('');
      toast({ message: 'Password updated' });
    } catch (e) {
      Alert.alert('Could not update password', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function confirmDelete() {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your Finora account and all data backed up to the cloud, and removes it from this phone. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            setBusy('delete');
            try {
              await deleteAccount();
              router.dismissAll();
              toast({ message: 'Your account and data have been deleted' });
            } catch (e) {
              setBusy(null);
              Alert.alert('Could not delete account', e instanceof Error ? e.message : String(e));
            }
          },
        },
      ],
    );
  }

  return (
    <Screen edges={[]}>
      <Card>
        <View style={styles.row}>
          <IconBadge icon="user" color={t.primary} size={48} />
          <View style={styles.flex}>
            <Text variant="caption" tone="muted">
              Signed in as
            </Text>
            <Text variant="headline" numberOfLines={1}>
              {user.email}
            </Text>
          </View>
        </View>
      </Card>

      <SectionHeader title="Password" />
      <Card>
        <TextField
          label="New password"
          value={password}
          onChangeText={setPassword}
          placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
          secureTextEntry
          autoComplete="new-password"
        />
        <Button title="Update password" variant="secondary" onPress={changePassword} loading={busy === 'password'} disabled={password.length < MIN_PASSWORD_LENGTH || busy !== null} />
      </Card>

      <SectionHeader title="Danger zone" />
      <Card>
        <Text variant="bodyStrong">Delete account</Text>
        <Text variant="caption" tone="muted">
          Permanently removes your account and every transaction, account, budget and category stored in the cloud.
        </Text>
        <Button title="Delete my account" icon="trash-2" variant="danger" onPress={confirmDelete} loading={busy === 'delete'} disabled={busy !== null} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
});
