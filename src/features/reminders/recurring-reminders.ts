import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { listRecurring, loanInstalmentAmounts, upcomingOccurrences } from '@/db/planning-repository';
import { getSetting } from '@/db/repository';
import { addDays, formatDay, todayIso, type IsoDate } from '@/domain/dates';
import { formatMinor, type CurrencyCode } from '@/domain/money';
import { BUDGET_CHANNEL_ID } from '@/features/notifications/notifications';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';
import { loadQuietHours, outOfQuietHours } from '@/features/notifications/quiet-hours';

const BILL_PREFIX = 'bill-';
const WEEKLY_ID = 'weekly-summary';
export const WEEKLY_SUMMARY_KEY = 'weekly_summary';
const LOOKAHEAD_DAYS = 45;

const at = (date: IsoDate, hour: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0);
};

const channel = Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {};

/**
 * Re-plans bill reminders for "remind me" recurring items (a day before and
 * on the day) and the weekly summary. Replaces previously scheduled ones.
 * Never throws.
 */
export async function rescheduleRecurringReminders(db: SQLiteDatabase, currency: CurrencyCode): Promise<void> {
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const today = todayIso();
    const now = new Date();
    const rules = (await listRecurring(db)).filter((r) => r.mode === 'remind');
    const items = upcomingOccurrences(rules, today, addDays(today, LOOKAHEAD_DAYS), await loanInstalmentAmounts(db, today)).filter((i) => !i.overdue);

    const hideAmounts = await isPrivacyModeOn(db);
    const quiet = await loadQuietHours(db);

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => n.identifier.startsWith(BILL_PREFIX) || n.identifier === WEEKLY_ID)
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );

    for (const { rule, date, amountMinor } of items) {
      // A daily item gets one reminder on the day, and only for the coming week (phones cap scheduled alarms).
      const daily = rule.frequency === 'daily';
      if (daily && date > addDays(today, 7)) continue;
      const amount = formatMinor(amountMinor, currency);
      const plans = [
        !daily && {
          id: `${BILL_PREFIX}${rule.id}-${date}-before`,
          when: at(addDays(date, -1), 19),
          title: `${rule.name} is due tomorrow`,
          body: hideAmounts ? `Due on ${formatDay(date)}.` : `${amount} on ${formatDay(date)}.`,
        },
        {
          id: `${BILL_PREFIX}${rule.id}-${date}-due`,
          when: at(date, 9),
          title: `${rule.name} is due today`,
          body: hideAmounts ? `Mark it paid in Finora once it's done.` : `${amount}. Mark it paid in Finora once it's done.`,
        },
      ];
      for (const p of plans.filter((p) => p !== false && p.when > now) as { id: string; when: Date; title: string; body: string }[]) {
        await Notifications.scheduleNotificationAsync({
          identifier: p.id,
          content: { title: p.title, body: p.body },
          trigger: { type: SchedulableTriggerInputTypes.DATE, date: outOfQuietHours(p.when, quiet), ...channel },
        });
      }
    }

    if ((await getSetting(db, WEEKLY_SUMMARY_KEY)) !== '0') {
      await Notifications.scheduleNotificationAsync({
        identifier: WEEKLY_ID,
        content: { title: 'Your week in Finora', body: 'See where your money went this week and what’s coming up.' },
        // Sundays at 7 pm (weekday 1 = Sunday).
        trigger: { type: SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 19, minute: 0, ...channel },
      });
    }
  } catch (e) {
    console.warn('Could not schedule bill reminders', e);
  }
}
