import { parseAmountToMinor } from '@/domain/money';
import type { TxKind } from '@/domain/types';

import { parseStatementDate, type DateOrder } from './statement-date';
import type { ParseResult, StatementLine, StatementParser, Table } from './types';

type Role = 'balance' | 'drcr' | 'debit' | 'credit' | 'date' | 'description' | 'reference' | 'amount';

interface RoleRule {
  role: Role;
  /** Higher-scoring patterns win when several columns could fill the role. */
  patterns: readonly { re: RegExp; score: number }[];
}

/**
 * Header patterns, claimed in this order. "Balance" goes first so that a
 * column like "Balance Amt" is never mistaken for the transaction amount, and
 * "Dr/Cr" goes before "Debit" for the same reason.
 */
const ROLE_RULES: readonly RoleRule[] = [
  { role: 'balance', patterns: [{ re: /\bbalance\b|^bal$/, score: 1 }] },
  {
    role: 'drcr',
    patterns: [
      { re: /^(dr|cr) ?\/ ?(cr|dr)$/, score: 3 },
      { re: /^debit ?\/ ?credit$/, score: 3 },
      { re: /^(txn |transaction )?type$/, score: 2 },
      { re: /indicator/, score: 1 },
    ],
  },
  {
    role: 'debit',
    patterns: [
      { re: /\b(withdrawals?|debits?|dr amount|amount debited|paid out|money out)\b/, score: 1 },
      { re: /^dr$/, score: 1 },
    ],
  },
  {
    role: 'credit',
    patterns: [
      { re: /\b(deposits?|credits?|cr amount|amount credited|paid in|money in)\b/, score: 1 },
      { re: /^cr$/, score: 1 },
    ],
  },
  {
    role: 'date',
    patterns: [
      { re: /\b(txn|tran|transaction|posting) ?(date|dt)\b/, score: 3 },
      { re: /^date\b/, score: 2 },
      { re: /\bdate\b/, score: 1 },
      { re: /\bvalue ?(date|dt)\b/, score: 0 },
    ],
  },
  {
    role: 'description',
    patterns: [
      { re: /^(narration|description|particulars|transaction details|transaction description)$/, score: 3 },
      { re: /\b(narration|description|particulars)\b/, score: 2 },
      { re: /\bdetails\b/, score: 1 },
      { re: /\bremarks\b/, score: 0 },
    ],
  },
  {
    role: 'reference',
    patterns: [
      { re: /\b(upi ref|utr)\b/, score: 3 },
      { re: /\b(ref|reference|cheque)\b|chq/, score: 2 },
      { re: /\b(transaction|txn) ?id\b/, score: 1 },
    ],
  },
  // Card statements may add a foreign-currency amount or reward points next to the rupee amount.
  { role: 'amount', patterns: [{ re: /^(?!.*\b(intl|international|foreign|forex|fcy|points?)\b).*\b(amount|amt)\b/, score: 1 }] },
];

const HEADER_SCAN_ROWS = 60;

