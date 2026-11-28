import type { SQLiteDatabase } from 'expo-sqlite';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { listAccounts } from '@/db/accounts-repository';
import { onLocalChange } from '@/db/changes';
import { getSetting, listCategories, setSetting } from '@/db/repository';
import { addDays, todayIso } from '@/domain/dates';
import { formatMinor, type CurrencyCode } from '@/domain/money';
import { merchantKey, payeeLabel } from '@/domain/merchant';
import { findUnusualSpending, type SpendTx } from '@/domain/unusual';
import { showNotification } from '@/features/notifications/notifications';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';
import { useSettings } from '@/features/settings/settings-context';

export const UNUSUAL_ALERTS_KEY = 'unusual_alerts';
const ALERTED_KEY = 'unusual_alerted';

/** Checks recent spending and sends one notification per new finding. Off unless the user turned it on. */
export async function checkUnusualSpending(db: SQLiteDatabase, currency: CurrencyCode): Promise<void> {
  if ((await getSetting(db, UNUSUAL_ALERTS_KEY)) !== '1') return;
  const today = todayIso();
  const [rows, older, accounts, categories, alertedRaw, hidden] = await Promise.all([
    db.getAllAsync<SpendTx>(
      `SELECT id, amount_minor AS amountMinor, category_id AS categoryId, account_id AS accountId, note, occurred_on AS occurredOn
       FROM transactions WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on >= ?`,
      [addDays(today, -63)],
    ),
    db.getAllAsync<{ note: string }>(
      `SELECT DISTINCT note FROM transactions WHERE deleted_at IS NULL AND kind = 'expense' AND occurred_on >= ? AND occurred_on < ?`,
      [addDays(today, -180), addDays(today, -2)],
    ),
    listAccounts(db, today),
    listCategories(db, { includeArchived: true }),
    getSetting(db, ALERTED_KEY),
    isPrivacyModeOn(db),
  ]);
  const cards = new Set(accounts.filter((a) => a.type === 'credit_card').map((a) => a.id));
  const known = new Set(older.map((r) => merchantKey(r.note)).filter((k): k is string => k !== null));
  const findings = findUnusualSpending(rows, today, (id) => id !== null && cards.has(id), known);
  let alerted: string[] = [];
  try {
    alerted = alertedRaw ? (JSON.parse(alertedRaw) as string[]) : [];
  } catch {
    alerted = [];
  }
  const fresh = findings.filter((f) => !alerted.includes(f.key));
  if (fresh.length === 0) return;
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const money = (minor: number) => (hidden ? '••••' : formatMinor(minor, currency));
  // At most two alerts at a time, so a big import doesn't flood the phone.
  for (const f of fresh.slice(0, 2)) {
    if (f.kind === 'category_week') {
      const name = categoryName.get(f.categoryId) ?? 'A category';
      await showNotification(
        `${name} is ${f.ratio.toFixed(1)}× your usual this week`,
        `${money(f.weekMinor)} in the last 7 days; a usual week is about ${money(f.usualMinor)}.`,
      );
    } else {
      await showNotification(
        `A new ${money(f.amountMinor)} charge on your ${accountName.get(f.accountId) ?? 'card'}`,
        `${payeeLabel(f.note)}: first time you’ve paid them. Not you? Call your card’s helpline.`,
      );
    }
  }
  await setSetting(db, ALERTED_KEY, JSON.stringify([...fresh.map((f) => f.key), ...alerted].slice(0, 200)));
}

/** Runs the check shortly after data changes and when the app comes back. Renders nothing. */
export function UnusualSpendingWatcher() {
  const db = useSQLiteContext();
  const { currency } = useSettings();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void checkUnusualSpending(db, currency).catch((e) => console.warn('Unusual spending check failed', e)), 5000);
    };
    run();
    const unsubscribe = onLocalChange(run);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribe();
      sub.remove();
    };
  }, [db, currency]);
  return null;
}
