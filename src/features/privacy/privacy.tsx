/**
 * Privacy mode: hides money amounts across the app (and in the daily digest
 * notification), for using Finora in public or showing someone a screen.
 */
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { getSetting, setSetting } from '@/db/repository';
import { formatMinor, type CurrencyCode } from '@/domain/money';

import { initialHidden, PRIVACY_SETTING_KEYS } from './privacy-settings';

export { initialHidden, isPrivacyModeOn, PRIVACY_SETTING_KEYS } from './privacy-settings';

/** Shown instead of an amount while privacy mode is on. */
export const MASKED_AMOUNT = '••••';

interface PrivacyValue {
  /** True while amounts are hidden. */
  hidden: boolean;
  toggle: () => void;
  setHidden: (hidden: boolean) => void;
  /** Hide amounts at every launch. */
  startHidden: boolean;
  setStartHidden: (startHidden: boolean) => void;
}

const PrivacyContext = createContext<PrivacyValue>({
  hidden: false,
  toggle: () => {},
  setHidden: () => {},
  startHidden: false,
  setStartHidden: () => {},
});

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [hidden, setHiddenState] = useState(false);
  const [startHidden, setStartHiddenState] = useState(false);

  useEffect(() => {
    Promise.all([getSetting(db, PRIVACY_SETTING_KEYS.hidden), getSetting(db, PRIVACY_SETTING_KEYS.startHidden)])
      .then(([saved, start]) => {
        setHiddenState(initialHidden({ hidden: saved, startHidden: start }));
        setStartHiddenState(start === '1');
      })
      .catch(() => {});
  }, [db]);

  const setHidden = useCallback(
    (next: boolean) => {
      setHiddenState(next);
      setSetting(db, PRIVACY_SETTING_KEYS.hidden, next ? '1' : '0').catch(() => {});
    },
    [db],
  );
  const toggle = useCallback(() => setHidden(!hidden), [hidden, setHidden]);

  const setStartHidden = useCallback(
    (next: boolean) => {
      setStartHiddenState(next);
      setSetting(db, PRIVACY_SETTING_KEYS.startHidden, next ? '1' : '0').catch(() => {});
    },
    [db],
  );

  const value = useMemo(
    () => ({ hidden, toggle, setHidden, startHidden, setStartHidden }),
    [hidden, toggle, setHidden, startHidden, setStartHidden],
  );
  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}

export function usePrivacy(): PrivacyValue {
  return useContext(PrivacyContext);
}

/** Formats an amount, or masks it when `hidden`. Pure helper for non-React code and tests. */
export function formatMoneyPrivately(minor: number, currency: CurrencyCode, hidden: boolean): string {
  return hidden ? MASKED_AMOUNT : formatMinor(minor, currency);
}

/** Use instead of formatMinor in UI code: returns a formatter that respects privacy mode. */
export function useFormatMoney(): (minor: number, currency: CurrencyCode) => string {
  const { hidden } = usePrivacy();
  return useCallback((minor: number, currency: CurrencyCode) => formatMoneyPrivately(minor, currency, hidden), [hidden]);
}
