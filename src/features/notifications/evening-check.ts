import * as Notifications from 'expo-notifications';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { listAccounts } from '@/db/accounts-repository';
import { getSetting, setSetting } from '@/db/repository';
import { todayIso } from '@/domain/dates';

import { BUDGET_CHANNEL_ID } from './notifications';
import { DISMISS_ACTION } from './notification-router';

/**
 * The evening cash check: "Spent any cash today?" at a time the user picks, with buttons to add it or say
 * nothing was spent. Cash is what auto-capture and statements miss (auto, chai, sabzi), so a daily nudge
 * keeps it complete.
 */
export interface EveningCheck {
  enabled: boolean;
  /** Minutes after midnight. */
  atMin: number;
}

export const EVENING_CHECK_KEY = 'evening_cash_check';
export const DEFAULT_EVENING_CHECK: EveningCheck = { enabled: false, atMin: 21 * 60 };
const ID = 'evening-cash-check';
const CATEGORY = 'cash-check';

export function parseEveningCheck(raw: string | null): EveningCheck {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<EveningCheck>) : {};
    const at = typeof v.atMin === 'number' && Number.isInteger(v.atMin) && v.atMin >= 0 && v.atMin < 1440 ? v.atMin : DEFAULT_EVENING_CHECK.atMin;
    return { enabled: v.enabled === true, atMin: at };
  } catch {
    return DEFAULT_EVENING_CHECK;
  }
}

export async function loadEveningCheck(db: SQLiteDatabase): Promise<EveningCheck> {
  return parseEveningCheck(await getSetting(db, EVENING_CHECK_KEY));
}

/** Saves the setting and (re)schedules or cancels the daily reminder. */
export async function saveEveningCheck(db: SQLiteDatabase, check: EveningCheck): Promise<void> {
  await setSetting(db, EVENING_CHECK_KEY, JSON.stringify(check));
  await scheduleEveningCheck(db, check);
}

export async function scheduleEveningCheck(db: SQLiteDatabase, check?: EveningCheck): Promise<void> {
  const setting = check ?? (await loadEveningCheck(db));
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
  if (!setting.enabled) return;
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: 'add', buttonTitle: 'Add cash spend', options: { opensAppToForeground: true } },
    { identifier: DISMISS_ACTION, buttonTitle: 'Nothing today', options: { opensAppToForeground: false } },
  ]);
  // Opens the form on the cash account, if there is one.
  const cash = (await listAccounts(db, todayIso())).find((a) => a.type === 'cash' && !a.archivedAt);
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: 'Spent any cash today?',
      body: 'Auto, chai, sabzi… add it in a few seconds so your month stays complete.',
      categoryIdentifier: CATEGORY,
      data: { url: cash ? `/transaction?accountId=${encodeURIComponent(cash.id)}` : '/transaction' },
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DAILY,
      hour: Math.floor(setting.atMin / 60),
      minute: setting.atMin % 60,
      ...(Platform.OS === 'android' ? { channelId: BUDGET_CHANNEL_ID } : {}),
    },
  });
}
