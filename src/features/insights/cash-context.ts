import type { SQLiteDatabase } from 'expo-sqlite';

import { getCurrentCycle, getLatestCardBill, listAccounts } from '@/db/accounts-repository';
import { emiPurchasesBetweenMinor, listEmis } from '@/db/emi-repository';
import { listRecurring, loanInstalmentAmounts, loanRuleId, type OccurrenceAmount, type RecurringRule } from '@/db/planning-repository';
import { searchTransactions } from '@/db/repository';
import { isCreditCard } from '@/domain/accounts';
import {
  cardDueEvents,
  estimateCardSpend,
  ESTIMATE_CYCLES,
  projectCardBills,
  projectRules,
  type CardDue,
  type CardSpendEstimate,
  type CashEvent,
  type LiquidTest,
} from '@/domain/cash-flow';
import { cycleContaining, dueDateFor, lastStatementDate, nextStatementDate } from '@/domain/credit-card';
import { addDays, type IsoDate } from '@/domain/dates';
import { emiSchedule, feeForInstalment } from '@/domain/emi';
import type { AccountWithBalance, Category, TxKind } from '@/domain/types';

/** Accounts and schedules needed to project cash flow. */
export interface CashContext {
  today: IsoDate;
  accounts: AccountWithBalance[];
  /** True when the user tracks at least one bank, cash or wallet account. */
  hasLiquidAccounts: boolean;
  /** Money in bank, cash and wallet accounts at the end of today; null without such accounts. */
  liquidBalanceMinor: number | null;
  rules: RecurringRule[];
  /** For recorded transactions: does this account hold spendable money? */
  isLiquid: LiquidTest;
  isCard: (accountId: string | null) => boolean;
  /** Each recurring occurrence's amount (loan instalments the user changed differ from the rule). */
  amountFor: OccurrenceAmount;
  /** Per-card everyday-spend estimates, filled on first use. */
  cardEstimates?: Map<string, Promise<CardSpendEstimate>>;
}

const EMI_PREFIX = loanRuleId('');

export async function loadCashContext(db: SQLiteDatabase, today: IsoDate): Promise<CashContext> {
  const [accounts, rules, amountFor] = await Promise.all([listAccounts(db, today), listRecurring(db), loanInstalmentAmounts(db, today)]);
  const liquid = new Set(accounts.filter((a) => !isCreditCard(a)).map((a) => a.id));
  const cards = new Set(accounts.filter(isCreditCard).map((a) => a.id));
  const hasLiquidAccounts = liquid.size > 0;
  return {
    today,
    accounts,
    hasLiquidAccounts,
    liquidBalanceMinor: hasLiquidAccounts ? accounts.filter((a) => liquid.has(a.id)).reduce((s, a) => s + a.balanceMinor, 0) : null,
    rules,
    // Without any bank or cash account, everything not on a card counts as cash, so the calendar shows net flow.
    isLiquid: (id) => (id === null ? !hasLiquidAccounts : liquid.has(id) || (!hasLiquidAccounts && !cards.has(id))),
    isCard: (id) => id !== null && cards.has(id),
    amountFor,
  };
}

/** How far back card history is read for the everyday-spend estimate (3 cycles plus slack for month lengths). */
const HISTORY_DAYS = 31 * (ESTIMATE_CYCLES + 1);

/**
 * The everyday-spend estimate for each card, computed once per context
 * (the cash-flow screen asks for projections twice for a future month).
 */
function cardEstimate(db: SQLiteDatabase, ctx: CashContext, card: AccountWithBalance & { statementDay: number }): Promise<CardSpendEstimate> {
  const cache = (ctx.cardEstimates ??= new Map());
  let pending = cache.get(card.id);
  if (!pending) {
    pending = (async () => {
      const [allTransactions, first, emis] = await Promise.all([
        searchTransactions(db, { accountId: card.id, start: addDays(ctx.today, -HISTORY_DAYS), end: ctx.today, limit: 5000 }),
        db.getFirstAsync<{ first: string | null }>(
          `SELECT MIN(occurred_on) AS first FROM transactions WHERE deleted_at IS NULL AND (account_id = ? OR to_account_id = ?)`,
          [card.id, card.id],
        ),
        listEmis(db, card.id),
      ]);
      // Card EMIs are known amounts added separately: leave out the converted purchase and the interest, fee and
      // instalment charges Finora records for them, or every projected bill would count them twice.
      const emiPurchases = new Set(emis.map((e) => e.purchaseTxId).filter((id): id is string => !!id));
      const transactions = allTransactions.filter((tx) => !emiPurchases.has(tx.id) && !tx.dedupeKey?.startsWith('emi-'));
      // History is complete from the cycle of the first recorded transaction, or from the day after the
      // balance was entered if that is earlier (an unused card then has real zero-spend cycles).
      const candidates: IsoDate[] = [];
      if (first?.first) candidates.push(cycleContaining(first.first, card.statementDay).start);
      if (card.balanceAsOf) candidates.push(addDays(card.balanceAsOf, 1));
      const trackedFrom = candidates.length ? candidates.sort()[0] : null;
      return estimateCardSpend({ card, transactions, rules: ctx.rules, isCard: ctx.isCard, today: ctx.today, trackedFrom });
    })();
    cache.set(card.id, pending);
  }
  return pending;
}

