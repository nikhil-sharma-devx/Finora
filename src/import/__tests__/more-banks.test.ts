/*
 * More bank layouts, to show the import is not tied to any one bank. Hand-written
 * fixtures mimicking each bank's export or PDF layout (made-up names and amounts).
 * Add an anonymised real sample here whenever a format breaks.
 */
import { parseCsv } from '../csv';
import { parseStatement } from '../parse-statement';
import { pdfItemsToTable, type PdfTextItem } from '../pdf/text-to-table';

const kinds = (csv: string) => parseStatement([parseCsv(csv)])?.lines.map((l) => [l.occurredOn, l.kind, l.amountMinor]);

describe('Excel / CSV exports from more banks', () => {
  it('PNB: Txn No. first, "Dr Amount" / "Cr Amount", balance with a Cr suffix', () => {
    expect(
      kinds(
        [
          'Txn No.,Txn Date,Description,Branch Name,Cheque No.,Dr Amount,Cr Amount,Balance,Remarks',
          'S12345,01/11/2026,UPI/DR/600000000011/GROCER/Payment,DELHI MAIN,,345.50,,"9,654.50 Cr.",',
          'S12346,02/11/2026,NEFT CR-SAMPLE CO-SALARY,DELHI MAIN,,,"40,000.00","49,654.50 Cr.",',
        ].join('\n'),
      ),
    ).toEqual([
      ['2026-11-01', 'expense', 34550],
      ['2026-11-02', 'income', 4000000],
    ]);
  });

  it('Bank of Baroda: upper-case headers with (DR)/(CR)/(INR) in brackets', () => {
    expect(
      kinds(
        [
          'TRAN DATE,VALUE DATE,NARRATION,CHQ.NO.,WITHDRAWAL(DR),DEPOSIT(CR),BALANCE(INR)',
          '03-11-2026,03-11-2026,UPI/600000000012/FUEL STATION,,"1,200.00",,"8,454.50"',
          '04-11-2026,04-11-2026,IMPS/REFUND/600000000013,,,150.00,"8,604.50"',
        ].join('\n'),
      ),
    ).toEqual([
      ['2026-11-03', 'expense', 120000],
      ['2026-11-04', 'income', 15000],
    ]);
  });

  it('Canara: description after the cheque number, a branch code column in between', () => {
    expect(
      kinds(
        [
          'Txn Date,Value Date,Cheque No.,Description,Branch Code,Debit,Credit,Balance',
          '05 Nov 2026,05 Nov 2026,,UPI/600000000014/PHARMACY,1234,99.00,,8505.50',
        ].join('\n'),
      ),
    ).toEqual([['2026-11-05', 'expense', 9900]]);
  });

  it('Union Bank: one amount column with (Dr)/(Cr) inside the cell', () => {
    expect(
      kinds(
        [
          'Tran Id,Tran Date,Remarks,Amount (Rs.),Balance (Rs.)',
          'S1,06/11/2026,UPI/600000000015/BOOKSHOP,500.00 (Dr),8005.50 (Cr)',
          'S2,07/11/2026,UPI/600000000016/FRIEND,250.00 (Cr),8255.50 (Cr)',
        ].join('\n'),
      ),
    ).toEqual([
      ['2026-11-06', 'expense', 50000],
      ['2026-11-07', 'income', 25000],
    ]);
  });
});

describe('statement summary blocks', () => {
  it('does not report the totals block under the transactions as unreadable rows', () => {
    const result = parseStatement([
      parseCsv(
        [
          'Date,Details,Ref No/Cheque No,Debit,Credit,Balance',
          '01-11-2026,UPI/DR/600000000041/SHOP,600000000041,20.00,,980.00',
          '02-11-2026,UPI/CR/600000000042/FRIEND,600000000042,,250.00,"1,230.00"',
          'Brought Forward (₹),Dr Count,Cr Count,Total Debits (₹),Total Credits (₹),Closing Balance (₹)',
          '"1,000.00CR",1,1,20.00,250.00,"1,230.00CR"',
        ].join('\n'),
      ),
    ]);
    expect(result?.lines).toHaveLength(2);
    expect(result?.skippedRows).toBe(0);
  });

  it('still reports a genuinely unreadable transaction row', () => {
    const result = parseStatement([
      parseCsv(['Date,Details,Debit,Credit,Balance', '01-11-2026,SHOP,20.00,,980.00', 'no date here,LOST ROW,35.00,,945.00'].join('\n')),
    ]);
    expect(result?.lines).toHaveLength(1);
    expect(result?.skippedRows).toBe(1);
  });
});

