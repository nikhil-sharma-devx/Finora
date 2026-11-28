import type { SQLiteDatabase } from 'expo-sqlite';

import { listAccounts } from '@/db/accounts-repository';
import { processDueEmis } from '@/db/emi-repository';
import { todayIso } from '@/domain/dates';
import { showNotification } from '@/features/notifications/notifications';

/**
 * Brings card EMIs up to date (interest and processing fees on the statements
 * that billed them) and tells the user, once, when an EMI's last instalment
 * has been billed. Run at launch and whenever the app returns to the front.
 */
export async function catchUpEmis(db: SQLiteDatabase): Promise<void> {
  const today = todayIso();
  const accounts = await listAccounts(db, today, { archived: 'include' });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const { completed } = await processDueEmis(db, today, (id) => byId.get(id)?.statementDay ?? null);
  for (const emi of completed) {
    const card = byId.get(emi.accountId)?.name ?? 'your card';
    await showNotification(
      `${emi.name} EMI completed`,
      `The last of its ${emi.tenureMonths} instalments is in your ${card} bill. Finora keeps it as a past record; nothing more will be added.`,
    ).catch((e) => console.warn('Could not show the EMI completed notification', e));
  }
}