function normalizeHeader(cell: string | number): string {
  return String(cell)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[.:_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type ColumnMap = Partial<Record<Role, number>>;

function mapColumns(headerRow: readonly (string | number)[]): ColumnMap {
  const headers = headerRow.map(normalizeHeader);
  const taken = new Set<number>();
  const map: ColumnMap = {};

  for (const rule of ROLE_RULES) {
    let bestIndex = -1;
    let bestScore = -1;
    headers.forEach((header, index) => {
      if (header === '' || taken.has(index)) return;
      for (const { re, score } of rule.patterns) {
        if (re.test(header) && score > bestScore) {
          bestIndex = index;
          bestScore = score;
        }
      }
    });
    if (bestIndex >= 0) {
      map[rule.role] = bestIndex;
      taken.add(bestIndex);
    }
  }
  return map;
}

function isUsableHeader(map: ColumnMap): boolean {
  const hasAmount = map.debit !== undefined || map.credit !== undefined || map.amount !== undefined;
  return map.date !== undefined && hasAmount;
}

function cellText(row: readonly (string | number)[], index: number | undefined): string {
  if (index === undefined) return '';
  const value = row[index];
  return value === undefined || value === null ? '' : String(value).trim();
}

const DR_SUFFIX = /\s*\(?\b(dr|d|debit)\.?\)?$/i;
const CR_SUFFIX = /\s*\(?\b(cr|c|credit)\.?\)?$/i;

function kindFromIndicator(text: string): TxKind | null {
  const t = text.trim().toLowerCase();
  if (/^(dr|d|debit|debited|withdrawal|paid|sent)\b/.test(t)) return 'expense';
  if (/^(cr|c|credit|credited|deposit|received)\b/.test(t)) return 'income';
  return null;
}

/**
 * How a lone Amount column (no Debit/Credit columns, no Dr/Cr column) shows
 * direction, decided once per file:
 * - 'signed': wallet/UPI exports (e.g. Paytm) mark both ways, "-89" paid and "+1,500" received;
 * - 'card': credit card statements leave purchases unmarked and tag payments and refunds
 *   with "Cr" (or show them negative, e.g. Amex), and have no balance column;
 * - 'marked': every amount carries a sign or Dr/Cr; unmarked ones are unreadable.
 */
type AmountConvention = 'signed' | 'card' | 'marked';

function amountConvention(table: Table, mapping: ColumnMapping): AmountConvention {
  const map = mapping.columns;
  if (map.amount === undefined || map.debit !== undefined || map.credit !== undefined || map.drcr !== undefined) return 'marked';
  const texts = table
    .slice(mapping.headerRowIndex + 1)
    .map((row) => row[map.amount!])
    .filter((v) => v !== undefined && v !== '')
    .map((v) => String(v).trim());
  if (texts.some((t) => /^\+/.test(t))) return 'signed';
  if (map.balance !== undefined) return 'marked';
  const isUnmarkedPositive = (t: string) => !DR_SUFFIX.test(t) && !CR_SUFFIX.test(t) && /^[₹\s]*\d/.test(t.replace(/^(rs\.?|inr)\s*/i, ''));
  const rows = table.slice(mapping.headerRowIndex + 1).filter((row) => String(row[map.amount!] ?? '').trim() !== '');
  const unmarkedPositive = texts.some(isUnmarkedPositive);
  // Card evidence: payments marked Cr while purchases are bare (most issuers), or negative rows that are
  // clearly payments or refunds (e.g. Amex). Without it, a bare amount stays unreadable rather than guessed.
  const creditsMarked = texts.some((t) => CR_SUFFIX.test(t));
  const negativePayments = rows.some(
    (row) => /^-|^\(/.test(String(row[map.amount!]).trim()) && /payment|thank you|refund|cashback|reversal|credit/i.test(cellText(row, map.description)),
  );
  return unmarkedPositive && (creditsMarked || negativePayments) ? 'card' : 'marked';
}

function readAmount(
  row: readonly (string | number)[],
  map: ColumnMap,
  convention: AmountConvention = 'marked',
): { kind: TxKind; amountMinor: number } | null | 'unreadable' {
  const debit = map.debit === undefined ? null : parseAmountToMinor(row[map.debit] ?? '');
  const credit = map.credit === undefined ? null : parseAmountToMinor(row[map.credit] ?? '');
  if (debit) return { kind: 'expense', amountMinor: Math.abs(debit) };
  if (credit) return { kind: 'income', amountMinor: Math.abs(credit) };

  if (map.amount === undefined) return null;
  const raw = row[map.amount];
  if (raw === undefined || raw === '') return null;

  let text = String(raw).trim();
  let kind: TxKind | null = null;
  if (DR_SUFFIX.test(text)) {
    kind = 'expense';
    text = text.replace(DR_SUFFIX, '');
  } else if (CR_SUFFIX.test(text)) {
    kind = 'income';
    text = text.replace(CR_SUFFIX, '');
  }

  const amount = parseAmountToMinor(typeof raw === 'number' ? raw : text);
  if (amount === null) return 'unreadable';
  if (amount === 0) return null;

  kind ??= kindFromIndicator(cellText(row, map.drcr));
  if (kind === null) {
    if (convention === 'card') kind = amount < 0 ? 'income' : 'expense';
    else if (amount < 0) kind = 'expense';
    else if (/^\+/.test(text)) kind = 'income';
  }
  // Without a sign or a Dr/Cr marker we cannot tell money in from money out.
  if (kind === null) return 'unreadable';
  return { kind, amountMinor: Math.abs(amount) };
}

const EMPTY_REFERENCE = /^[-0\s]*$/;

/** Statement summary lines: totals, opening / closing balance, brought / carried forward. */
const SUMMARY_ROW = /\b(total|totals|grand total|opening balance|closing balance|balance (b|c)\/f|brought forward|carried forward|b\/f|c\/f|dr count|cr count)\b/i;

function isSummaryRow(row: readonly (string | number)[]): boolean {
  return row.some((cell) => typeof cell === 'string' && SUMMARY_ROW.test(cell));
}

function readReference(row: readonly (string | number)[], map: ColumnMap, description: string): string | null {
  const fromColumn = cellText(row, map.reference);
  if (fromColumn && !EMPTY_REFERENCE.test(fromColumn)) return fromColumn.replace(/^'/, '');
  // UPI narrations embed the 12-digit RRN, e.g. "UPI/DR/412345678901/SWIGGY/...".
  return /\b\d{12}\b/.exec(description)?.[0] ?? null;
}

function normalizeForKey(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Where each field lives in a table: from header detection, or from the AI fallback. */
export interface ColumnMapping {
  headerRowIndex: number;
  columns: ColumnMap;
  dateOrder: DateOrder;
}

export function detectMapping(table: Table): ColumnMapping | null {
  const scanLimit = Math.min(table.length, HEADER_SCAN_ROWS);
  for (let i = 0; i < scanLimit; i++) {
    const columns = mapColumns(table[i]);
    if (isUsableHeader(columns)) return { headerRowIndex: i, columns, dateOrder: 'DMY' };
  }
  return null;
}

export function isUsableMapping(mapping: ColumnMapping): boolean {
  return isUsableHeader(mapping.columns);
}

export const tabularParser: StatementParser = {
  id: 'tabular',
  parse(table: Table): ParseResult | null {
    const mapping = detectMapping(table);
    return mapping ? parseWithMapping(table, mapping, 'tabular') : null;
  },
};

export function parseWithMapping(table: Table, mapping: ColumnMapping, parserId: string): ParseResult {
  const map = mapping.columns;
  const lines: StatementLine[] = [];
  const keyCounts = new Map<string, number>();
  let skippedRows = 0;
  let inSummary = false;
  const convention = amountConvention(table, mapping);

  for (const row of table.slice(mapping.headerRowIndex + 1)) {
    if (row.every((cell) => String(cell ?? '').trim() === '')) continue;

    const amount = readAmount(row, map, convention);
    const occurredOn = parseStatementDate(row[map.date!], mapping.dateOrder);

    if (occurredOn === null || amount === 'unreadable') {
      // Opening-balance and footer rows have no date and no amount; only count rows that had money in them.
      // Totals / opening / closing balance lines (and the undated figures under such a heading) are a
      // summary, not transactions Finora failed to read.
      if (occurredOn === null && isSummaryRow(row)) inSummary = true;
      else if (amount !== null && !(occurredOn === null && inSummary)) skippedRows++;
      continue;
    }
    if (amount === null) continue;

    const description = cellText(row, map.description);
    const reference = readReference(row, map, description);

    const baseKey = [occurredOn, amount.kind, amount.amountMinor, reference ?? normalizeForKey(description)].join('|');
    const occurrence = (keyCounts.get(baseKey) ?? 0) + 1;
    keyCounts.set(baseKey, occurrence);

    lines.push({
      occurredOn,
      kind: amount.kind,
      amountMinor: amount.amountMinor,
      description,
      reference,
      dedupeKey: occurrence === 1 ? baseKey : `${baseKey}#${occurrence}`,
    });
  }

  return { parserId, lines, skippedRows };
}