describe('Excel / CSV exports from other major banks', () => {
  const cases: [string, string[], [string, string, number][]][] = [
    [
      'IndusInd: Particulars, Withdrawal / Deposit, Bal',
      ['Date,Particulars,Chq./Ref. No,Withdrawal,Deposit,Bal', '08/11/2026,UPI/600000000031/CAB,,210.00,,5000.00', '09/11/2026,NEFT IN SAMPLE,,,1000.00,6000.00'],
      [['2026-11-08', 'expense', 21000], ['2026-11-09', 'income', 100000]],
    ],
    [
      'Yes Bank: Transaction Date, Value Date, Description, Withdrawals, Deposits, Running Balance',
      ['Transaction Date,Value Date,Description,Reference No,Withdrawals,Deposits,Running Balance', '10-Nov-2026,10-Nov-2026,UPI-600000000032-MOVIE,,450.00,,"5,550.00"'],
      [['2026-11-10', 'expense', 45000]],
    ],
    [
      'IDFC First: Transaction Date, Particulars, Debit, Credit, Balance with month names',
      ['Transaction Date,Value Date,Particulars,Cheque No.,Debit,Credit,Balance', '11 Nov 2026,11 Nov 2026,IMPS/600000000033/RENT,,"12,000.00",,"3,550.00"'],
      [['2026-11-11', 'expense', 1200000]],
    ],
    [
      'Bank of India: Txn Date, Description, Withdrawal(Dr), Deposit(Cr), Balance(Rs.)',
      ['Sl No,Txn Date,Description,Cheque No,Withdrawal (Dr),Deposit (Cr),Balance (Rs.)', '1,12-11-2026,UPI/600000000034/MILK,,60.00,,3490.00'],
      [['2026-11-12', 'expense', 6000]],
    ],
    [
      'Indian Bank: Date, Narration, Debit, Credit, Balance with dotted dates',
      ['Value Date,Post Date,Narration,Debit,Credit,Balance', '13.11.2026,13.11.2026,UPI/600000000035/BOOKS,320.00,,3170.00'],
      [['2026-11-13', 'expense', 32000]],
    ],
    [
      'Federal Bank: Tran Date, Particulars, Withdrawals, Deposits, Balance, DR/CR',
      ['Date,Value Date,Particulars,Tran Type,Cheque Details,Withdrawals,Deposits,Balance,DR/CR', '14-11-2026,14-11-2026,UPI IN/600000000036/FRIEND,TFR,,,500.00,3670.00,CR'],
      [['2026-11-14', 'income', 50000]],
    ],
    [
      'AU Small Finance: Transaction Date, Description, Debit, Credit, Balance',
      ['Transaction Date,Value Date,Description,Chq/Ref No,Debit,Credit,Balance', '15/11/2026,15/11/2026,UPI/600000000037/GYM,,999.00,,2671.00'],
      [['2026-11-15', 'expense', 99900]],
    ],
    [
      'Central Bank / IDBI: Txn Date, Description, Withdrawals, Deposits, Balance with Cr suffix',
      ['Txn Date,Description,Withdrawals,Deposits,Balance', '16/11/2026,ATM WDL 600000000038,"2,000.00",,671.00 Cr'],
      [['2026-11-16', 'expense', 200000]],
    ],
  ];
  it.each(cases)('%s', (_name, csv, expected) => {
    expect(kinds(csv.join('\n'))).toEqual(expected);
  });
});

