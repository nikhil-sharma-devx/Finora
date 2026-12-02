import type { SQLiteDatabase } from 'expo-sqlite';

import { getLatestCardBill, listAccounts, type CardBill } from '@/db/accounts-repository';
import { listEmis } from '@/db/emi-repository';
import { getAllMonthTotals } from '@/db/insights-repository';
import { isCreditCard, outstandingMinor } from '@/domain/accounts';
import { currentPeriod, todayIso } from '@/domain/dates';
import { runningEmiBalanceMinor } from '@/domain/emi';
import type { AccountWithBalance } from '@/domain/types';
import { averageCompleted } from '@/features/wealth/averages';

import type { CreditScoreEntry } from './cibil';
import { isCibilReminderOn } from './cibil-reminder';
import { listCreditScores } from './credit-scores-repository';
import { computeUtilization, type UtilizationResult } from './utilization';

export interface CardHealth {
  card: AccountWithBalance;
  utilization: UtilizationResult;
  /** The latest bill, for its minimum due. */
  bill: CardBill | null;
}

export interface CreditHealthData {
  cards: CardHealth[];
  /** Average monthly income of the last completed months, or null when there is none to average. */
  income: { averageMinor: number; months: number } | null;
  scores: CreditScoreEntry[];
  reminderOn: boolean;
}

export async function loadCreditHealth(db: SQLiteDatabase): Promise<CreditHealthData> {
  const today = todayIso();
  const accounts = await listAccounts(db, today, { archived: 'exclude' });
  const cards = await Promise.all(
    accounts.filter(isCreditCard).map(async (card): Promise<CardHealth> => {
      const emis = card.statementDay ? await listEmis(db, card.id) : [];
      const used = outstandingMinor(card) + (card.statementDay ? runningEmiBalanceMinor(emis, card.statementDay, today) : 0);
      return {
        card,
        utilization: computeUtilization({ usedMinor: used, limitMinor: card.creditLimitMinor, statementDay: card.statementDay }, today),
        bill: await getLatestCardBill(db, card, today),
      };
    }),
  );
  const [totals, scores, reminderOn] = await Promise.all([getAllMonthTotals(db), listCreditScores(db), isCibilReminderOn(db)]);
  return { cards, income: averageCompleted(totals, currentPeriod(), 'incomeMinor'), scores, reminderOn };
}
