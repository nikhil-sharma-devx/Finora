import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { todayIso } from '@/domain/dates';
import { useAuth } from '@/features/auth/auth-context';
import { createBackup, parseBackup, restoreBackup, summarise } from '@/features/backup/backup';
import { Icon } from '@/ui/icon';
import { Button, Card, IconBadge, Screen, SectionHeader, Text } from '@/ui/primitives';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';
import { withAppLockPaused } from '@/features/lock/lock-pause';

export default function BackupScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const { user } = useAuth();
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);

  async function backUp() {
    setBusy('backup');
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
      const backup = await createBackup(db);
      const file = new File(Paths.cache, `finora-backup-${todayIso()}.json`);
      file.create({ overwrite: true });
      await file.write(JSON.stringify(backup));
      await withAppLockPaused(() => Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save your Finora backup' }));
      file.delete();
    } catch (e) {
      Alert.alert('Backup failed', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function restore() {
    const picked = await withAppLockPaused(() => DocumentPicker.getDocumentAsync({ type: ['application/json', '*/*'], copyToCacheDirectory: true }));
    if (picked.canceled) return;
    try {
      const backup = parseBackup(await new File(picked.assets[0].uri).text());
      const { transactions, accounts } = summarise(backup);
      Alert.alert(
        'Restore this backup?',
        `From ${new Date(backup.exportedAt).toLocaleString()}: ${transactions} transactions and ${accounts} accounts. ` +
          'It is merged with what is on this phone; for anything changed in both places, the most recent version is kept.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Restore',
            onPress: async () => {
              setBusy('restore');
              try {
                const result = await restoreBackup(db, backup);
                toast({
                  message:
                    result.restored === 0
                      ? 'Everything in the backup is already on this phone'
                      : `Restored ${result.restored} item${result.restored === 1 ? '' : 's'}${result.skipped ? ` (${result.skipped} skipped)` : ''}`,
                });
              } catch (e) {
                Alert.alert('Restore failed', e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(null);
              }
            },
          },
        ],
      );
    } catch (e) {
      Alert.alert('Could not open backup', e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Screen edges={[]}>
      <Card>
        <View style={styles.row}>
          <IconBadge icon={user ? 'cloud' : 'shield-check'} color={t.primary} />
          <View style={styles.flex}>
            <Text variant="bodyStrong">{user ? 'Your data is backed up automatically' : 'Keep a copy of your data'}</Text>
            <Text variant="caption" tone="muted">
              {user
                ? `Signed in as ${user.email}, so everything syncs to your account. A backup file is an extra copy you control.`
                : 'You’re not signed in, so your data is only on this phone. Save a backup file regularly, for example to Google Drive.'}
            </Text>
          </View>
        </View>
      </Card>

      <SectionHeader title="Back up" />
      <Card>
        <Text variant="body">
          Creates one file with all your transactions, accounts, budgets, recurring items, goals and loans. Choose where to keep it:
          Google Drive, email, or your phone&apos;s files.
        </Text>
        <Button title="Create backup file" icon="download" onPress={backUp} loading={busy === 'backup'} disabled={busy !== null} />
      </Card>

      <SectionHeader title="Restore" />
      <Card>
        <Text variant="body">
          Choose a Finora backup file. It is merged with this phone&apos;s data: nothing newer is overwritten, and restoring the same
          file twice changes nothing.
        </Text>
        <Button title="Restore from file" icon="file-up" variant="secondary" onPress={restore} loading={busy === 'restore'} disabled={busy !== null} />
      </Card>

      <View style={[styles.notice, { backgroundColor: t.surfaceAlt }]}>
        <Icon name="lock" size={16} color={t.textMuted} />
        <Text variant="caption" tone="muted" style={styles.flex}>
          Backup files are not encrypted and contain your financial records. Store them somewhere private, such as your own Google Drive.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, alignItems: 'flex-start' },
});
