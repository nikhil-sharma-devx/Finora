import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getSetting, setSetting } from '@/db/repository';
import { todayIso } from '@/domain/dates';
import { formatMinor, type CurrencyCode } from '@/domain/money';
import { showNotification } from '@/features/notifications/notifications';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';

import { foodCapNudge } from './food-cap';
import { weekStatus } from './food-cap-repository';

/**
 * Call after an expense is saved. Notifies once when this week's food delivery spending reaches 70% of the cap
 * and once when it reaches 100% (quiet hours are respected by `showNotification`). Never throws: a nudge
 * failing must not break saving a transaction.
 */
export async function checkFoodCapNudge(db: SQLiteDatabase, currency: CurrencyCode): Promise<void> {
  try {
    const status = await weekStatus(db, todayIso());
    if (!status) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;

    const key = `tool_food_cap_alert:${status.start}`;
    const lastAlerted = Number((await getSetting(db, key)) ?? 0);
    const threshold = foodCapNudge(status.ratio, lastAlerted);
    if (threshold === null) return;

    const hideAmounts = await isPrivacyModeOn(db);
    const percent = Math.round(status.ratio * 100);
    await showNotification(
      threshold >= 1 ? 'Food delivery cap reached' : `Food delivery is at ${percent}% of your weekly cap`,
      hideAmounts
        ? `You have used ${percent}% of this week's food delivery limit.`
        : `You have spent ${formatMinor(status.spentMinor, currency)} of ${formatMinor(status.cap.capMinor, currency)} on food delivery this week.`,
    );
    await setSetting(db, key, String(threshold));
  } catch (e) {
    console.warn('Food cap nudge failed', e);
  }
}
