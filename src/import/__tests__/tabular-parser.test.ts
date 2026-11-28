import { suggestCategoryId } from '@/domain/categories';

import { parseCsv } from '../csv';
import { parseStatement } from '../parse-statement';
import { tabularParser } from '../tabular-parser';

/*
 * The fixtures mimic the column layouts of each bank's statement export.
 * They are hand-written, not real statements; add anonymised real samples
 * here whenever a format breaks.
 */

describe('tabularParser', () => {
  it('reads an HDFC-style export with separate withdrawal and deposit columns', () => {
    const table = parseCsv(
      [
        'HDFC BANK Ltd.,,,,,,',
        'Statement of account,,,,,,',
        'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
        '01/11/26,UPI-SWIGGY-swiggy@icici-ICIC0001-412345678901-Order,0000412345678901,01/11/26,450.00,,10550.00',
        '02/11/26,SALARY NOV 2026 ACME PVT LTD,,02/11/26,,"85,000.00","95,550.00"',
        ',,,,,,',
        'STATEMENT SUMMARY :-,,,,,,',
      ].join('\n'),
    );

    const result = tabularParser.parse(table);
    expect(result?.skippedRows).toBe(0);
    expect(result?.lines).toEqual([
      expect.objectContaining({
        occurredOn: '2026-11-01',
        kind: 'expense',
        amountMinor: 45000,
        reference: '0000412345678901',
      }),
      expect.objectContaining({
        occurredOn: '2026-11-02',
        kind: 'income',
        amountMinor: 8500000,
        description: 'SALARY NOV 2026 ACME PVT LTD',
        reference: null,
      }),
    ]);
  });

  it('reads an SBI-style export and prefers Txn Date over Value Date', () => {
    const table = parseCsv(
      [
        'Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance',
        '3 Nov 2026\t4 Nov 2026\tTO TRANSFER-UPI/DR/412300001111/ZOMATO/YESB/zomato@ybl/Pay\tTRANSFER TO 1234\t320.00\t \t9,680.00',
      ].join('\n'),
    );
    const [line] = tabularParser.parse(table)!.lines;
    expect(line).toMatchObject({ occurredOn: '2026-11-03', kind: 'expense', amountMinor: 32000 });
  });

  it('reads an ICICI-style export with "(INR )" headers and Transaction Remarks', () => {
    const table = parseCsv(
      [
        'S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )',
        '1,05/11/2026,04/11/2026,-,UPI/412355556666/Amazon Pay/amazon@apl/ICICI,"1,299.00",0.00,"8,381.00"',
      ].join('\n'),
    );
    const [line] = tabularParser.parse(table)!.lines;
    expect(line).toMatchObject({ occurredOn: '2026-11-04', kind: 'expense', amountMinor: 129900, reference: '412355556666' });
  });

  it('reads an Axis-style export with bare DR / CR / BAL headers', () => {
    const table = parseCsv(
      [
        'Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL',
        '06-11-2026,,UPI/P2M/412377778888/BLINKIT/Payment,612.40,,7768.60,1234',
        '07-11-2026,,NEFT/REFUND FROM MYNTRA,,799.00,8567.60,1234',
      ].join('\n'),
    );
    const lines = tabularParser.parse(table)!.lines;
    expect(lines.map((l) => [l.kind, l.amountMinor])).toEqual([
      ['expense', 61240],
      ['income', 79900],
    ]);
  });

  it('reads a Kotak-style export with a single Amount column and a Dr/Cr column', () => {
    const table = parseCsv(
      [
        'Sl. No.,Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance,Dr / Cr',
        '1,08-11-2026,UPI/UBER INDIA/412399990000,UPI-412399990000,245.00,DR,"7,522.60",CR',
        '2,09-11-2026,INT.PD:01-08-2026 TO 31-10-2026,,"1,020.00",CR,"8,542.60",CR',
      ].join('\n'),
    );
    const lines = tabularParser.parse(table)!.lines;
    expect(lines.map((l) => [l.occurredOn, l.kind, l.amountMinor])).toEqual([
      ['2026-11-08', 'expense', 24500],
      ['2026-11-09', 'income', 102000],
    ]);
  });

  it('reads a Paytm-style export with signed amounts', () => {
    const table = parseCsv(
      [
        'Date,Time,Transaction Details,Other Transaction Details (UPI ID or A/c No),Your Account,Amount,UPI Ref No.,Order ID,Remarks,Tags,Comment',
        '10/11/2026,10:15:22,Paid to Rapido,rapido@ybl,HDFC Bank - 1234,-89,412311112222,,,#Travel,',
        '11/11/2026,18:02:10,Received from Rahul,rahul@okaxis,HDFC Bank - 1234,"+1,500",412333334444,,,,',
      ].join('\n'),
    );
    const lines = tabularParser.parse(table)!.lines;
    expect(lines).toEqual([
      expect.objectContaining({ kind: 'expense', amountMinor: 8900, description: 'Paid to Rapido', reference: '412311112222' }),
      expect.objectContaining({ kind: 'income', amountMinor: 150000, reference: '412333334444' }),
    ]);
  });

  it('reads amounts with a Dr/Cr suffix inside the cell', () => {
    const table = [
      ['Date', 'Particulars', 'Amount'],
      ['12/11/2026', 'ATM WDL', '2,000.00 Dr'],
      ['13/11/2026', 'IMPS IN', '500.00 Cr'],
    ];
    const lines = tabularParser.parse(table)!.lines;
    expect(lines.map((l) => l.kind)).toEqual(['expense', 'income']);
  });

  it('keeps Excel numbers and serial dates', () => {
    const table = [
      ['Date', 'Narration', 'Debit', 'Credit'],
      [46331, 'Cash', 1500.5, ''],
    ];
    expect(tabularParser.parse(table)!.lines[0]).toMatchObject({ occurredOn: '2026-11-05', amountMinor: 150050 });
  });

  it('skips rows it cannot read instead of guessing the direction', () => {
    const table = [
      ['Date', 'Narration', 'Amount'],
      ['12/11/2026', 'No sign or Dr/Cr', '100.00'],
      ['not a date', 'x', '-50'],
      ['13/11/2026', 'ok', '-50'],
    ];
    const result = tabularParser.parse(table)!;
    expect(result.lines).toHaveLength(1);
    expect(result.skippedRows).toBe(2);
  });

  it('gives identical same-day lines distinct but stable dedupe keys', () => {
    const table = [
      ['Date', 'Narration', 'Debit', 'Credit'],
      ['12/11/2026', 'TEA STALL', '10', ''],
      ['12/11/2026', 'TEA STALL', '10', ''],
    ];
    const first = tabularParser.parse(table)!.lines.map((l) => l.dedupeKey);
    const second = tabularParser.parse(table)!.lines.map((l) => l.dedupeKey);
    expect(new Set(first).size).toBe(2);
    expect(second).toEqual(first);
  });

  it('returns null when no header row is found', () => {
    expect(tabularParser.parse([['hello', 'world'], ['1', '2']])).toBeNull();
  });
});

