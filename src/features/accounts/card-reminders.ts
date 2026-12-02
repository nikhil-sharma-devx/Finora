import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { getLatestCardBill, listAccounts, type CardBill } from '@/db/accounts-repository';
import { accountLabel } from '@/domain/accounts';
import { nextStatementDate } from '@/domain/credit-card';
import { addDays, formatDay, todayIso, type IsoDate } from '@/domain/dates';
import { formatMinor, type CurrencyCode } from '@/domain/money';
import type { Account } from '@/domain/types';
import { BUDGET_CHANNEL_ID } from '@/features/notifications/notifications';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';
import { loadQuietHours, outOfQuietHours } from '@/features/notifications/quiet-hours';

const PREFIX = 'card-';
const REMIND_DAYS_BEFORE_DUE = 3;

export interface PlannedReminder {
  identifier: string;
  /** Local date and hour the reminder fires. */
  date: IsoDate;
  hour: number;
  title: string;
  body: string;
}

/**
 * Reminders for each card: a few days before and on the due date while the
 * latest bill is unpaid, and on the next statement date so the user can check
 * the new bill. Only future moments are returned.
 */
export function planCardReminders(
  cards: readonly { card: Account; bill: CardBill | null }[],
  now: Date,
  currency: CurrencyCode,
  /** Privacy mode: leave amounts out, since notifications show on the lock screen. */
  hideAmounts = false,
): PlannedReminder[] {
  const today = todayFrom(now);
  const plans: PlannedReminder[] = [];

  for (const { card, bill } of cards) {
    const label = accountLabel(card);
    if (bill && (bill.status === 'unpaid' || bill.status === 'partially_paid')) {
      const remaining = formatMinor(Math.max(bill.totalDueMinor - bill.paidMinor, 0), currency);
      plans.push({
        identifier: `${PREFIX}${card.id}-before-${bill.dueDate}`,
        date: addDays(bill.dueDate, -REMIND_DAYS_BEFORE_DUE),
        hour: 10,
        title: `${label} bill due in ${REMIND_DAYS_BEFORE_DUE} days`,
        body: hideAmounts ? `Your bill is due on ${formatDay(bill.dueDate)}.` : `${remaining} is due on ${formatDay(bill.dueDate)}.`,
      });
      plans.push({
        identifier: `${PREFIX}${card.id}-due-${bill.dueDate}`,
        date: bill.dueDate,
        hour: 9,
        title: `${label} bill is due today`,
        body: hideAmounts ? 'Pay it today to avoid late fees and interest.' : `Pay ${remaining} today to avoid late fees and interest.`,
      });
    }
    if (card.statementDay) {
      const statement = nextStatementDate(today, card.statementDay);
      plans.push({
        identifier: `${PREFIX}${card.id}-statement-${statement}`,
        date: statement,
        hour: 19,
        title: `${label} bill generated`,
        body: 'Check your new bill and enter the amount due, so Finora can remind you before the due date.',
      });
    }
  }

  return plans.filter((p) => toLocalDate(p.date, p.hour) > now);
}

function todayFrom(now: Date): IsoDate {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function toLocalDate(date: IsoDate, hour: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0);
}

/** Replaces all scheduled card reminders with a fresh plan. Never throws. */
export async function rescheduleCardReminders(db: SQLiteDatabase, currency: CurrencyCode): Promise<void> {
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;

    const today = todayIso();
    // Archived cards are closed: no more bill reminders for them.
    const cards = (await listAccounts(db, today, { archived: 'exclude' })).filter((a) => a.type === 'credit_card');
    const withBills = await Promise.all(cards.map(async (card) => ({ card, bill: await getLatestCardBill(db, card, today) })));
    const plan = planCardReminders(withBills, new Date(), currency, await isPrivacyModeOn(db));
    const quiet = await loadQuietHours(db);

    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => n.identifier.startsWith(PREFIX))
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
    for (const reminder of plan) {
      await Notifications.scheduleNotificationAsync({
        identifier: reminder.identifier,
        content: { title: reminder.title, body: reminder.body },
        trigger: {
          type: SchedulableTriggerInputTypes.DATE,
          date: outOfQuietHours(toLocalDate(reminder.date, reminder.hour), quiet),
          ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}),
        },
      });
    }
  } catch (e) {
    console.warn('Could not schedule card reminders', e);
  }
}
