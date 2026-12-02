import { Redirect, router } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { getSetting } from '@/db/repository';
import { SYNC_USER_KEY, useAuth } from '@/features/auth/auth-context';
import { useSettings } from '@/features/settings/settings-context';
import { useIsWide } from '@/ui/layout';
import { useTheme } from '@/ui/theme';

// Sending someone to Sign in because their session ended is done once per app launch, so closing the
// sign-in screen does not bounce them straight back to it.
const askedToSignIn = { value: false };

export default function TabsLayout() {
  const t = useTheme();
  const db = useSQLiteContext();
  const { onboarded, setOnboarded } = useSettings();
  const { user, ready } = useAuth();
  const wide = useIsWide();
  // The account this phone's data belongs to (null for a guest); undefined until it has been read.
  const [owner, setOwner] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    getSetting(db, SYNC_USER_KEY)
      .then((value) => setOwner(value ?? null))
      .catch(() => setOwner(null));
  }, [db, user]);

  // Signed in: there is nothing to set up, so a restored or fresh phone goes straight to Home.
  useEffect(() => {
    if (user && !onboarded) void setOnboarded();
  }, [user, onboarded, setOnboarded]);

  // This phone belongs to an account but its session is gone (expired or revoked): ask to sign in again.
  const sessionLost = ready && owner !== undefined && owner !== null && !user;
  useEffect(() => {
    if (sessionLost && !askedToSignIn.value) {
      askedToSignIn.value = true;
      router.push('/sign-in');
    }
  }, [sessionLost]);

  if (!ready || owner === undefined) return null;
  // A signed-in user never sees welcome or sign-in: straight to the tabs (Home). A guest still gets the welcome flow.
  if (!user && !sessionLost && !onboarded) return <Redirect href="/onboarding" />;

  return (
    <NativeTabs
      // Wide screens: iPad can turn the tab bar into a sidebar; Android keeps labels on every tab,
      // since there is room and icons alone are ambiguous.
      sidebarAdaptable={wide}
      labelVisibilityMode="labeled"
      backgroundColor={t.surface}
      indicatorColor={t.primarySoft}
      labelStyle={{ default: { color: t.textMuted }, selected: { color: t.primary } }}
      iconColor={{ default: t.textMuted, selected: t.primary }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="home" sf="house.fill" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="transactions">
        <NativeTabs.Trigger.Label>Activity</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="receipt_long" sf="list.bullet" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="accounts">
        <NativeTabs.Trigger.Label>Accounts</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="account_balance_wallet" sf="creditcard.fill" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="budgets">
        <NativeTabs.Trigger.Label>Plan</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="event_repeat" sf="calendar.badge.clock" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="person" sf="person.fill" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