describe('parseStatement', () => {
  it('picks the sheet with the most transactions', () => {
    const cover = [['Account summary'], ['Name', 'XYZ']];
    const data = [
      ['Date', 'Narration', 'Debit', 'Credit'],
      ['12/11/2026', 'A', '10', ''],
    ];
    expect(parseStatement([cover, data])?.lines).toHaveLength(1);
    expect(parseStatement([cover])).toBeNull();
  });
});

describe('suggestCategoryId', () => {
  it.each([
    ['UPI-SWIGGY-swiggy@icici-412345678901', 'expense', 'cat_food'],
    ['UPI/P2M/412377778888/BLINKIT/Payment', 'expense', 'cat_groceries'],
    ['UPI/UBER INDIA/412399990000', 'expense', 'cat_transport'],
    ['SALARY NOV 2026 ACME PVT LTD', 'income', 'cat_salary'],
    ['INT.PD:01-08-2026 TO 31-10-2026', 'income', 'cat_interest'],
    ['NEFT/REFUND FROM MYNTRA', 'income', 'cat_refund'],
    ['Paid to Ramesh', 'expense', 'cat_other_expense'],
  ] as const)('%s -> %s', (description, kind, expected) => {
    expect(suggestCategoryId(description, kind)).toBe(expected);
  });
});
