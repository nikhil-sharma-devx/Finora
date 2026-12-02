import type { DateOrder } from './statement-date';
import type { ColumnMap, ColumnMapping } from './tabular-parser';
import { isUsableMapping } from './tabular-parser';
import type { Table } from './types';

/** Must match the limits in supabase/functions/map-statement. */
export const AI_SAMPLE_ROWS = 25;
const MAX_COLUMNS = 40;
const MAX_CELL_LENGTH = 200;

/**
 * Prepares the sample sent to the AI: the first rows only, with long digit
 * runs (account, card, UPI reference numbers) replaced by X and the user part
 * of UPI IDs / emails hidden. Row positions are kept, because the AI answers
 * with row and column indexes into this exact sample.
 */
export function maskSample(table: Table): string[][] {
  return table.slice(0, AI_SAMPLE_ROWS).map((row) =>
    row.slice(0, MAX_COLUMNS).map((cell) =>
      String(cell ?? '')
        .replace(/[\w.+-]+@([a-z][\w-]*)/gi, 'xxx@$1')
        .replace(/\d{6,}/g, (digits) => 'X'.repeat(digits.length))
        .slice(0, MAX_CELL_LENGTH),
    ),
  );
}

/** Picks the sheet most likely to hold the transactions: the one with the most rows. */
export function largestTable(tables: readonly Table[]): Table | null {
  return tables.reduce<Table | null>((best, t) => (!best || t.length > best.length ? t : best), null);
}

const FIELDS = ['date', 'description', 'debit', 'credit', 'amount', 'drcr', 'reference'] as const;
const DATE_ORDERS: readonly DateOrder[] = ['DMY', 'MDY', 'YMD'];

/** Validates the AI's answer against the sample. Returns null unless it describes a usable table. */
export function toColumnMapping(raw: unknown, sample: readonly (readonly string[])[]): ColumnMapping | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const answer = raw as Record<string, unknown>;
  if (answer.found !== true) return null;

  const headerRowIndex = answer.headerRowIndex;
  if (!Number.isInteger(headerRowIndex) || (headerRowIndex as number) < 0 || (headerRowIndex as number) >= sample.length) {
    return null;
  }

  const width = Math.max(...sample.map((row) => row.length));
  const columns: ColumnMap = {};
  const used = new Set<number>();
  for (const field of FIELDS) {
    const index = answer[field];
    if (index === null || index === undefined) continue;
    if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= width || used.has(index as number)) {
      return null;
    }
    columns[field] = index as number;
    used.add(index as number);
  }

  const dateOrder = DATE_ORDERS.includes(answer.dateOrder as DateOrder) ? (answer.dateOrder as DateOrder) : 'DMY';
  const mapping: ColumnMapping = { headerRowIndex: headerRowIndex as number, columns, dateOrder };
  return isUsableMapping(mapping) ? mapping : null;
}
