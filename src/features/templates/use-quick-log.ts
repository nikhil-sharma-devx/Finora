import { useSQLiteContext } from 'expo-sqlite';
import { useCallback } from 'react';
import { Alert } from 'react-native';

import { deleteTransaction } from '@/db/repository';
import { logTemplate, type Template } from '@/db/templates-repository';
import { todayIso } from '@/domain/dates';
import { checkBudgetAlerts } from '@/features/budgets/budget-alerts';
import { useFormatMoney } from '@/features/privacy/privacy';
import { useSettings } from '@/features/settings/settings-context';
import { useToast } from '@/ui/toast';

/** "₹20.00" → "₹20" for chips; keeps paise when there are any. */
export function compactMoney(formatted: string): string {
  return formatted.replace(/\.00$/, '');
}

/**
 * Logs a template that has an amount in one tap, dated today, and shows an
 * "Undo" toast. Returns false when it could not be logged (the reason is shown).
 */
export function useQuickLog(): (template: Template) => Promise<boolean> {
  const db = useSQLiteContext();
  const toast = useToast();
  const money = useFormatMoney();
  const { currency } = useSettings();

  return useCallback(
    async (template: Template) => {
      if (template.amountMinor === null) return false;
      try {
        const id = await logTemplate(db, template, { occurredOn: todayIso() });
        toast({
          message: `${template.name} · ${compactMoney(money(template.amountMinor, currency))} added`,
          action: { label: 'Undo', onPress: () => void deleteTransaction(db, id) },
        });
        if (template.kind === 'expense') void checkBudgetAlerts(db, currency).catch(() => {});
        return true;
      } catch (e) {
        Alert.alert('Could not add', e instanceof Error ? e.message : String(e));
        return false;
      }
    },
    [currency, db, money, toast],
  );
}
