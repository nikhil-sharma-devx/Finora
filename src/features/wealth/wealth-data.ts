import type { SQLiteDatabase } from 'expo-sqlite';

import { listAccounts } from '@/db/accounts-repository';
import { listRecurring } from '@/db/planning-repository';
import { getAllMonthTotals, getCategoryBuckets } from '@/db/insights-repository';
import { getMonthSummary } from '@/db/repository';
import { isCreditCard, netWorth } from '@/domain/accounts';
import { bucketSplit } from '@/domain/buckets';
import { addDays, currentPeriod, shiftMonth, todayIso } from '@/domain/dates';
import { recurringMonthlyMinor, SIP_NAME } from '@/domain/known-amounts';
import type { AccountWithBalance } from '@/domain/types';

import { averageCompleted } from './averages';
import { emergencyFund, type EmergencyFund } from './emergency-fund';
import { dailyEffects, IDLE_DAYS, idleCashStatus, type IdleCashStatus, type TxEffectRow } from './idle-cash';
import { milestoneStatus, type MilestoneStatus } from './milestones';
import { scorecard, type Scorecard } from './scorecard';
import { loadWealthSettings, type WealthSettings } from './wealth-settings';

export interface WealthData {
  settings: WealthSettings;
  /** Bank, cash and wallet accounts that are still open: what can be marked as the emergency fund. */
  accounts: AccountWithBalance[];
  avgExpense: { averageMinor: number; months: number } | null;
  /** Average monthly income of the last completed months, to prefill the appraisal planner. */
  avgIncome: { averageMinor: number; months: number } | null;
  emergency: EmergencyFund;
  liquidMinor: number;
  milestone: MilestoneStatus;
  /** Monthly total of the user's recurring SIP items under Plan, to prefill the SIP wizard; null when there are none. */
  recurringSipMinor: number | null;
  /** Null when there is no bank account. */
  idle: IdleCashStatus | null;
  /** Null when last month had no income to compare against. */
  scorecard: Scorecard | null;
}

export async function loadWealth(db: SQLiteDatabase): Promise<WealthData> {
  const today = todayIso();
  const [settings, all, totals, bucketOverrides] = await Promise.all([
    loadWealthSettings(db),
    listAccounts(db, today, { archived: 'exclude' }),
    getAllMonthTotals(db),
    getCategoryBuckets(db),
  ]);
  const accounts = all.filter((a) => !isCreditCard(a));
  const avgExpense = averageCompleted(totals, currentPeriod(), 'expenseMinor');
  const selected = new Set(settings.emergencyAccountIds);
  const emergencyMinor = accounts.filter((a) => selected.has(a.id)).reduce((s, a) => s + a.balanceMinor, 0);
  const liquidMinor = netWorth(all).assetsMinor;

  const lastMonth = await getMonthSummary(db, shiftMonth(currentPeriod(), -1));
  return {
    settings,
    accounts,
    avgExpense,
    avgIncome: averageCompleted(totals, currentPeriod(), 'incomeMinor'),
    emergency: emergencyFund(avgExpense?.averageMinor ?? null, emergencyMinor),
    liquidMinor,
    milestone: milestoneStatus(liquidMinor),
    recurringSipMinor: recurringMonthlyMinor(await listRecurring(db), SIP_NAME),
    idle: await loadIdle(db, accounts, today),
    scorecard: scorecard(bucketSplit(lastMonth.byCategory, lastMonth.incomeMinor, bucketOverrides)),
  };
}

async function loadIdle(db: SQLiteDatabase, accounts: readonly AccountWithBalance[], today: string): Promise<IdleCashStatus | null> {
  const banks = accounts.filter((a) => a.type === 'bank');
  if (banks.length === 0) return null;
  const windowStart = addDays(today, -(IDLE_DAYS - 1));
  // The history can be rebuilt only if every balance was entered before the window began.
  const derivable = banks.every((a) => a.balanceAsOf === null || a.balanceAsOf < windowStart);
  const ids = new Set(banks.map((a) => a.id));
  const rows = await db.getAllAsync<{ day: string; kind: TxEffectRow['kind']; amount_minor: number; account_id: string | null; to_account_id: string | null }>(
    `SELECT occurred_on AS day, kind, amount_minor, account_id, to_account_id FROM transactions
     WHERE deleted_at IS NULL AND occurred_on BETWEEN ? AND ?`,
    [windowStart, today],
  );
  const effects = dailyEffects(
    rows.map((r) => ({ day: r.day, kind: r.kind, amountMinor: r.amount_minor, accountId: r.account_id, toAccountId: r.to_account_id })),
    ids,
  );
  return idleCashStatus({ currentMinor: banks.reduce((s, a) => s + a.balanceMinor, 0), effects, today, derivable });
}
