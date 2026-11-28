import * as SplashScreen from 'expo-splash-screen';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getSetting, setSetting } from '@/db/repository';
import { isCurrencyCode, type CurrencyCode } from '@/domain/money';
import { recordFirstOpen } from '@/features/review/ask-for-review';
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
}

interface SettingsValue extends Preferences {
  /** Light / Dark / follow the system. */
  appearance: AppearanceMode;
  /** Accent colour ("dynamic" = Material You on Android 12+). */
  accent: AccentId;
  setCurrency: (currency: CurrencyCode) => Promise<void>;
  setOnboarded: () => Promise<void>;
  setAppLock: (enabled: boolean) => Promise<void>;
  setAppearance: (appearance: AppearanceMode) => Promise<void>;
  setAccent: (accent: AccentId) => Promise<void>;
}

const SettingsContext = createContext<SettingsValue | null>(null);

const KEYS = { currency: CURRENCY_SETTING_KEY, onboarded: 'onboarding_done', appLock: 'app_lock' } as const;

export function SettingsProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const { appearance, accent } = useThemePreference();

  useEffect(() => {
    (async () => {
      await recordFirstOpen(db);
      const [currency, onboarded, appLock, hasData, savedAppearance, savedAccent] = await Promise.all([
        getSetting(db, KEYS.currency),
        getSetting(db, KEYS.onboarded),
        getSetting(db, KEYS.appLock),
        db.getFirstAsync<{ n: number }>(`SELECT (SELECT COUNT(*) FROM transactions) + (SELECT COUNT(*) FROM accounts) AS n`),
        getSetting(db, THEME_SETTING_KEYS.appearance),
        getSetting(db, THEME_SETTING_KEYS.accent),
      ]);
      // Applied before the splash screen hides, so the first frame already has the right colours.
      setThemePreference({ appearance: parseAppearance(savedAppearance), accent: parseAccent(savedAccent) });
      setPrefs({
        currency: currency && isCurrencyCode(currency) ? currency : 'INR',
        // People upgrading from an earlier version already have data: don't show them the welcome flow.
        onboarded: onboarded === '1' || (hasData?.n ?? 0) > 0,
        appLock: appLock === '1',
      });
    })()
      .catch(() => setPrefs({ currency: 'INR', onboarded: false, appLock: false }))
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
    () => (prefs ? { ...prefs, appearance, accent, setCurrency, setOnboarded, setAppLock, setAppearance, setAccent } : null),
    [prefs, appearance, accent, setCurrency, setOnboarded, setAppLock, setAppearance, setAccent],
  );
  if (!value) return null;
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('useSettings must be used inside SettingsProvider');
  return value;
}
