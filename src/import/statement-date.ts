import { makeIsoDate, MONTH_NAMES, type IsoDate } from '@/domain/dates';

const MONTHS: Record<string, number> = Object.fromEntries(
  MONTH_NAMES.map((name, i) => [name.toLowerCase(), i + 1]),
);
// "Sept" appears in some statements.
MONTHS.sept = 9;

function expandYear(year: number): number {
  return year < 100 ? 2000 + year : year;
}

/** Excel stores dates as days since 1899-12-30. */
function fromExcelSerial(serial: number): IsoDate | null {
  if (serial < 20000 || serial > 80000) return null;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  return makeIsoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/**
 * Parses the date formats used in Indian bank and UPI-app statements.
 * Numeric dates are treated as day-first (dd/mm/yyyy), which is the Indian
 * convention. A trailing time ("10:23 AM") is ignored.
 */
/** Order of numeric date parts. Indian statements are day-first (DMY). */
export type DateOrder = 'DMY' | 'MDY' | 'YMD';

export function parseStatementDate(value: unknown, order: DateOrder = 'DMY'): IsoDate | null {
  if (typeof value === 'number') return fromExcelSerial(value);
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  if (text === '') return null;

  // 2026-11-05 or 2026/11/05
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/.exec(text);
  if (m) return makeIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  // 05/11/2026, 05-11-26, 05.11.2026
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?!\d)/.exec(text);
  if (m) {
    const [first, second] = [Number(m[1]), Number(m[2])];
    return order === 'MDY'
      ? makeIsoDate(expandYear(Number(m[3])), first, second)
      : makeIsoDate(expandYear(Number(m[3])), second, first);
  }

  // 05 Nov 2026, 05-Nov-26, 5 November, 2026
  m = /^(\d{1,2})[-\s/]+([a-z]{3,9})[-\s/,]+(\d{2}|\d{4})(?!\d)/.exec(text);
  if (m) {
    const month = MONTHS[m[2].slice(0, m[2] === 'sept' ? 4 : 3)];
    return month ? makeIsoDate(expandYear(Number(m[3])), month, Number(m[1])) : null;
  }

  // Nov 05, 2026 (Paytm / PhonePe style)
  m = /^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})(?!\d)/.exec(text);
  if (m) {
    const month = MONTHS[m[1].slice(0, 3)];
    return month ? makeIsoDate(Number(m[3]), month, Number(m[2])) : null;
  }

  // An Excel serial that arrived as text.
  if (/^\d{5}(\.\d+)?$/.test(text)) return fromExcelSerial(Number(text));

  return null;
}
