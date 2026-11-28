import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { netWorth } from '@/domain/accounts';
import { addDays, monthRange, shiftMonth, type IsoDate, type MonthKey } from '@/domain/dates';
import { loanStatus, type LoanStatus } from '@/domain/loans';
import { merchantKey } from '@/domain/merchant';
import { nextOccurrenceOnOrAfter, occurrencesBetween, type Frequency } from '@/domain/recurrence';
import type { CategoryKind, TxKind } from '@/domain/types';

import { listAccounts } from './accounts-repository';
import { emitLocalChange } from './changes';
import { importedTransactionId } from './ids';
import { validateTransaction } from './repository';

const now = () => new Date().toISOString();

// ---------------------------------------------------------------- recurring rules

export type RecurringMode = 'auto' | 'remind';

export interface RecurringRule {
  id: string;
  name: string;
  kind: TxKind;
  amountMinor: number;
  categoryId: string | null;
  accountId: string | null;
  toAccountId: string | null;
  frequency: Frequency;
  anchorDate: IsoDate;
  endDate: IsoDate | null;
  nextDue: IsoDate | null;
  mode: RecurringMode;
  note: string;
}

export type RecurringInput = Omit<RecurringRule, 'id' | 'nextDue'>;

interface RuleRow {
  id: string;
  name: string;
  kind: TxKind;
  amount_minor: number;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  frequency: Frequency;
  anchor_date: string;
  end_date: string | null;
  next_due: string | null;
  mode: RecurringMode;
  note: string;
}

const toRule = (r: RuleRow): RecurringRule => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  amountMinor: r.amount_minor,
  categoryId: r.category_id,
  accountId: r.account_id,
  toAccountId: r.to_account_id,
  frequency: r.frequency,
  anchorDate: r.anchor_date,
  endDate: r.end_date,
  nextDue: r.next_due,
  mode: r.mode,
  note: r.note,
});

export async function listRecurring(db: SQLiteDatabase): Promise<RecurringRule[]> {
  const rows = await db.getAllAsync<RuleRow>(
    `SELECT id, name, kind, amount_minor, category_id, account_id, to_account_id, frequency, anchor_date, end_date, next_due, mode, note
     FROM recurring_rules WHERE deleted_at IS NULL ORDER BY next_due IS NULL, next_due, name`,
  );
  return rows.map(toRule);
}

export async function getRecurring(db: SQLiteDatabase, id: string): Promise<RecurringRule | null> {
  return (await listRecurring(db)).find((r) => r.id === id) ?? null;
}

