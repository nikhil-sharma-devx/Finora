import { maskSample, toColumnMapping } from '../ai-mapping';
import { parseWithMapping } from '../tabular-parser';

const statement = [
  ['Account Statement for 50100123456789'],
  ['Sr', 'Posting Dt', 'Txn Info', 'Instrument', 'Amount (Rs)', 'Type', 'Running Bal'],
  ['1', '03/11/2026', 'UPI/412345678901/SWIGGY/rahul.k@okicici', '412345678901', '450.00', 'D', '10000.00'],
  ['2', '04/11/2026', 'NEFT SALARY', '', '85000.00', 'C', '95000.00'],
];

describe('maskSample', () => {
  it('hides account numbers, references and UPI handles but keeps dates and amounts', () => {
    const masked = maskSample(statement);
    expect(masked[0][0]).toBe('Account Statement for XXXXXXXXXXXXXX');
    expect(masked[2]).toEqual(['1', '03/11/2026', 'UPI/XXXXXXXXXXXX/SWIGGY/xxx@okicici', 'XXXXXXXXXXXX', '450.00', 'D', '10000.00']);
    expect(masked[3][4]).toBe('85000.00');
  });

  it('keeps row positions and sends at most 25 rows', () => {
    const big = Array.from({ length: 100 }, (_, i) => [`row ${i}`]);
    const masked = maskSample(big);
    expect(masked).toHaveLength(25);
    expect(masked[24][0]).toBe('row 24');
  });
});

describe('toColumnMapping', () => {
  const sample = maskSample(statement);
  const answer = {
    found: true,
    headerRowIndex: 1,
    date: 1,
    description: 2,
    debit: null,
    credit: null,
    amount: 4,
    drcr: 5,
    reference: 3,
    dateOrder: 'DMY',
  };

  it('accepts a valid answer, and the on-device parser then reads every row', () => {
    const mapping = toColumnMapping(answer, sample);
    expect(mapping).not.toBeNull();
    const result = parseWithMapping(statement, mapping!, 'ai');
    expect(result.lines.map((l) => [l.occurredOn, l.kind, l.amountMinor])).toEqual([
      ['2026-11-03', 'expense', 45000],
      ['2026-11-04', 'income', 8500000],
    ]);
  });

  it.each([
    ['not found', { ...answer, found: false }],
    ['header row outside the sample', { ...answer, headerRowIndex: 99 }],
    ['column outside the table', { ...answer, amount: 12 }],
    ['two fields on one column', { ...answer, description: 1 }],
    ['no amount column', { ...answer, amount: null, drcr: null }],
    ['non-integer index', { ...answer, date: 1.5 }],
    ['not an object', 'oops'],
  ])('rejects %s', (_, bad) => {
    expect(toColumnMapping(bad, sample)).toBeNull();
  });

  it('honours a month-first date order', () => {
    const mapping = toColumnMapping({ ...answer, dateOrder: 'MDY' }, sample)!;
    expect(parseWithMapping(statement, mapping, 'ai').lines[0].occurredOn).toBe('2026-03-11');
  });
});
