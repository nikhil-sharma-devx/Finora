import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { getSetting, setSetting } from '@/db/repository';
import { checkUnusualSpending, UNUSUAL_ALERTS_KEY } from '@/features/insights/unusual-alerts';
import { MONTHLY_REVIEW_KEY, scheduleMonthlyReview } from '@/features/insights/monthly-review-schedule';
import { loadEveningCheck, saveEveningCheck, type EveningCheck } from '@/features/notifications/evening-check';
import { ensureNotificationPermission } from '@/features/notifications/notifications';
import { formatClock, loadQuietHours, saveQuietHours, type QuietHours } from '@/features/notifications/quiet-hours';
import { rescheduleRecurringReminders } from '@/features/reminders/recurring-reminders';
import { useSettings } from '@/features/settings/settings-context';
import { Icon, type IconName } from '@/ui/icon';
import { Divider, IconBadge, Text } from '@/ui/primitives';
import { space, useTheme } from '@/ui/theme';
import { useToast } from '@/ui/toast';

function pickTime(minutes: number, onPick: (minutes: number) => void) {
  const value = new Date();
  value.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  DateTimePickerAndroid.open({
    value,
    mode: 'time',
    onChange: (event, date) => {
      if (event.type === 'set' && date) onPick(date.getHours() * 60 + date.getMinutes());
    },
  });
}

function Row({
  icon,
  title,
  subtitle,
  value,
  onChange,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={styles.row}>
      <IconBadge icon={icon} color={t.primary} size={36} />
      <View style={styles.flex}>
        <Text variant="label">{title}</Text>
        <Text variant="caption" tone="muted">
          {subtitle}
        </Text>
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: t.primary, false: t.border }} accessibilityLabel={title} />
    </Pressable>
  );
}

function TimeLink({ label, minutes, onPick }: { label: string; minutes: number; onPick: (m: number) => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={() => pickTime(minutes, onPick)} style={[styles.time, { borderColor: t.border }]}>
      <Icon name="clock" size={14} color={t.primary} />
      <Text variant="caption">
        {label} {formatClock(minutes)}
      </Text>
    </Pressable>
  );
}

/** Quiet hours, evening cash check, unusual spending alerts and the monthly review. */
export function SmartNotificationSettings() {
  const db = useSQLiteContext();
  const toast = useToast();
  const { currency } = useSettings();
  const [quiet, setQuiet] = useState<QuietHours | null>(null);
  const [evening, setEvening] = useState<EveningCheck | null>(null);
  const [unusual, setUnusual] = useState(false);
  const [review, setReview] = useState(true);

  useEffect(() => {
    loadQuietHours(db).then(setQuiet);
    loadEveningCheck(db).then(setEvening);
    getSetting(db, UNUSUAL_ALERTS_KEY).then((v) => setUnusual(v === '1'));
    getSetting(db, MONTHLY_REVIEW_KEY).then((v) => setReview(v !== '0'));
  }, [db]);

  async function updateQuiet(next: QuietHours) {
    setQuiet(next);
    await saveQuietHours(db, next);
    // Reminders already scheduled move out of the new window.
    await rescheduleRecurringReminders(db, currency);
  }

  async function updateEvening(next: EveningCheck) {
    if (next.enabled && !(await ensureNotificationPermission())) return;
    setEvening(next);
    await saveEveningCheck(db, next);
    if (next.enabled) toast({ message: `We’ll ask at ${formatClock(next.atMin)} every day` });
  }

  async function updateUnusual(next: boolean) {
    if (next && !(await ensureNotificationPermission())) return;
    setUnusual(next);
    await setSetting(db, UNUSUAL_ALERTS_KEY, next ? '1' : '0');
    if (next) void checkUnusualSpending(db, currency).catch(() => {});
  }

  async function updateReview(next: boolean) {
    if (next && !(await ensureNotificationPermission())) return;
    setReview(next);
    await setSetting(db, MONTHLY_REVIEW_KEY, next ? '1' : '0');
    await scheduleMonthlyReview(db);
  }

  if (!quiet || !evening) return null;
  return (
    <>
      <Divider />
      <Row
        icon="sparkles"
        title="Unusual spending alerts"
        subtitle="e.g. food delivery at 2× your usual week, or a new big charge on a card"
        value={unusual}
        onChange={(v) => void updateUnusual(v)}
      />
      <Row icon="calendar-range" title="Monthly review" subtitle="Where your money went and one tip, on the 1st (or your salary day)" value={review} onChange={(v) => void updateReview(v)} />
      <Row
        icon="coins"
        title="Evening cash check"
        subtitle="“Spent any cash today?” with a quick Add button"
        value={evening.enabled}
        onChange={(v) => void updateEvening({ ...evening, enabled: v })}
      />
      {evening.enabled && (
        <View style={styles.times}>
          <TimeLink label="At" minutes={evening.atMin} onPick={(m) => void updateEvening({ ...evening, atMin: m })} />
        </View>
      )}
      <Row
        icon="bell-off"
        title="Quiet hours"
        subtitle={quiet.enabled ? `No reminders ${formatClock(quiet.startMin)} – ${formatClock(quiet.endMin)}` : 'Hold reminders overnight'}
        value={quiet.enabled}
        onChange={(v) => void updateQuiet({ ...quiet, enabled: v })}
      />
      {quiet.enabled && (
        <View style={styles.times}>
          <TimeLink label="From" minutes={quiet.startMin} onPick={(m) => void updateQuiet({ ...quiet, startMin: m })} />
          <TimeLink label="To" minutes={quiet.endMin} onPick={(m) => void updateQuiet({ ...quiet, endMin: m })} />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  times: { flexDirection: 'row', gap: space.sm, paddingLeft: 36 + space.md, paddingBottom: space.sm },
  time: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderWidth: 1, borderRadius: 999, paddingHorizontal: space.md, paddingVertical: space.xs },
});
