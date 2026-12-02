import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { DATABASE_NAME, migrateDatabase } from '@/db/migrations';
// Defines the daily digest background task at startup, as TaskManager requires.
import '@/features/digest/digest-task';
import { CardRemindersScheduler } from '@/features/accounts/card-reminders-scheduler';
import { AuthProvider } from '@/features/auth/auth-context';
import { AppLockGate } from '@/features/lock/app-lock';
import { configureNotifications } from '@/features/notifications/notifications';
import { PrivacyProvider } from '@/features/privacy/privacy';
import { SettingsProvider } from '@/features/settings/settings-context';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SyncProvider } from '@/sync/sync-provider';
import { Icon } from '@/ui/icon';
import { Button, Text } from '@/ui/primitives';
import { fonts, space, useTheme } from '@/ui/theme';
import { ToastProvider } from '@/ui/toast';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme();
  const t = useTheme();
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });

  useEffect(() => {
    configureNotifications().catch((e) => console.warn('Notification setup failed', e));
  }, []);

  if (!fontsLoaded) return null;

  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const header = {
    headerShown: true,
    headerShadowVisible: false,
    headerStyle: { backgroundColor: t.background },
    headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 17 },
    headerTintColor: t.text,
  };
  const modal = { ...header, presentation: 'modal' as const };

  return (
    <ThemeProvider
      value={{
        ...base,
        colors: { ...base.colors, primary: t.primary, background: t.background, card: t.background, text: t.text, border: t.border },
      }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrateDatabase}>
        <SettingsProvider>
          <PrivacyProvider>
          <AuthProvider>
            <SyncProvider>
              <ToastProvider>
                <AppLockGate>
                  <CardRemindersScheduler />
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background } }}>
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
                    <Stack.Screen name="transaction" options={modal} />
                    <Stack.Screen name="budget" options={modal} />
                    <Stack.Screen name="account-form" options={modal} />
                    <Stack.Screen name="card-payment" options={modal} />
                    <Stack.Screen name="card-bill" options={modal} />
                    <Stack.Screen name="category-form" options={modal} />
                    <Stack.Screen name="recurring-form" options={modal} />
                    <Stack.Screen name="goal-form" options={modal} />
                    <Stack.Screen name="loan-form" options={modal} />
                    <Stack.Screen name="loans/[id]" options={{ ...header, title: '' }} />
                    <Stack.Screen name="sign-in" options={{ ...modal, title: 'Sign in' }} />
                    <Stack.Screen name="accounts/[id]" options={{ ...header, title: '' }} />
                    <Stack.Screen name="categories" options={{ ...header, title: 'Categories' }} />
                    <Stack.Screen name="templates" options={{ ...header, title: 'Templates' }} />
                    <Stack.Screen name="import" options={{ ...header, title: 'Import statement' }} />
                    <Stack.Screen name="reports" options={{ ...header, title: 'Reports' }} />
                    <Stack.Screen name="profile" options={{ ...header, title: 'Your account' }} />
                    <Stack.Screen name="backup" options={{ ...header, title: 'Backup & restore' }} />
                    <Stack.Screen name="split-form" options={modal} />
                    <Stack.Screen name="people/index" options={{ ...header, title: 'Shared expenses' }} />
                    <Stack.Screen name="people/[id]" options={{ ...header, title: '' }} />
                    <Stack.Screen name="auth-callback" />
                  </Stack>
                </AppLockGate>
              </ToastProvider>
            </SyncProvider>
          </AuthProvider>
          </PrivacyProvider>
        </SettingsProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}

/** Shown instead of a blank screen if a screen crashes. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const t = useTheme();
  useEffect(() => {
    SplashScreen.hideAsync();
    console.error('Unhandled screen error', error);
  }, [error]);
  return (
    <View style={[styles.error, { backgroundColor: t.background }]}>
      <Icon name="circle-alert" size={40} color={t.expense} />
      <Text variant="title" center>
        Something went wrong
      </Text>
      <Text tone="muted" center>
        Your data is safe. Try again, and if this keeps happening, restart the app.
      </Text>
      <Button title="Try again" onPress={retry} style={styles.retry} />
    </View>
  );
}

const styles = StyleSheet.create({
  error: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  retry: { alignSelf: 'stretch', marginTop: space.md },
});
