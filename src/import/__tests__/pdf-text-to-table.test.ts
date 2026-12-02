import { pdfItemsToTable, type PdfTextItem } from '../pdf/text-to-table';
import { tabularParser } from '../tabular-parser';

/*
 * Synthetic PDF text positions modelled on an HDFC-style statement: amounts are
 * right-aligned under their headers, a narration wraps to a second line, and the
 * header repeats on page 2. pdf.js reports y growing upwards.
 */
const item = (page: number, x: number, y: number, text: string, width = text.length * 5): PdfTextItem => ({ page, x, y, width, height: 8, text });

const header = (page: number): PdfTextItem[] => [
  item(page, 40, 700, 'Date', 25),
  item(page, 100, 700, 'Narration', 50),
  item(page, 300, 700, 'Chq./Ref.No.', 60),
  item(page, 380, 700, 'Value Dt', 40),
  item(page, 430, 700, 'Withdrawal Amt.', 70),
  item(page, 510, 700, 'Deposit Amt.', 60),
  item(page, 580, 700, 'Closing Balance', 70),
];

const statement: PdfTextItem[] = [
  item(1, 40, 760, 'HDFC BANK Ltd. Statement of account'),
  item(1, 40, 745, 'Account No: XXXXXXXX1234'),
  ...header(1),
  item(1, 40, 685, '01/11/26', 38),
  item(1, 100, 685, 'UPI-SWIGGY-swiggy@icici-', 150),
  item(1, 300, 685, '0000412345678901', 70),
  item(1, 380, 685, '01/11/26', 38),
  item(1, 470, 685, '450.00', 30), // right edge 500 = Withdrawal's right edge
  item(1, 605, 685, '10,550.00', 45),
  item(1, 100, 676, 'ICIC0001-Order', 70), // narration wraps
  item(1, 40, 660, '02/11/26', 38),
  item(1, 100, 660, 'SALARY NOV 2026', 75),
  item(1, 177, 660, 'ACME', 22), // same cell, split by pdf.js
  item(1, 380, 660, '02/11/26', 38),
  item(1, 525, 660, '85,000.00', 45), // right edge 570 = Deposit's right edge
  item(1, 605, 660, '95,550.00', 45),
  item(1, 40, 80, 'Page 1 of 2'),
  ...header(2),
  item(2, 40, 685, '03/11/26', 38),
  item(2, 100, 685, 'ATM CASH WDL MG ROAD', 100),
  item(2, 380, 685, '03/11/26', 38),
  item(2, 465, 685, '2,000.00', 35),
  item(2, 605, 685, '93,550.00', 45),
];

describe('pdfItemsToTable', () => {
  const table = pdfItemsToTable(statement)!;

  it('finds the header and puts right-aligned amounts in the right columns', () => {
    expect(table[0]).toEqual(['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance']);
    expect(table[1]).toEqual([
      '01/11/26',
      'UPI-SWIGGY-swiggy@icici- ICIC0001-Order',
      '0000412345678901',
      '01/11/26',
      '450.00',
      '',
      '10,550.00',
    ]);
    expect(table[2][1]).toBe('SALARY NOV 2026 ACME');
    expect(table[2][5]).toBe('85,000.00');
  });

  it('drops the repeated page header and footer text, and continues across pages', () => {
    expect(table).toHaveLength(4); // header + 3 transactions
    expect(table[3][1]).toBe('ATM CASH WDL MG ROAD');
  });

  it('produces a table the statement parser reads correctly', () => {
    const result = tabularParser.parse(table)!;
    expect(result.lines.map((l) => [l.occurredOn, l.kind, l.amountMinor])).toEqual([
      ['2026-11-01', 'expense', 45000],
      ['2026-11-02', 'income', 8500000],
      ['2026-11-03', 'expense', 200000],
    ]);
  });

  it('returns null when there is no transaction table', () => {
    expect(pdfItemsToTable([item(1, 40, 700, 'Dear customer, thank you for banking with us')])).toBeNull();
  });
});
