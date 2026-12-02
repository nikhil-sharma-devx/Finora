import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { IsoDate } from '@/domain/dates';
import { emiSchedule, feeForInstalment, isRunningEmi, unbilledPrincipalMinor, validateEmi, type CardEmi } from '@/domain/emi';
import type { EmiFeeMode } from '@/domain/pay-options';

import { emitLocalChange } from './changes';
import { importedTransactionId } from './ids';

const now = () => new Date().toISOString();

/** Interest and processing fees of card EMIs are recorded under this category. */
export const EMI_CATEGORY_ID = 'cat_emi';

interface EmiRow {
  id: string;
  account_id: string;
  name: string;
  principal_minor: number;
  tenure_months: number;
  annual_rate_bp: number;
  processing_fee_minor: number;
  processing_fee_mode: EmiFeeMode | null;
  first_bill_date: IsoDate;
  start_date: IsoDate;
  purchase_tx_id: string | null;
  completed_notified: number;
}

const toEmi = (r: EmiRow): CardEmi => ({
  id: r.id,
  accountId: r.account_id,
  name: r.name,
  principalMinor: r.principal_minor,
  tenureMonths: r.tenure_months,
  annualRateBp: r.annual_rate_bp,
  processingFeeMinor: r.processing_fee_minor,
  processingFeeMode: r.processing_fee_mode === 'spread' ? 'spread' : 'first',
  firstBillDate: r.first_bill_date,
  startDate: r.start_date,
  purchaseTxId: r.purchase_tx_id,
  completedNotified: r.completed_notified === 1,
});

/**
 * EMIs in effect, oldest first. An EMI whose converted purchase was deleted is
 * left out (and comes back if the deletion is undone).
 */
export async function listEmis(db: SQLiteDatabase, accountId?: string): Promise<CardEmi[]> {
  const rows = await db.getAllAsync<EmiRow>(
    `SELECT e.* FROM card_emis e
     LEFT JOIN transactions t ON t.id = e.purchase_tx_id
     WHERE e.deleted_at IS NULL
       AND (e.purchase_tx_id IS NULL OR (t.id IS NOT NULL AND t.deleted_at IS NULL))
       ${accountId ? 'AND e.account_id = ?' : ''}
     ORDER BY e.start_date, e.created_at`,
    accountId ? [accountId] : [],
  );
  return rows.map(toEmi);
}

export async function getEmi(db: SQLiteDatabase, id: string): Promise<CardEmi | null> {
  const row = await db.getFirstAsync<EmiRow>(`SELECT * FROM card_emis WHERE id = ? AND deleted_at IS NULL`, [id]);
  return row ? toEmi(row) : null;
}

/** The EMI a purchase was converted into, if any. */
export async function getEmiForPurchase(db: SQLiteDatabase, txId: string): Promise<CardEmi | null> {
  const row = await db.getFirstAsync<EmiRow>(`SELECT * FROM card_emis WHERE purchase_tx_id = ? AND deleted_at IS NULL`, [txId]);
  return row ? toEmi(row) : null;
}

export type EmiInput = Omit<CardEmi, 'id' | 'completedNotified'>;

/** Adds or updates an EMI. Throws a message for the user if the input is not valid. */
export async function saveEmi(db: SQLiteDatabase, input: EmiInput, id?: string): Promise<string> {
  const problem = validateEmi(input);
  if (problem) throw new Error(problem);
  const t = now();
  const values = [
    input.accountId,
    input.name.trim(),
    input.principalMinor,
    input.tenureMonths,
    input.annualRateBp,
    input.processingFeeMinor,
    input.processingFeeMode,
    input.firstBillDate,
    input.startDate,
    input.purchaseTxId,
  ];
  if (id) {
    // Changing the plan re-arms the completion reminder (e.g. more instalments were added).
    await db.runAsync(
      `UPDATE card_emis SET account_id = ?, name = ?, principal_minor = ?, tenure_months = ?, annual_rate_bp = ?, processing_fee_minor = ?,
         processing_fee_mode = ?, first_bill_date = ?, start_date = ?, purchase_tx_id = ?, completed_notified = 0, updated_at = ?, dirty = 1 WHERE id = ?`,
      [...values, t, id],
    );
  } else {
    id = `emi-${Crypto.randomUUID()}`;
    await db.runAsync(
      `INSERT INTO card_emis (id, account_id, name, principal_minor, tenure_months, annual_rate_bp, processing_fee_minor, processing_fee_mode,
         first_bill_date, start_date, purchase_tx_id, completed_notified, created_at, updated_at, dirty)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1)`,
      [id, ...values, t, t],
    );
  }
  emitLocalChange();
  return id;
}

/** Removes an EMI: its remaining instalments are then simply part of the card's balance. Recorded interest stays. */
export async function deleteEmi(db: SQLiteDatabase, id: string): Promise<void> {
  const t = now();
  await db.runAsync(`UPDATE card_emis SET deleted_at = ?, updated_at = ?, dirty = 1 WHERE id = ?`, [t, t, id]);
  emitLocalChange();
}

