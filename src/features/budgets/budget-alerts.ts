import * as Notifications from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getMonthSummary, getSetting, listBudgets, listCategories, setSetting } from '@/db/repository';
import { budgetStatuses, thresholdToAlert } from '@/domain/budgets';
import { currentPeriod } from '@/domain/dates';
import { formatMinor, type CurrencyCode } from '@/domain/money';
import { showNotification } from '@/features/notifications/notifications';
import { isPrivacyModeOn } from '@/features/privacy/privacy-settings';

/**
 * Checks this month's budgets after spending changes and notifies once when a
 * budget reaches 80% and once when it is exceeded. Never throws: an alert
 * failing must not break saving a transaction.
 */
export async function checkBudgetAlerts(db: SQLiteDatabase, currency: CurrencyCode): Promise<void> {
  try {
    const budgets = await listBudgets(db);
    if (budgets.length === 0) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;

    const month = currentPeriod();
    const [summary, categories] = await Promise.all([getMonthSummary(db, month), listCategories(db)]);
    const names = new Map(categories.map((c) => [c.id, c.name]));
    const hideAmounts = await isPrivacyModeOn(db);

    for (const status of budgetStatuses(budgets, summary)) {
      const key = `budget_alert:${status.budget.id}:${month}`;
      const lastAlerted = Number((await getSetting(db, key)) ?? 0);
      const threshold = thresholdToAlert(status.ratio, lastAlerted);
      if (threshold === null) continue;

      const name = status.budget.categoryId === null ? 'Monthly budget' : `${names.get(status.budget.categoryId) ?? 'Category'} budget`;
      const spent = formatMinor(status.spentMinor, currency);
      const limit = formatMinor(status.budget.amountMinor, currency);
      await showNotification(
        threshold >= 1 ? `${name} exceeded` : `${name} is at ${Math.round(status.ratio * 100)}%`,
        hideAmounts
          ? `You've used ${Math.round(status.ratio * 100)}% of this budget this month.`
          : `You've spent ${spent} of ${limit} this month.`,
      );
      await setSetting(db, key, String(threshold));
    }
  } catch (e) {
    console.warn('Budget alert check failed', e);
  }
}