describe('Credit card statements (purchases unmarked; payments and refunds marked or negative)', () => {
  const cases: [string, string[], [string, string, number][]][] = [
    [
      'HDFC Bank credit card: Date, Transaction Description, Amount with Cr for payments',
      ['Date,Transaction Description,Amount (in Rs.)', '02/11/2026,AMAZON PAY INDIA,"1,499.00"', '05/11/2026,PAYMENT RECEIVED - THANK YOU,"5,000.00 Cr"', '06/11/2026,SWIGGY BANGALORE,349.00'],
      [['2026-11-02', 'expense', 149900], ['2026-11-05', 'income', 500000], ['2026-11-06', 'expense', 34900]],
    ],
    [
      'ICICI credit card: Date, SerNo., Transaction Details, Reward Points, Intl.# amount, Amount (in`) with CR',
      ['Date,SerNo.,Transaction Details,Reward Points,Intl.# amount,Amount (in`)', '03/11/2026,11111,FLIPKART PAYMENTS,30,,"2,999.00"', '07/11/2026,11112,BBPS PAYMENT RECEIVED,0,,"3,000.00 CR"'],
      [['2026-11-03', 'expense', 299900], ['2026-11-07', 'income', 300000]],
    ],
    [
      'SBI Card: Date, Transaction Details, Amount with D / C after the amount',
      ['Date,Transaction Details,Amount (₹)', '04 Nov 2026,ZOMATO LTD,456.00 D', '09 Nov 2026,PAYMENT RECEIVED,"2,000.00 C"'],
      [['2026-11-04', 'expense', 45600], ['2026-11-09', 'income', 200000]],
    ],
    [
      'Axis Bank credit card: Date, Transaction Details, Merchant Category, Amount (Rs.) and a Debit/Credit column',
      ['Date,Transaction Details,Merchant Category,Amount (Rs.),Debit/Credit', '08/11/2026,UBER INDIA,TRAVEL,250.00,Debit', '10/11/2026,REFUND UBER INDIA,TRAVEL,250.00,Credit'],
      [['2026-11-08', 'expense', 25000], ['2026-11-10', 'income', 25000]],
    ],
    [
      'American Express: Date, Description, Amount with payments negative',
      ['Date,Description,Amount', '11/11/2026,BOOKMYSHOW MUMBAI,780.00', '12/11/2026,PAYMENT RECEIVED. THANK YOU,-780.00'],
      [['2026-11-11', 'expense', 78000], ['2026-11-12', 'income', 78000]],
    ],
    [
      'Kotak / IDFC First / OneCard: Transaction Date, Merchant, Amount with Cr',
      ['Transaction Date,Transaction Details,Amount', '13-11-2026,BIGBASKET,"1,120.50"', '14-11-2026,CASHBACK CREDIT,25.00 Cr'],
      [['2026-11-13', 'expense', 112050], ['2026-11-14', 'income', 2500]],
    ],
  ];
  it.each(cases)('%s', (_name, csv, expected) => {
    expect(kinds(csv.join('\n'))).toEqual(expected);
  });

  it('still reads a Paytm-style signed export the wallet way, not as a card', () => {
    expect(kinds(['Date,Transaction Details,Amount', '10/11/2026,Paid to Rapido,-89', '11/11/2026,Received from Rahul,"+1,500"'].join('\n'))).toEqual([
      ['2026-11-10', 'expense', 8900],
      ['2026-11-11', 'income', 150000],
    ]);
  });
});

/** Lays out PDF text items: each row is [y, [x, text][]] on page 1, 9-unit-high text. */
function pdf(rows: [number, [number, string][]][], page = 1): PdfTextItem[] {
  return rows.flatMap(([y, cells]) => cells.map(([x, text]) => ({ page, x, y, width: text.length * 4.2, height: 9, text })));
}