/**
 * Principal of the card's EMI purchases that no statement up to `statementDate` has billed yet: in the
 * card balance, but not due on that statement. (Running EMIs are not in the balance at all.)
 */
export async function unbilledEmiPrincipalMinor(db: SQLiteDatabase, accountId: string, statementDay: number, statementDate: IsoDate): Promise<number> {
  const emis = await listEmis(db, accountId);
  return emis.filter((e) => !isRunningEmi(e)).reduce((sum, emi) => sum + unbilledPrincipalMinor(emi, statementDay, statementDate), 0);
}

/** EMI purchases made between `from` and `to`: spent, but billed in instalments rather than in full. */
export async function emiPurchasesBetweenMinor(db: SQLiteDatabase, accountId: string, from: IsoDate, to: IsoDate): Promise<number> {
  const emis = await listEmis(db, accountId);
  return emis.filter((e) => e.purchaseTxId && e.startDate >= from && e.startDate <= to).reduce((s, e) => s + e.principalMinor, 0);
}

const interestKey = (emiId: string, n: number) => `emi-interest:${emiId}:${n}`;
const feeKey = (emiId: string) => `emi-fee:${emiId}`;
const spreadFeeKey = (emiId: string, n: number) => `emi-fee-split:${emiId}:${n}`;
const principalKey = (emiId: string, n: number) => `emi-principal:${emiId}:${n}`;

async function recordCharge(db: SQLiteDatabase, key: string, emi: CardEmi, amountMinor: number, date: IsoDate, note: string): Promise<boolean> {
  if (amountMinor <= 0) return false;
  const t = now();
  // Deterministic id: never recorded twice (on this or another phone), and not brought back if the user deleted it.
  const result = await db.runAsync(
    `INSERT OR IGNORE INTO transactions (id, kind, amount_minor, category_id, account_id, to_account_id, note, occurred_on, source,
       dedupe_key, created_at, updated_at, dirty)
     VALUES (?, 'expense', ?, ?, ?, NULL, ?, ?, 'manual', ?, ?, ?, 1)`,
    [await importedTransactionId(key), amountMinor, EMI_CATEGORY_ID, emi.accountId, note, date, key, t, t],
  );
  return result.changes > 0;
}

export interface EmiCatchUp {
  /** Interest, fee and (for running EMIs) instalment entries recorded on the cards. */
  chargesAdded: number;
  /** EMIs whose last instalment has now been billed (each reported once). */
  completed: CardEmi[];
}

/**
 * Records the interest of every instalment billed up to today (and the
 * processing fee with the first; for a running EMI, the instalment's principal too), and reports EMIs that just finished. Safe to
 * call any number of times. `statementDayOf` gives each card's statement day.
 */
export async function processDueEmis(
  db: SQLiteDatabase,
  today: IsoDate,
  statementDayOf: (accountId: string) => number | null,
): Promise<EmiCatchUp> {
  const emis = await listEmis(db);
  let chargesAdded = 0;
  const completed: CardEmi[] = [];
  for (const emi of emis) {
    const day = statementDayOf(emi.accountId);
    if (!day) continue;
    const schedule = emiSchedule(emi, day);
    const billed = schedule.filter((row) => row.billDate <= today);
    // Processing fee: in 'first' mode the whole fee lands on the first bill; in 'spread' mode each bill gets its share.
    if (billed.length > 0 && emi.processingFeeMode === 'first') {
      if (await recordCharge(db, feeKey(emi.id), emi, emi.processingFeeMinor, billed[0].billDate, `${emi.name} EMI processing fee`)) {
        chargesAdded++;
      }
    }
    for (const row of billed) {
      const note = `${emi.name} EMI interest (${row.number}/${schedule.length})`;
      if (await recordCharge(db, interestKey(emi.id, row.number), emi, row.interestMinor, row.billDate, note)) chargesAdded++;
      if (emi.processingFeeMode === 'spread') {
        const feeThisMonth = feeForInstalment(emi, row.number);
        const feeNote = `${emi.name} EMI processing fee (${row.number}/${schedule.length})`;
        if (await recordCharge(db, spreadFeeKey(emi.id, row.number), emi, feeThisMonth, row.billDate, feeNote)) chargesAdded++;
      }
      // A running EMI is not in the card balance: each instalment joins it when billed, as on the statement.
      if (isRunningEmi(emi)) {
        const label = `${emi.name} EMI (${row.number}/${schedule.length})`;
        if (await recordCharge(db, principalKey(emi.id, row.number), emi, row.principalMinor, row.billDate, label)) chargesAdded++;
      }
    }
    if (billed.length === schedule.length && !emi.completedNotified) {
      await db.runAsync(`UPDATE card_emis SET completed_notified = 1, updated_at = ?, dirty = 1 WHERE id = ?`, [now(), emi.id]);
      completed.push(emi);
    }
  }
  if (chargesAdded > 0 || completed.length > 0) emitLocalChange();
  return { chargesAdded, completed };
}
