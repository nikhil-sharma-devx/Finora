import { parseStatementDate } from '../statement-date';

describe('parseStatementDate', () => {
  it.each([
    ['05/11/2026', '2026-11-05'],
    ['05-11-26', '2026-11-05'],
    ['5.11.2026', '2026-11-05'],
    ['05 Nov 2026', '2026-11-05'],
    ['05-Nov-26', '2026-11-05'],
    ['5 September, 2026', '2026-09-05'],
    ['05 Sept 2026', '2026-09-05'],
    ['Nov 05, 2026', '2026-11-05'],
    ['2026-11-05', '2026-11-05'],
    ['2026-11-05T10:15:00', '2026-11-05'],
    ['05/11/2026 10:23:45 AM', '2026-11-05'],
  ])('parses %s day-first', (input, expected) => {
    expect(parseStatementDate(input)).toBe(expected);
  });

  it('converts Excel serial dates', () => {
    expect(parseStatementDate(46331)).toBe('2026-11-05');
    expect(parseStatementDate('46331')).toBe('2026-11-05');
  });

  it.each(['', 'Opening Balance', '31/02/2026', '13/13/2026', 42, 'Total'])('rejects %p', (input) => {
    expect(parseStatementDate(input)).toBeNull();
  });
});