/**
 * Recurring income and bills, loan EMIs and card dues expected between `from` and `to`.
 *
 * With `projectCardCycles`, every card cycle whose bill falls due in the
 * range also gets an estimated bill (recurring card charges plus typical
 * everyday card spending). Off by default: callers that weigh one purchase
 * against known commitments (affordability) should not add guessed spending.
 */
export async function loadProjectedEvents(
  db: SQLiteDatabase,
  ctx: CashContext,
  from: IsoDate,
  to: IsoDate,
  options: { projectCardCycles?: boolean } = {},
): Promise<CashEvent[]> {
  const ruleEvents = projectRules(
    ctx.rules,
    { from, to, today: ctx.today },
    {
      isLiquid: (id) => ctx.isLiquid(id) || !ctx.isCard(id),
      isEmi: (rule) => rule.id.startsWith(EMI_PREFIX),
      isCard: ctx.isCard,
      amountFor: ctx.amountFor,
    },
  );

  const dues: CardDue[] = [];
  for (const card of ctx.accounts.filter(isCreditCard)) {
    if (!card.statementDay || !card.dueDay) continue;
    const [bill, cycle] = await Promise.all([getLatestCardBill(db, card, ctx.today), getCurrentCycle(db, card, ctx.today)]);
    if (bill && ['unpaid', 'partially_paid', 'overdue'].includes(bill.status)) {
      dues.push({ cardId: card.id, label: `${card.name} bill`, dueDate: bill.dueDate, remainingMinor: Math.max(bill.totalDueMinor - bill.paidMinor, 0) });
    }
    // EMI purchases in the open cycle are not billed in full: their instalments are added below.
    const soFarMinor = cycle ? cycle.spentMinor - (await emiPurchasesBetweenMinor(db, card.id, cycle.start, ctx.today)) : 0;
    if (cycle && soFarMinor > 0) {
      const statement = nextStatementDate(ctx.today, card.statementDay);
      dues.push({
        cardId: card.id,
        label: `${card.name} bill (so far)`,
        dueDate: dueDateFor(statement, card.statementDay, card.dueDay),
        remainingMinor: soFarMinor,
        estimate: true,
        key: 'sofar',
      });
    }
    // Card EMI instalments not billed yet, each on the bill that will charge it (known amounts, not estimates).
    const billed = lastStatementDate(ctx.today, card.statementDay);
    for (const emi of await listEmis(db, card.id)) {
      for (const row of emiSchedule(emi, card.statementDay)) {
        if (row.billDate <= billed) continue;
        const dueDate = dueDateFor(row.billDate, card.statementDay, card.dueDay);
        if (dueDate > to) break;
        dues.push({
          cardId: card.id,
          label: `${emi.name} EMI (${row.number}/${emi.tenureMonths})`,
          dueDate,
          remainingMinor: row.emiMinor + feeForInstalment(emi, row.number),
          key: `emi:${emi.id}:${row.number}`,
        });
      }
    }
    if (options.projectCardCycles) {
      const { statementDay, dueDay } = card;
      const estimate = await cardEstimate(db, ctx, { ...card, statementDay });
      dues.push(
        ...projectCardBills({
          card: { id: card.id, name: card.name, statementDay, dueDay },
          rules: ctx.rules,
          isCard: ctx.isCard,
          estimate,
          today: ctx.today,
          from,
          to,
        }),
      );
    }
  }
  const dueEvents = cardDueEvents(dues, ctx.today).filter((e) => e.date >= from && e.date <= to);
  return [...ruleEvents, ...dueEvents];
}

/** A readable name for a recorded transaction in a cash list. */
export function transactionLabel(categories: ReadonlyMap<string, Category>) {
  return (tx: { kind: TxKind; categoryId: string | null; note: string }) =>
    tx.note.trim() || (tx.categoryId ? categories.get(tx.categoryId)?.name : null) || (tx.kind === 'transfer' ? 'Transfer' : 'Transaction');
}
