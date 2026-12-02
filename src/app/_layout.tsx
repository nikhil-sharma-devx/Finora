import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { DATABASE_NAME, migrateDatabase } from '@/db/migrations';
// Defines the daily digest background task at startup, as TaskManager requires.
import '@/features/digest/digest-task';
import { CardRemindersScheduler } from '@/features/accounts/card-reminders-scheduler';
import { AuthProvider } from '@/features/auth/auth-context';
import { ProfileNameSync } from '@/features/profile/profile-store';
import { ShareIntentHandler } from '@/features/capture/share-intent';
import { CaptureBridge } from '@/features/capture/use-capture-sync';
import { AppLockGate } from '@/features/lock/app-lock';
import { configureNotifications } from '@/features/notifications/notifications';
import { PrivacyProvider } from '@/features/privacy/privacy';
import { SettingsProvider } from '@/features/settings/settings-context';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { SyncProvider } from '@/sync/sync-provider';
import { fonts, useTheme } from '@/ui/theme';
import { ErrorFallback, ScreenErrorBoundary } from '@/ui/screen-error-boundary';
import { ToastProvider } from '@/ui/toast';
import { WidgetBridge } from '@/features/widget/widget-bridge';
import { MonthlyReviewScheduler } from '@/features/insights/monthly-review-schedule';
import { UnusualSpendingWatcher } from '@/features/insights/unusual-alerts';
import { NotificationRouter } from '@/features/notifications/notification-router';
import { MemeScheduler } from '@/features/roast/meme-schedule';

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
                  <ProfileNameSync />
                  <CaptureBridge />
                  <ShareIntentHandler />
                  <WidgetBridge />
                  <NotificationRouter />
                  <UnusualSpendingWatcher />
                  <MonthlyReviewScheduler />
                  <MemeScheduler />
                  <ScreenErrorBoundary>
                  <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.background } }}>
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="onboarding" options={{ gestureEnabled: false }} />
                    <Stack.Screen name="transaction" options={modal} />
                    <Stack.Screen name="tools" options={{ headerShown: false }} />
                    <Stack.Screen name="add" options={{ headerShown: false, animation: 'none' }} />
                    <Stack.Screen name="quick-cash" options={{ headerShown: false, animation: 'none' }} />
                    <Stack.Screen name="quick-repeat" options={{ headerShown: false, animation: 'none' }} />
                    <Stack.Screen name="budget" options={modal} />
                    <Stack.Screen name="account-form" options={modal} />
                    <Stack.Screen name="card-payment" options={modal} />
                    <Stack.Screen name="card-bill" options={modal} />
                    <Stack.Screen name="category-form" options={modal} />
                    <Stack.Screen name="recurring-form" options={modal} />
                    <Stack.Screen name="goal-form" options={modal} />
                    <Stack.Screen name="loan-form" options={modal} />
                    <Stack.Screen name="emi-form" options={modal} />
                    <Stack.Screen name="card-settings" options={modal} />
                    <Stack.Screen name="cash-count" options={modal} />
                    <Stack.Screen name="home-layout" options={{ ...header, title: 'Customise Home' }} />
                    <Stack.Screen name="monthly-review" options={{ ...header, title: 'Monthly review' }} />
                    <Stack.Screen name="capture-inbox" options={{ ...header, title: 'To confirm' }} />
                    <Stack.Screen name="loans/[id]" options={{ ...header, title: '' }} />
                    <Stack.Screen name="sign-in" options={{ ...modal, title: 'Sign in' }} />
                    <Stack.Screen name="accounts/[id]" options={{ ...header, title: '' }} />
                    <Stack.Screen name="categories" options={{ ...header, title: 'Categories' }} />
                    <Stack.Screen name="templates" options={{ ...header, title: 'Templates' }} />
                    <Stack.Screen name="import" options={{ ...header, title: 'Import statement' }} />
                    <Stack.Screen name="reports" options={{ ...header, title: 'Reports' }} />
                    <Stack.Screen name="profile" options={{ ...header, title: 'Your profile' }} />
                    <Stack.Screen name="backup" options={{ ...header, title: 'Backup & restore' }} />
                    <Stack.Screen name="split-form" options={modal} />
                    <Stack.Screen name="udhar" options={{ ...header, title: 'Udhar khata' }} />
                    <Stack.Screen name="people/index"options={{ ...header, title: 'Shared expenses' }} />
                    <Stack.Screen name="people/[id]" options={{ ...header, title: '' }} />
                    <Stack.Screen name="auth-callback" />
                  </Stack>
                  </ScreenErrorBoundary>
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

/**
 * Last resort, for errors in the providers themselves. Errors in screens are
 * caught lower down by ScreenErrorBoundary, which keeps the database open.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    SplashScreen.hideAsync();
    console.error('Unhandled app error', error);
  }, [error]);
  return <ErrorFallback onRetry={retry} />;
}
