import * as SplashScreen from 'expo-splash-screen';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { emitLocalChange } from '@/db/changes';
import { getSetting, setSetting } from '@/db/repository';
import { getPeriodStartDay, setPeriodStartDay } from '@/domain/dates';
import { isCurrencyCode, type CurrencyCode } from '@/domain/money';
import { recordFirstOpen } from '@/features/review/ask-for-review';
import { loadQuietHours } from '@/features/notifications/quiet-hours';
import { MONTH_START_DAY_KEY } from '@/features/settings/period-setting';
import { CURRENCY_SETTING_KEY } from '@/features/settings/setting-keys';
import {
  parseAccent,
  parseAppearance,
  setThemePreference,
  THEME_SETTING_KEYS,
  useThemePreference,
  type AccentId,
  type AppearanceMode,
} from '@/features/theme/theme-preference';

interface Preferences {
  currency: CurrencyCode;
  /** True once the welcome flow is finished (or skipped, or the user already had data). */
  onboarded: boolean;
  /** Require fingerprint / face / device PIN to open the app. */
  appLock: boolean;
  /** How long Finora can be away before it locks again (0 = immediately). */
  appLockAfterMs: AppLockAfter;
  /** Hide Finora's screen in recent apps (and block screenshots) while app lock is on. */
  hideInRecents: boolean;
  /** Day the money month starts (salary day), 1-28; 1 = calendar months. */
  monthStartDay: number;
}

/** Choices for when app lock kicks in after leaving the app, as in WhatsApp. */
export const APP_LOCK_AFTER_OPTIONS = [
  { value: 0, label: 'Immediately' },
  { value: 60_000, label: 'After 1 minute' },
  { value: 30 * 60_000, label: 'After 30 minutes' },
] as const;
export type AppLockAfter = (typeof APP_LOCK_AFTER_OPTIONS)[number]['value'];

function parseLockAfter(value: string | null): AppLockAfter {
  const n = Number(value);
  return APP_LOCK_AFTER_OPTIONS.find((o) => o.value === n)?.value ?? 0;
}

interface SettingsValue extends Preferences {
  /** Light / Dark / follow the system. */
  appearance: AppearanceMode;
  /** Accent colour ("dynamic" = Material You on Android 12+). */
  accent: AccentId;
  setCurrency: (currency: CurrencyCode) => Promise<void>;
  setOnboarded: () => Promise<void>;
  setAppLock: (enabled: boolean) => Promise<void>;
  setAppLockAfter: (ms: AppLockAfter) => Promise<void>;
  setHideInRecents: (hide: boolean) => Promise<void>;
  setMonthStartDay: (day: number) => Promise<void>;
  setAppearance: (appearance: AppearanceMode) => Promise<void>;
  setAccent: (accent: AccentId) => Promise<void>;
}

const SettingsContext = createContext<SettingsValue | null>(null);

const KEYS = { currency: CURRENCY_SETTING_KEY, onboarded: 'onboarding_done', appLock: 'app_lock', appLockAfter: 'app_lock_after_ms', hideInRecents: 'hide_in_recents', monthStartDay: MONTH_START_DAY_KEY } as const;

export function SettingsProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const { appearance, accent } = useThemePreference();

  useEffect(() => {
    (async () => {
      await recordFirstOpen(db);
      // Kept in memory for alerts shown straight away (budget alerts, EMI completed).
      await loadQuietHours(db).catch(() => undefined);
      const [currency, onboarded, appLock, hasData, savedAppearance, savedAccent, lockAfter, hideInRecents, monthStart] = await Promise.all([
        getSetting(db, KEYS.currency),
        getSetting(db, KEYS.onboarded),
        getSetting(db, KEYS.appLock),
        db.getFirstAsync<{ n: number }>(`SELECT (SELECT COUNT(*) FROM transactions) + (SELECT COUNT(*) FROM accounts) AS n`),
        getSetting(db, THEME_SETTING_KEYS.appearance),
        getSetting(db, THEME_SETTING_KEYS.accent),
        getSetting(db, KEYS.appLockAfter),
        getSetting(db, KEYS.hideInRecents),
        getSetting(db, KEYS.monthStartDay),
      ]);
      // Before anything renders: budgets, Home and reports read the money month from it.
      setPeriodStartDay(Number(monthStart ?? 1));
      // Applied before the splash screen hides, so the first frame already has the right colours.
      setThemePreference({ appearance: parseAppearance(savedAppearance), accent: parseAccent(savedAccent) });
      setPrefs({
        currency: currency && isCurrencyCode(currency) ? currency : 'INR',
        // People upgrading from an earlier version already have data: don't show them the welcome flow.
        onboarded: onboarded === '1' || (hasData?.n ?? 0) > 0,
        appLock: appLock === '1',
        appLockAfterMs: parseLockAfter(lockAfter),
        hideInRecents: hideInRecents !== '0',
        monthStartDay: getPeriodStartDay(),
      });
    })()
      .catch(() => setPrefs({ currency: 'INR', onboarded: false, appLock: false, appLockAfterMs: 0, hideInRecents: true, monthStartDay: 1 }))
      .finally(() => SplashScreen.hideAsync());
  }, [db]);

  const setCurrency = useCallback(
    async (currency: CurrencyCode) => {
      await setSetting(db, KEYS.currency, currency);
      setPrefs((p) => p && { ...p, currency });
    },
    [db],
  );
  const setOnboarded = useCallback(async () => {
    await setSetting(db, KEYS.onboarded, '1');
    setPrefs((p) => p && { ...p, onboarded: true });
  }, [db]);
  const setAppLock = useCallback(
    async (enabled: boolean) => {
      await setSetting(db, KEYS.appLock, enabled ? '1' : '0');
      setPrefs((p) => p && { ...p, appLock: enabled });
    },
    [db],
  );

  const setAppLockAfter = useCallback(
    async (ms: AppLockAfter) => {
      await setSetting(db, KEYS.appLockAfter, String(ms));
      setPrefs((p) => p && { ...p, appLockAfterMs: ms });
    },
    [db],
  );
  const setHideInRecents = useCallback(
    async (hide: boolean) => {
      await setSetting(db, KEYS.hideInRecents, hide ? '1' : '0');
      setPrefs((p) => p && { ...p, hideInRecents: hide });
    },
    [db],
  );

  const setMonthStartDay = useCallback(
    async (day: number) => {
      setPeriodStartDay(day);
      await setSetting(db, KEYS.monthStartDay, String(getPeriodStartDay()));
      setPrefs((p) => p && { ...p, monthStartDay: getPeriodStartDay() });
      // Every screen that shows a month re-reads its data.
      emitLocalChange();
    },
    [db],
  );

  const setAppearance = useCallback(
    async (next: AppearanceMode) => {
      setThemePreference({ appearance: next });
      await setSetting(db, THEME_SETTING_KEYS.appearance, next);
    },
    [db],
  );
  const setAccent = useCallback(
    async (next: AccentId) => {
      setThemePreference({ accent: next });
      await setSetting(db, THEME_SETTING_KEYS.accent, next);
    },
    [db],
  );

  const value = useMemo(
    () =>
      prefs
        ? { ...prefs, appearance, accent, setCurrency, setOnboarded, setAppLock, setAppLockAfter, setHideInRecents, setMonthStartDay, setAppearance, setAccent }
        : null,
    [prefs, appearance, accent, setCurrency, setOnboarded, setAppLock, setAppLockAfter, setHideInRecents, setMonthStartDay, setAppearance, setAccent],
  );
  if (!value) return null;
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside SettingsProvider');
  return value;
}
