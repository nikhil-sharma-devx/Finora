import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from 'react-native';

import { ACCOUNT_DELETION_URL, PRIVACY_POLICY_URL, SUPPORT_EMAIL } from '@/constants/links';
import { countPendingChanges, getSetting, setSetting } from '@/db/repository';
import { SUPPORTED_CURRENCIES, type CurrencyCode } from '@/domain/money';
import { describeAiKey, useAiKey } from '@/features/ai-key/ai-key';
import { AiKeySheet } from '@/features/ai-key/ai-key-sheet';
import { useAuth } from '@/features/auth/auth-context';
import {
  DAILY_DIGEST_KEY,
  DAILY_DIGEST_TIME_KEY,
  rescheduleDailyDigest,
  syncDigestBackgroundTask,
  type BackgroundRefresh,
} from '@/features/digest/daily-digest';
import { DEFAULT_DIGEST_TIME, formatDigestTime, parseDigestTime, serializeDigestTime, type DigestTime } from '@/features/digest/digest-text';
import { exportTransactionsCsv } from '@/features/export/export-csv';
import { authenticate, canUseAppLock } from '@/features/lock/app-lock';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { usePrivacy } from '@/features/privacy/privacy';
import { BILLING_ENABLED, useIsPro } from '@/features/pro/use-is-pro';
import { requestPushDigestRefresh } from '@/features/push/push-registration';
import { usePushDigestStatus } from '@/features/push/use-push-digest';
import { rescheduleRecurringReminders, WEEKLY_SUMMARY_KEY } from '@/features/reminders/recurring-reminders';
import { CaptureSettingsRow } from '@/features/capture/capture-settings-row';
import { useDisplayName } from '@/features/profile/profile-store';
import { SmartNotificationSettings } from '@/features/settings/smart-notifications-settings';
import { APP_LOCK_AFTER_OPTIONS, useSettings } from '@/features/settings/settings-context';
import { PERIOD_START_DAYS } from '@/domain/dates';
import { ACCENT_OPTIONS, accentLabel, canUseDynamicAccent, resolveAccent, type AccentColors } from '@/features/theme/accents';
import type { AccentId, AppearanceMode } from '@/features/theme/theme-preference';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useSync } from '@/sync/sync-provider';
import { Icon, type IconName } from '@/ui/icon';
import { Button, Card, Chip, Divider, IconBadge, ListRow, Screen, ScreenHeader, SectionHeader, Segmented, Text } from '@/ui/primitives';
import { Sheet } from '@/ui/sheet';
import { radius, space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';
import { withAppLockPaused } from '@/features/lock/lock-pause';

const CURRENCY_NAMES: Record<CurrencyCode, string> = {
  INR: 'Indian rupee (₹)',
  USD: 'US dollar ($)',
  EUR: 'Euro (€)',
  GBP: 'British pound (£)',
  AED: 'UAE dirham',
  SGD: 'Singapore dollar',
  CAD: 'Canadian dollar',
  AUD: 'Australian dollar',
};

const APPEARANCE_OPTIONS: readonly { value: AppearanceMode; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const DIGEST_TIME_PRESETS: readonly DigestTime[] = [
  { hour: 19, minute: 0 },
  { hour: 20, minute: 0 },
  { hour: 21, minute: 0 },
  { hour: 22, minute: 0 },
];

// ---------------------------------------------------------------- building blocks

/** A card of rows separated by inset dividers. Falsy children (conditional rows) are skipped. */
function Group({ children }: { children: ReactNode[] }) {
  const items = children.filter(Boolean);
  return (
    <Card padded={false} style={styles.group}>
      {items.map((child, i) => (
        <View key={i}>
          {i > 0 && <Divider inset={52} />}
          {child}
        </View>
      ))}
    </Card>
  );
}

/** A settings row with an on/off switch. */
function SwitchRow({
  icon,
  title,
  subtitle,
  value,
  onChange,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const t = useTheme();
  return (
    <ListRow
      left={icon}
      title={title}
      subtitle={subtitle}
      // The whole row toggles, as in Android's own settings; the switch alone is a small target.
      onPress={() => onChange(!value)}
      right={
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: t.primary, false: t.borderStrong }}
          thumbColor="#FFFFFF"
          accessibilityLabel={title}
        />
      }
    />
  );
}

function AccentRow({
  id,
  label,
  subtitle,
  swatch,
  selected,
  onPress,
}: {
  id: AccentId;
  label: string;
  subtitle?: string;
  swatch: AccentColors;
  selected: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      testID={`accent-${id}`}
      onPress={onPress}
      style={({ pressed }) => [styles.accentRow, pressed && { opacity: 0.6 }]}>
      <View style={[styles.swatch, { backgroundColor: swatch.primary, borderColor: selected ? t.text : 'transparent' }]}>
        {selected && <Icon name="check" size={16} color={swatch.onPrimary} strokeWidth={3} />}
      </View>
      <View style={styles.flex}>
        <Text variant="bodyStrong">{label}</Text>
        {subtitle && (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

function toTimeDate({ hour, minute }: DigestTime): Date {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

/** 1 -> "1st", 22 -> "22nd". */
function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

// ---------------------------------------------------------------- screen

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const t = useTheme();
  const toast = useToast();
  const isPro = useIsPro();
  const {
    currency,
    setCurrency,
    appLock,
    setAppLock,
    appLockAfterMs,
    setAppLockAfter,
    hideInRecents,
    setHideInRecents,
    monthStartDay,
    setMonthStartDay,
    appearance,
    setAppearance,
    accent,
    setAccent,
  } = useSettings();
  const [lockAfterOpen, setLockAfterOpen] = useState(false);
  const profileName = useDisplayName();
  const [monthStartOpen, setMonthStartOpen] = useState(false);
  const privacy = usePrivacy();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const { user, signOut } = useAuth();
  const sync = useSync();
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [digestTimeOpen, setDigestTimeOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [weekly, setWeekly] = useState(true);
  const [digest, setDigest] = useState(false);
  const [digestTime, setDigestTime] = useState<DigestTime>(DEFAULT_DIGEST_TIME);
  const [digestRefresh, setDigestRefresh] = useState<BackgroundRefresh | null>(null);
  const digestDelivery = usePushDigestStatus();
  const dynamicAvailable = canUseDynamicAccent();
  const aiKey = useAiKey(user?.id ?? null);
  const [aiKeyOpen, setAiKeyOpen] = useState(false);

  useEffect(() => {
    getSetting(db, WEEKLY_SUMMARY_KEY).then((v) => setWeekly(v !== '0'));
    getSetting(db, DAILY_DIGEST_KEY).then((v) => {
      const on = v === '1';
      setDigest(on);
      if (on) syncDigestBackgroundTask(true).then(setDigestRefresh);
    });
    getSetting(db, DAILY_DIGEST_TIME_KEY).then((v) => setDigestTime(parseDigestTime(v)));
  }, [db]);

  const badge = (icon: IconName, color = t.primary) => <IconBadge icon={icon} color={color} size={36} />;

  // ------------------------------------------------ actions

  async function toggleWeekly(next: boolean) {
    setWeekly(next);
    await setSetting(db, WEEKLY_SUMMARY_KEY, next ? '1' : '0');
    if (next) await ensureNotificationPermission();
    await rescheduleRecurringReminders(db, currency);
  }

  async function toggleDigest(next: boolean) {
    if (next && !(await ensureNotificationPermission())) {
      Alert.alert('Notifications are off', 'Turn on notifications for Finora in your phone settings to get a daily summary.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    setDigest(next);
    await setSetting(db, DAILY_DIGEST_KEY, next ? '1' : '0');
    await rescheduleDailyDigest(db);
    requestPushDigestRefresh();
    setDigestRefresh(await syncDigestBackgroundTask(next));
    if (next) toast({ message: `Daily summary at ${formatDigestTime(digestTime)}` });
  }

  async function saveDigestTime(next: DigestTime) {
    setDigestTime(next);
    await setSetting(db, DAILY_DIGEST_TIME_KEY, serializeDigestTime(next));
    await rescheduleDailyDigest(db);
    requestPushDigestRefresh();
  }

  function pickCustomDigestTime() {
    DateTimePickerAndroid.open({
      value: toTimeDate(digestTime),
      mode: 'time',
      onChange: (event, date) => {
        if (event.type !== 'set' || !date) return;
        setDigestTimeOpen(false);
        saveDigestTime({ hour: date.getHours(), minute: date.getMinutes() });
      },
    });
  }

  async function toggleAppLock(next: boolean) {
    if (next) {
      if (!(await canUseAppLock())) {
        Alert.alert('Set up a screen lock first', 'Add a fingerprint, face unlock or PIN in your phone settings, then turn this on.');
        return;
      }
      if (!(await authenticate('Confirm to turn on app lock'))) return;
    } else if ((await canUseAppLock()) && !(await authenticate('Confirm to turn off app lock'))) {
      // Turning the lock off needs the same proof as unlocking, or anyone holding the unlocked phone could remove it.
      // (If the phone no longer has any screen lock there is nothing to check against; removing it needed the PIN.)
      return;
    }
    await setAppLock(next);
    toast({ message: next ? 'App lock is on' : 'App lock is off' });
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const count = await exportTransactionsCsv(db, currency);
      if (count === 0) toast({ message: 'Nothing to export yet', tone: 'info' });
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  }

  async function confirmSignOut() {
    // Back up first: changes made offline are uploaded now if the phone is online again.
    setSigningOut(true);
    let online = false;
    let pending = 0;
    try {
      // A weak signal can stall the upload; after 15 s treat it as offline.
      online = await Promise.race([sync.syncAndWait(), new Promise<boolean>((r) => setTimeout(() => r(false), 15_000))]);
      pending = await countPendingChanges(db);
    } finally {
      setSigningOut(false);
    }
    if (pending === 0) {
      Alert.alert('Sign out?', 'Everything is backed up to your account. It is removed from this phone; sign in again to get it back.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
      ]);
      return;
    }
    const changes = `${pending} change${pending === 1 ? '' : 's'}`;
    Alert.alert(
      'Sign out?',
      `${changes} made on this phone ${pending === 1 ? 'has' : 'have'} not reached your account yet${online ? '' : " because you're offline"}.\n\n` +
        `If you sign out, ${pending === 1 ? 'it is' : 'they are'} kept hidden on this phone and uploaded to your account the next time Finora is opened with internet. ` +
        'Nobody else using this phone can see them.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
      ],
    );
  }

  async function checkNotificationPermission() {
    const granted = await ensureNotificationPermission();
    if (granted) toast({ message: 'Notifications are on' });
    else
      Alert.alert('Notifications are off', 'Turn on notifications for Finora in your phone settings to get reminders.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings() },
      ]);
  }

  // ------------------------------------------------ labels

  const syncLabel =
    sync.state === 'syncing'
      ? 'Syncing…'
      : sync.state === 'error'
        ? 'Sync failed. Tap to retry'
        : sync.lastSyncedAt
          ? `Synced ${new Date(sync.lastSyncedAt).toLocaleString()}`
          : 'Waiting to sync';

  const themeLabel = `${APPEARANCE_OPTIONS.find((o) => o.value === appearance)?.label ?? 'System'} · ${accentLabel(
    accent === 'dynamic' && !dynamicAvailable ? 'teal' : accent,
  )}`;

  const digestSubtitle =
    privacy.hidden || privacy.startHidden
      ? 'How today went, without amounts while they’re hidden'
      : digestRefresh === 'unavailable' && digestDelivery !== 'server'
        ? 'Today’s spending and budget left. Figures update when you open Finora'
        : 'What you spent today and what’s left in your budget';

  return (
    <Screen tabBar>
      <ScreenHeader title="Settings" />

      {user ? (
        <Group>
          <ListRow
            left={badge('user')}
            title={profileName || user.email || 'Signed in'}
            subtitle={profileName ? `${user.email ?? ''} · name, password, delete account` : 'Name, password, delete account'}
            chevron
            onPress={() => router.push('/profile')}
          />
          {isPro && (
            <ListRow
              left={badge(sync.state === 'error' ? 'cloud-off' : 'cloud', sync.state === 'error' ? t.expense : t.primary)}
              title="Cloud backup & sync"
              subtitle={syncLabel}
              right={<Icon name="refresh-cw" size={18} color={t.textSubtle} />}
              onPress={sync.requestSync}
            />
          )}
        </Group>
      ) : (
        <Card>
          <View style={styles.signInRow}>
            {badge('cloud')}
            <View style={styles.flex}>
              <Text variant="bodyStrong">Back up and sync</Text>
              <Text variant="caption" tone="muted">
                Your data is only on this phone. Sign in to keep it safe and use it on another phone.
              </Text>
            </View>
          </View>
          <Button title="Sign in or create account" onPress={() => router.push('/sign-in')} size="md" />
        </Card>
      )}

      <SectionHeader title="Preferences" />
      <Group>
        {!user && (
          <ListRow left={badge('user-pen')} title="Your profile" subtitle={profileName || 'Add your name for a personal greeting'} chevron onPress={() => router.push('/profile')} />
        )}
        <ListRow left={badge('banknote')} title="Currency" subtitle={CURRENCY_NAMES[currency]} chevron onPress={() => setCurrencyOpen(true)} />
        <ListRow left={badge('layout-dashboard')} title="Customise Home" subtitle="Choose and order what Home shows" chevron onPress={() => router.push('/home-layout')} />
        <ListRow left={badge('palette')} title="Theme" subtitle={themeLabel} chevron onPress={() => setThemeOpen(true)} />
        <ListRow left={badge('tags')} title="Categories" subtitle="Add, rename or hide categories" chevron onPress={() => router.push('/categories')} />
        <ListRow
          left={badge('calendar-range')}
          title="Month starts on"
          subtitle={monthStartDay === 1 ? 'The 1st (calendar month)' : `The ${ordinal(monthStartDay)}, e.g. your salary day`}
          chevron
          onPress={() => setMonthStartOpen(true)}
        />
        <CaptureSettingsRow />
        <ListRow left={badge('zap')} title="Quick-add templates" subtitle="Fill in entries like Auto ₹10 with one tap" chevron onPress={() => router.push('/templates')} />
      </Group>

      <SectionHeader title="Privacy & security" />
      <Group>
        <SwitchRow icon={badge('lock')} title="App lock" subtitle="Fingerprint, face or phone PIN" value={appLock} onChange={toggleAppLock} />
        {appLock && (
          <>
            <ListRow
              left={badge('clock')}
              title="Lock automatically"
              subtitle={APP_LOCK_AFTER_OPTIONS.find((o) => o.value === appLockAfterMs)?.label}
              chevron
              onPress={() => setLockAfterOpen(true)}
            />
            <SwitchRow
              icon={badge('eye-off')}
              title="Hide in recent apps"
              subtitle="Shows a blank screen in the app switcher. Also blocks screenshots in Finora."
              value={hideInRecents}
              onChange={setHideInRecents}
            />
          </>
        )}
        <SwitchRow
          icon={badge(privacy.hidden ? 'eye-off' : 'eye')}
          title="Hide amounts"
          subtitle="Show •••• instead of amounts, e.g. in public"
          value={privacy.hidden}
          onChange={privacy.setHidden}
        />
        <SwitchRow
          icon={badge('shield')}
          title="Start with amounts hidden"
          subtitle="Hide amounts each time Finora opens"
          value={privacy.startHidden}
          onChange={privacy.setStartHidden}
        />
      </Group>

      {user && (
        <>
          <SectionHeader title="AI" />
          <Group>
            <ListRow
              left={badge('key-round')}
              title="Your Gemini API key"
              subtitle={aiKey.loaded ? describeAiKey(aiKey.info) : 'Checking…'}
              chevron
              onPress={() => {
                aiKey.refresh(); // its status may have changed on the server (e.g. ran out of quota)
                setAiKeyOpen(true);
              }}
            />
            {null}
          </Group>
        </>
      )}

      <SectionHeader title="Notifications" />
      <Group>
        <SwitchRow icon={badge('bell-ring')} title="Daily summary" subtitle={digestSubtitle} value={digest} onChange={toggleDigest} />
        {digest && (
          <ListRow left={badge('clock')} title="Summary time" subtitle={formatDigestTime(digestTime)} chevron onPress={() => setDigestTimeOpen(true)} />
        )}
        {digest && (digestDelivery === 'server' || digestDelivery === 'local') && (
          <View style={styles.digestStatus}>
            <Icon name={digestDelivery === 'server' ? 'cloud' : 'smartphone'} size={16} color={t.textSubtle} />
            <Text variant="caption" tone="muted" style={styles.flex}>
              {digestDelivery === 'server' ? 'Sent from Finora’s server, always up to date' : 'Worked out on your phone'}
            </Text>
          </View>
        )}
        <SwitchRow icon={badge('chart-column')} title="Weekly summary" subtitle="A Sunday evening look at your week" value={weekly} onChange={toggleWeekly} />
        <ListRow left={badge('bell')} title="Notifications" subtitle="Budget alerts and card due reminders" chevron onPress={checkNotificationPermission} />
        <SmartNotificationSettings />
      </Group>

      <SectionHeader title="Your data" />
      <Group>
        <ListRow left={badge('shield-check')} title="Backup & restore" subtitle="Save a copy to Google Drive or your phone" chevron onPress={() => router.push('/backup')} />
        <ListRow left={badge('users')} title="Shared expenses" subtitle="Split bills and see who owes whom" chevron onPress={() => router.push('/people')} />
        <ListRow left={badge('file-up')} title="Import a statement" subtitle="PDF, CSV or Excel from your bank or card" chevron onPress={() => router.push('/import')} />
        <ListRow
          left={badge('download')}
          title={exporting ? 'Preparing export…' : 'Export to CSV'}
          subtitle="Open in Excel or Google Sheets"
          chevron
          onPress={exporting ? undefined : exportCsv}
        />
      </Group>

      <SectionHeader title="About" />
      <Group>
        <ListRow left={badge('shield-check')} title="Privacy policy" chevron onPress={() => withAppLockPaused(() => WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL))} />
        <ListRow left={badge('mail')} title="Contact support" subtitle={SUPPORT_EMAIL} chevron onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=Finora`)} />
        {!user && (
          <ListRow left={badge('trash-2', t.expense)} title="Delete account" subtitle="If you created one" chevron onPress={() => withAppLockPaused(() => WebBrowser.openBrowserAsync(ACCOUNT_DELETION_URL))} />
        )}
      </Group>

      {user && (
        <Button
          title={signingOut ? 'Backing up…' : 'Sign out'}
          icon="log-out"
          variant="danger"
          loading={signingOut}
          disabled={signingOut}
          onPress={confirmSignOut}
        />
      )}

      <Text variant="caption" tone="subtle" center>
        Finora {Constants.expoConfig?.version ?? ''}
        {BILLING_ENABLED ? (isPro ? ' · Pro' : ' · Free') : ' · All features included'}
      </Text>

      {/* ------------------------------------------------ sheets */}

      <AiKeySheet visible={aiKeyOpen} info={aiKey.info} onClose={() => setAiKeyOpen(false)} onChange={aiKey.setInfo} />

      <Sheet visible={monthStartOpen} title="Month starts on" onClose={() => setMonthStartOpen(false)}>
        <Text variant="caption" tone="muted">
          Paid on the 7th? Start your month on the 7th, so budgets, Home and reports run from one salary to the next.
        </Text>
        <View style={styles.dayGrid}>
          {PERIOD_START_DAYS.map((day) => (
            <Chip
              key={day}
              label={String(day)}
              selected={day === monthStartDay}
              onPress={async () => {
                await setMonthStartDay(day);
                setMonthStartOpen(false);
                toast({ message: day === 1 ? 'Months follow the calendar' : `Your month now starts on the ${ordinal(day)}` });
              }}
            />
          ))}
        </View>
      </Sheet>

      <Sheet visible={lockAfterOpen} title="Lock automatically" onClose={() => setLockAfterOpen(false)}>
        <Text variant="caption" tone="muted">
          How long Finora can stay in the background before it asks for your fingerprint, face or PIN again.
        </Text>
        {APP_LOCK_AFTER_OPTIONS.map((o) => (
          <ListRow
            key={o.value}
            title={o.label}
            right={o.value === appLockAfterMs ? <Icon name="check" size={20} color={t.primary} /> : undefined}
            onPress={async () => {
              await setAppLockAfter(o.value);
              setLockAfterOpen(false);
            }}
          />
        ))}
      </Sheet>

      <Sheet visible={currencyOpen} title="Currency" onClose={() => setCurrencyOpen(false)}>
        <Text variant="caption" tone="muted">
          Amounts are shown in this currency. Changing it does not convert amounts you’ve already entered.
        </Text>
        {SUPPORTED_CURRENCIES.map((code) => (
          <ListRow
            key={code}
            title={CURRENCY_NAMES[code]}
            subtitle={code}
            right={code === currency ? <Icon name="check" size={20} color={t.primary} /> : undefined}
            onPress={async () => {
              await setCurrency(code);
              setCurrencyOpen(false);
            }}
          />
        ))}
      </Sheet>

      <Sheet visible={themeOpen} title="Theme" onClose={() => setThemeOpen(false)}>
        <Text variant="caption" tone="muted">
          Appearance
        </Text>
        <Segmented options={APPEARANCE_OPTIONS} value={appearance} onChange={(v) => void setAppearance(v)} />
        <Text variant="caption" tone="muted" style={styles.sheetLabel}>
          Accent colour
        </Text>
        {dynamicAvailable && (
          <AccentRow
            id="dynamic"
            label={accentLabel('dynamic')}
            subtitle="Matches your wallpaper"
            swatch={resolveAccent('dynamic', scheme)}
            selected={accent === 'dynamic'}
            onPress={() => void setAccent('dynamic')}
          />
        )}
        {ACCENT_OPTIONS.map((o) => (
          <AccentRow
            key={o.id}
            id={o.id}
            label={o.label}
            subtitle={o.id === 'teal' ? 'Default' : undefined}
            swatch={resolveAccent(o.id, scheme)}
            selected={accent === o.id || (o.id === 'teal' && accent === 'dynamic' && !dynamicAvailable)}
            onPress={() => void setAccent(o.id)}
          />
        ))}
      </Sheet>

      <Sheet visible={digestTimeOpen} title="Summary time" onClose={() => setDigestTimeOpen(false)}>
        <Text variant="caption" tone="muted">
          When to get your daily summary. Evenings work best, so the whole day is covered.
        </Text>
        <View style={styles.chips}>
          {DIGEST_TIME_PRESETS.map((p) => (
            <Chip
              key={serializeDigestTime(p)}
              label={formatDigestTime(p)}
              selected={p.hour === digestTime.hour && p.minute === digestTime.minute}
              onPress={() => {
                setDigestTimeOpen(false);
                saveDigestTime(p);
              }}
            />
          ))}
        </View>
        {Platform.OS === 'android' && <Button title="Choose another time" variant="secondary" icon="clock" size="md" onPress={pickCustomDigestTime} />}
        {Platform.OS === 'ios' && (
          <DateTimePicker
            value={toTimeDate(digestTime)}
            mode="time"
            display="spinner"
            onChange={(_event, date) => {
              if (date) saveDigestTime({ hour: date.getHours(), minute: date.getMinutes() });
            }}
          />
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  group: { paddingHorizontal: space.lg, gap: 0 },
  signInRow: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  sheetLabel: { marginTop: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  digestStatus: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.md, paddingLeft: 52 },
  accentRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  swatch: { width: 36, height: 36, borderRadius: radius.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
