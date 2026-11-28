import type { IsoDate } from '@/domain/dates';
import type { TxKind } from '@/domain/types';

/** A sheet as rows of cells. Cells are strings, except Excel numbers and dates, which stay numbers. */
export type Table = (string | number)[][];

export interface StatementLine {
  occurredOn: IsoDate;
  kind: TxKind;
  /** Always positive. */
  amountMinor: number;
  description: string;
  /** UPI/UTR/cheque reference when the statement provides one. */
  reference: string | null;
  /** Stable identity of this line, used to skip lines that were already imported. */
  dedupeKey: string;
}

export interface ParseResult {
  parserId: string;
  lines: StatementLine[];
  /** Data rows that looked like transactions but could not be read. */
  skippedRows: number;
}

/**
 * A strategy for turning a table into statement lines. The built-in tabular
 * parser covers most bank exports; an AI fallback can be added as another
 * parser without changing the import screen.
 */
export interface StatementParser {
  id: string;
  /** Returns null when this parser does not recognise the table. */
  parse(table: Table): ParseResult | null;
}