/** Creates or updates a rule. `fromDate` is the first date the schedule may produce from (default: the anchor). */
export async function saveRecurring(db: SQLiteDatabase, input: RecurringInput, id?: string, fromDate?: IsoDate): Promise<string> {
  if (input.name.trim() === '') throw new Error('Give it a name, e.g. "Rent".');
  validateTransaction({ ...input, occurredOn: input.anchorDate });
  if (input.endDate && input.endDate < input.anchorDate) throw new Error('The end date must be after the start date.');

  const nextDue = nextOccurrenceOnOrAfter(input.anchorDate, input.frequency, fromDate ?? input.anchorDate, input.endDate);
  const t = now();
  const values = [
    input.name.trim(),
    input.kind,
    input.amountMinor,
    input.kind === 'transfer' ? null : input.categoryId,
    input.accountId,
    input.kind === 'transfer' ? input.toAccountId : null,
    input.frequency,
    input.anchorDate,
    input.endDate,
    nextDue,
    input.mode,
    input.note.trim(),
  ];
  if (id) {
    await db.runAsync(
      `UPDATE recurring_rules SET name = ?, kind = ?, amount_minor = ?, category_id = ?, account_id = ?, to_account_id = ?, frequency = ?,
         anchor_date = ?, end_date = ?, next_due = ?, mode = ?, note = ?, deleted_at = NULL, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...values, t, id],
    );
    // A row may not exist yet (e.g. a loan's EMI rule created for the first time).
    const exists = await db.getFirstAsync(`SELECT 1 FROM recurring_rules WHERE id = ?`, [id]);
    if (!exists) await insertRule(db, id, values, t);
  } else {
    id = `rec-${Crypto.randomUUID()}`;
    await insertRule(db, id, values, t);
  }
  emitLocalChange();
  return id;
}

async function insertRule(db: SQLiteDatabase, id: string, values: (string | number | null)[], t: string) {
  await db.runAsync(
    `INSERT INTO recurring_rules (id, name, kind, amount_minor, category_id, account_id, to_account_id, frequency, anchor_date, end_date,
       next_due, mode, note, created_at, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [id, ...values, t, t],
  );
}

export async function deleteRecurring(db: SQLiteDatabase, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE recurring_rules SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  emitLocalChange();
}

/** The dedupe key of one occurrence: every device derives the same id, so an occurrence is only ever recorded once. */
const occurrenceKey = (ruleId: string, date: IsoDate) => `rec:${ruleId}:${date}`;

async function recordOccurrence(db: SQLiteDatabase, rule: RecurringRule, date: IsoDate, amountMinor = rule.amountMinor): Promise<boolean> {
  const key = occurrenceKey(rule.id, date);
  const t = now();
  const result = await db.runAsync(
    `INSERT OR IGNORE INTO transactions (id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on, source,
       dedupe_key, created_at, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, ?, 1)`,
    [
      await importedTransactionId(key),
      rule.kind,
      amountMinor,
      rule.kind === 'transfer' ? null : rule.categoryId,
      rule.accountId,
      rule.kind === 'transfer' ? rule.toAccountId : null,
      rule.note || rule.name,
      date,
      key,
      t,
      t,
    ],
  );
  return result.changes > 0;
}

async function advance(db: SQLiteDatabase, rule: RecurringRule, after: IsoDate) {
  const next = nextOccurrenceOnOrAfter(rule.anchorDate, rule.frequency, addDays(after, 1), rule.endDate);
  await db.runAsync(`UPDATE recurring_rules SET next_due = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [next, now(), rule.id]);
}

/**
 * Records every automatic occurrence that has come due (catching up if the app
 * wasn't opened for a while). Returns how many transactions were added.
 */
export async function processDueRecurring(db: SQLiteDatabase, today: IsoDate): Promise<number> {
  let added = 0;
  const rules = (await listRecurring(db)).filter((r) => r.mode === 'auto' && r.nextDue && r.nextDue <= today);
  if (rules.length === 0) return 0;
  await db.withTransactionAsync(async () => {
    for (const rule of rules) {
      for (const date of occurrencesBetween(rule.anchorDate, rule.frequency, rule.nextDue!, today, rule.endDate)) {
        if (await recordOccurrence(db, rule, date)) added++;
      }
      await advance(db, rule, today);
    }
  });
  emitLocalChange();
  return added;
}

/** "Paid" on a reminder: records the occurrence (optionally with the actual amount) and moves to the next one. */
export async function confirmRecurring(db: SQLiteDatabase, rule: RecurringRule, amountMinor?: number): Promise<void> {
  if (!rule.nextDue) return;
  await recordOccurrence(db, rule, rule.nextDue, amountMinor);
  await advance(db, rule, rule.nextDue);
  emitLocalChange();
}

/** "Skip" on a reminder: moves to the next occurrence without recording anything. */
export async function skipRecurring(db: SQLiteDatabase, rule: RecurringRule): Promise<void> {
  if (!rule.nextDue) return;
  await advance(db, rule, rule.nextDue);
  emitLocalChange();
}

export interface UpcomingItem {
  rule: RecurringRule;
  date: IsoDate;
  overdue: boolean;
}

/** Occurrences due between now and `until`, including overdue reminders, soonest first. */
export function upcomingOccurrences(rules: readonly RecurringRule[], today: IsoDate, until: IsoDate): UpcomingItem[] {
  const items: UpcomingItem[] = [];
  for (const rule of rules) {
    if (!rule.nextDue) continue;
    const from = rule.mode === 'remind' ? rule.nextDue : rule.nextDue > today ? rule.nextDue : addDays(today, 1);
    for (const date of occurrencesBetween(rule.anchorDate, rule.frequency, from, until, rule.endDate, 60)) {
      items.push({ rule, date, overdue: date < today });
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------------------------------------------------------------- learned categories

const ruleId = (kind: CategoryKind, key: string) => `rule-${kind}-${key}`;

/** Remembers that transactions from this merchant belong in `categoryId`. */
export async function learnCategory(db: SQLiteDatabase, text: string, kind: CategoryKind, categoryId: string): Promise<void> {
  const key = merchantKey(text);
  if (!key) return;
  const t = now();
  await db.runAsync(
    `INSERT INTO category_rules (id, merchant_key, kind, category_id, created_at, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 1)
     ON CONFLICT (id) DO UPDATE SET category_id = excluded.category_id, updated_at = excluded.updated_at, deleted_at = NULL, dirty = 1`,
    [ruleId(kind, key), key, kind, categoryId, t, t],
  );
}

/** Learned categories keyed by "kind:merchant". */
export async function loadCategoryRules(db: SQLiteDatabase): Promise<Map<string, string>> {
  const rows = await db.getAllAsync<{ merchant_key: string; kind: string; category_id: string }>(
    `SELECT r.merchant_key, r.kind, r.category_id FROM category_rules r
     JOIN categories c ON c.id = r.category_id AND c.deleted_at IS NULL
     WHERE r.deleted_at IS NULL`,
  );
  return new Map(rows.map((r) => [`${r.kind}:${r.merchant_key}`, r.category_id]));
}

export { learnedCategory } from '@/domain/merchant';

// ---------------------------------------------------------------- goals

export interface Goal {
  id: string;
  name: string;
  icon: string;
  color: string;
  targetMinor: number;
  targetDate: IsoDate | null;
  savedMinor: number;
}

export async function listGoals(db: SQLiteDatabase): Promise<Goal[]> {
  return db.getAllAsync<Goal>(
    `SELECT id, name, icon, color, target_minor AS targetMinor, target_date AS targetDate, saved_minor AS savedMinor
     FROM goals WHERE deleted_at IS NULL ORDER BY saved_minor >= target_minor, target_date IS NULL, target_date, created_at`,
  );
}

export async function saveGoal(db: SQLiteDatabase, input: Omit<Goal, 'id'>, id?: string): Promise<string> {
  if (input.name.trim() === '') throw new Error('Give the goal a name.');
  if (!(input.targetMinor > 0)) throw new Error('Enter how much you want to save.');
  if (input.savedMinor < 0) throw new Error('Saved amount cannot be negative.');
  const t = now();
  const values = [input.name.trim(), input.icon, input.color, input.targetMinor, input.targetDate, input.savedMinor];
  if (id) {
    await db.runAsync(
      `UPDATE goals SET name = ?, icon = ?, color = ?, target_minor = ?, target_date = ?, saved_minor = ?, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...values, t, id],
    );
  } else {
    id = `goal-${Crypto.randomUUID()}`;
    await db.runAsync(
      `INSERT INTO goals (id, name, icon, color, target_minor, target_date, saved_minor, created_at, updated_at, dirty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, ...values, t, t],
    );
  }
  emitLocalChange();
  return id;
}

/** Adds (or, with a negative amount, withdraws) money from a goal. */
export async function contributeToGoal(db: SQLiteDatabase, id: string, deltaMinor: number): Promise<void> {
  await db.runAsync(`UPDATE goals SET saved_minor = MAX(saved_minor + ?, 0), updated_at = ?, dirty = 1 WHERE id = ?`, [deltaMinor, now(), id]);
  emitLocalChange();
}

export async function deleteGoal(db: SQLiteDatabase, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE goals SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  emitLocalChange();
}

// ---------------------------------------------------------------- loans

export interface Loan {
  id: string;
  name: string;
  lender: string;
  principalMinor: number;
  annualRateBp: number;
  tenureMonths: number;
  firstEmiDate: IsoDate;
  accountId: string | null;
}

export interface LoanWithStatus extends Loan {
  status: LoanStatus;
}

export async function listLoans(db: SQLiteDatabase, today: IsoDate): Promise<LoanWithStatus[]> {
  const loans = await db.getAllAsync<Loan>(
    `SELECT id, name, lender, principal_minor AS principalMinor, annual_rate_bp AS annualRateBp, tenure_months AS tenureMonths,
       first_emi_date AS firstEmiDate, account_id AS accountId
     FROM loans WHERE deleted_at IS NULL ORDER BY created_at`,
  );
  return loans.map((loan) => ({ ...loan, status: loanStatus(loan, today) }));
}

/** The EMI reminder that goes with a loan. */
export const loanRuleId = (loanId: string) => `rec-loan-${loanId}`;

/** Saves a loan and keeps its monthly EMI reminder in step with it. */
export async function saveLoan(db: SQLiteDatabase, input: Omit<Loan, 'id'>, today: IsoDate, id?: string): Promise<string> {
  if (input.name.trim() === '') throw new Error('Give the loan a name, e.g. "Home loan".');
  if (!(input.principalMinor > 0)) throw new Error('Enter the loan amount.');
  if (!(input.tenureMonths >= 1 && input.tenureMonths <= 600)) throw new Error('Enter the tenure in months (1 to 600).');
  if (!(input.annualRateBp >= 0 && input.annualRateBp <= 10000)) throw new Error('Enter the interest rate as a yearly percentage.');
  const t = now();
  const values = [input.name.trim(), input.lender.trim(), input.principalMinor, input.annualRateBp, input.tenureMonths, input.firstEmiDate, input.accountId];
  if (id) {
    await db.runAsync(
      `UPDATE loans SET name = ?, lender = ?, principal_minor = ?, annual_rate_bp = ?, tenure_months = ?, first_emi_date = ?, account_id = ?,
         updated_at = ?, dirty = 1 WHERE id = ?`,
      [...values, t, id],
    );
  } else {
    id = `loan-${Crypto.randomUUID()}`;
    await db.runAsync(
      `INSERT INTO loans (id, name, lender, principal_minor, annual_rate_bp, tenure_months, first_emi_date, account_id, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [id, ...values, t, t],
    );
  }
  const status = loanStatus(input, today);
  await saveRecurring(
    db,
    {
      name: `${input.name.trim()} EMI`,
      kind: 'expense',
      amountMinor: status.emiMinor,
      categoryId: 'cat_emi',
      accountId: input.accountId,
      toAccountId: null,
      frequency: 'monthly',
      anchorDate: input.firstEmiDate,
      endDate: status.endDate,
      mode: 'remind',
      note: `${input.name.trim()} EMI`,
    },
    loanRuleId(id),
    // Only remind about EMIs from today on; past ones are assumed paid.
    today,
  );
  emitLocalChange();
  return id;
}

export async function deleteLoan(db: SQLiteDatabase, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE loans SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  await deleteRecurring(db, loanRuleId(id));
}

// ---------------------------------------------------------------- history & tags

/** Net worth at the end of each of the last `months` months (oldest first). */
export async function netWorthHistory(db: SQLiteDatabase, current: MonthKey, months: number): Promise<{ month: MonthKey; netMinor: number }[]> {
  const result = [];
  for (let i = months - 1; i >= 0; i--) {
    const month = shiftMonth(current, -i);
    const end = monthRange(month).end;
    const [accounts, loans] = await Promise.all([listAccounts(db, end), listLoans(db, end)]);
    const loanDebt = loans.reduce((s, l) => s + l.status.outstandingPrincipalMinor, 0);
    result.push({ month, netMinor: netWorth(accounts, loanDebt).netMinor });
  }
  return result;
}

/** Notes containing hashtags in a date range, for tag totals. */
export async function listTaggedTransactions(
  db: SQLiteDatabase,
  start: IsoDate,
  end: IsoDate,
): Promise<{ note: string; kind: TxKind; amountMinor: number }[]> {
  return db.getAllAsync(
    `SELECT note, kind, amount_minor AS amountMinor FROM transactions
     WHERE deleted_at IS NULL AND note LIKE '%#%' AND occurred_on BETWEEN ? AND ?`,
    [start, end],
  );
}