describe('PDF statements whose column titles are not real text', () => {
  it('SBI-like: narration wrapped above and below the date line; empty cells shown as "-"', () => {
    const items = pdf([
      [800, [[30, 'Account Statement'], [400, 'Date of Statement'], [480, '28-11-2026']]],
      [760, [[200, 'Statement From'], [280, '01-11-2026 to 28-11-2026']]],
      [720, [[514, 'Balance']]], // the only title that is real text
      // Transaction 1: type line above, details below.
      [698, [[138, 'WDL TFR']]],
      [690, [[27, '01/11/2026'], [82, '01/11/2026'], [138, 'UPI/DR/600000000021/Tea'], [304, '-'], [360, '20.00'], [446, '-'], [514, '980.00']]],
      [680, [[138, 'Stall/YESB/test@ybl']]],
      [670, [[138, 'SAMPLE TOWN']]],
      // Transaction 2 (a credit).
      [648, [[138, 'DEP TFR']]],
      [640, [[27, '02/11/2026'], [82, '02/11/2026'], [138, 'UPI/CR/600000000022/Friend'], [304, '-'], [366, '-'], [435, '250.00'], [512, '1,230.00']]],
      [630, [[138, 'SAMPLE TOWN']]],
      // Transaction 3.
      [608, [[138, 'WDL TFR']]],
      [600, [[27, '03/11/2026'], [82, '03/11/2026'], [138, 'UPI/DR/600000000023/Metro'], [304, '-'], [355, '150.00'], [446, '-'], [512, '1,080.00']]],
      [590, [[138, 'SAMPLE TOWN']]],
      // Totals block under the table: figures but no date.
      [540, [[138, 'Total Debits / Credits'], [360, '170.00'], [435, '250.00'], [512, '1,080.00']]],
      [40, [[21, 'Please do not share your OTP or PIN with anyone. Page 1 of 1']]],
    ]);
    const parsed = parseStatement([pdfItemsToTable(items)!]);
    expect(parsed?.skippedRows).toBe(0);
    expect(parsed?.lines.map((l) => [l.occurredOn, l.kind, l.amountMinor])).toEqual([
      ['2026-11-01', 'expense', 2000],
      ['2026-11-02', 'income', 25000],
      ['2026-11-03', 'expense', 15000],
    ]);
    // Wrapped lines go with their own transaction; page titles and footers are left out.
    expect(parsed?.lines[0].description).toBe('WDL TFR UPI/DR/600000000021/Tea Stall/YESB/test@ybl SAMPLE TOWN');
    expect(parsed?.lines[1].description).toBe('DEP TFR UPI/CR/600000000022/Friend SAMPLE TOWN');
    expect(parsed?.lines.map((l) => l.description).join(' ')).not.toMatch(/Statement|OTP|Page/);
  });

  it('credit column before debit (some banks print Deposits first): told apart by the balance', () => {
    // Columns: Date | Particulars | Deposit | Withdrawal | Balance — no title text at all.
    const items = pdf([
      [700, [[30, '01-11-2026'], [110, 'OPENING CREDIT FROM EMPLOYER'], [330, '5,000.00'], [440, '-'], [520, '15,000.00']]],
      [680, [[30, '02-11-2026'], [110, 'ATM CASH WITHDRAWAL'], [330, '-'], [440, '2,000.00'], [520, '13,000.00']]],
      [660, [[30, '03-11-2026'], [110, 'POS RESTAURANT'], [330, '-'], [445, '650.00'], [520, '12,350.00']]],
      [640, [[30, '04-11-2026'], [110, 'INTEREST CREDIT'], [338, '50.00'], [440, '-'], [520, '12,400.00']]],
    ]);
    const lines = parseStatement([pdfItemsToTable(items)!])?.lines;
    expect(lines?.map((l) => [l.kind, l.amountMinor])).toEqual([
      ['income', 500000],
      ['expense', 200000],
      ['expense', 65000],
      ['income', 5000],
    ]);
  });

  it('one amount column with Dr / Cr marks and a Cr balance', () => {
    const items = pdf([
      [700, [[30, '05/11/2026'], [110, 'UPI SHOP ONE'], [380, '120.00 Dr'], [500, '880.00 Cr']]],
      [680, [[30, '06/11/2026'], [110, 'UPI REFUND'], [384, '80.00 Cr'], [500, '960.00 Cr']]],
      [660, [[30, '07/11/2026'], [110, 'UPI SHOP TWO'], [380, '200.00 Dr'], [500, '760.00 Cr']]],
    ]);
    const lines = parseStatement([pdfItemsToTable(items)!])?.lines;
    expect(lines?.map((l) => [l.kind, l.amountMinor])).toEqual([
      ['expense', 12000],
      ['income', 8000],
      ['expense', 20000],
    ]);
  });
});
