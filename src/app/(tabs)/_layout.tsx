import { Redirect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';

import { useSettings } from '@/features/settings/settings-context';
import { useIsWide } from '@/ui/layout';
import { useTheme } from '@/ui/theme';

export default function TabsLayout() {
  const t = useTheme();
  const { onboarded } = useSettings();
  const wide = useIsWide();
  if (!onboarded) return <Redirect href="/onboarding" />;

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
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon md="settings" sf="gearshape" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
