/**
 * Text items extracted by the real pdf.js (3.11.174, the version the app ships) from a generated,
 * password-protected HDFC-style statement: two pages, a wrapped narration, right-aligned amounts,
 * a repeated header, a page footer and an end-of-statement line. Regenerate with the PDF fixture
 * script if the extraction code changes.
 */
import items from './fixtures/hdfc-statement.pdf-items.json';
import { parseStatement } from '../parse-statement';
import { pdfItemsToTable, type PdfTextItem } from '../pdf/text-to-table';

describe('real pdf.js output', () => {
  const table = pdfItemsToTable(items as PdfTextItem[]);

  it('rebuilds every transaction row', () => {
    expect(table).not.toBeNull();
    expect(table!.slice(1).map((r) => r[0])).toEqual(['01/11/26', '02/11/26', '03/11/26', '04/11/26', '05/11/26']);
    expect(table![1][1]).toBe('UPI-SWIGGY-swiggy@icici- ICIC0001-Order 98765');
  });

  it('reads amounts and directions correctly', () => {
    const result = parseStatement([table!])!;
    expect(result.skippedRows).toBe(0);
    expect(result.lines.map((l) => [l.occurredOn, l.kind, l.amountMinor])).toEqual([
      ['2026-11-01', 'expense', 45000],
      ['2026-11-02', 'income', 8500000],
      ['2026-11-03', 'expense', 1200000],
      ['2026-11-04', 'expense', 200000],
      ['2026-11-05', 'income', 79900],
    ]);
  });
});
