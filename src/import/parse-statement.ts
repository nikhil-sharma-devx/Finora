import { tabularParser } from './tabular-parser';
import type { ParseResult, StatementParser, Table } from './types';

/**
 * Parsers are tried in order. The on-device tabular parser handles the
 * standard exports from SBI, HDFC, ICICI, Axis, Kotak and Paytm. The Gemini
 * fallback for unknown layouts (Phase 2) will be added at the end of this list.
 */
const PARSERS: readonly StatementParser[] = [tabularParser];

/** Returns the best parse across all sheets, or null if no parser recognised the file. */
export function parseStatement(tables: readonly Table[]): ParseResult | null {
  let best: ParseResult | null = null;
  for (const table of tables) {
    for (const parser of PARSERS) {
      const result = parser.parse(table);
      if (result && (!best || result.lines.length > best.lines.length)) best = result;
    }
  }
  return best;
}
