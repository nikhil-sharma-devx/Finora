/**
 * Calendar dates are stored as "YYYY-MM-DD" strings (no time zone), which sort
 * correctly as text and avoid off-by-one-day bugs from UTC conversion.
 *
 * Finora is an Indian app, so "today" is always IST (UTC+5:30), regardless of
 * the device's own time zone. On an emulator or shared ROM that reports UTC,
 * the rollover at midnight IST still lands on the right calendar day.
 */

export type IsoDate = string;

const pad = (n: number) => String(n).padStart(2, '0');

/** IST is UTC+5:30, no daylight saving — so a constant offset is correct. */
const IST_OFFSET_MINUTES = 330;

/** Date adjusted into IST so UTC getters read off the IST calendar day. */
function toIst(date: Date): Date {
  return new Date(date.getTime() + IST_OFFSET_MINUTES * 60_000);
}

export function toIsoDate(date: Date): IsoDate {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso(): IsoDate {
  const ist = toIst(new Date());
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}`;
}

/** A time of day, "HH:MM" on a 24-hour clock, read as IST wall-clock time. */
export type IsoTime = string;

/** The current time in IST as "HH:MM", whatever the device's own time zone is. */
export function nowIstTime(): IsoTime {
  const ist = toIst(new Date());
  return `${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
}

export function isValidTime(value: string | null | undefined): value is IsoTime {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** "14:35" -> "2:35 PM". */
export function formatTime(time: IsoTime): string {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

export function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(year, month, 0).getDate();
  return day <= daysInMonth;
}

export function makeIsoDate(year: number, month: number, day: number): IsoDate | null {
  return isValidYmd(year, month, day) ? `${year}-${pad(month)}-${pad(day)}` : null;
}

export function addDays(iso: IsoDate, days: number): IsoDate {
  const [y, m, d] = iso.split('-').map(Number);
  return toIsoDate(new Date(y, m - 1, d + days));
}

/** A month is identified as "YYYY-MM". */
export type MonthKey = string;

export function monthOf(iso: IsoDate): MonthKey {
  return iso.slice(0, 7);
}

export function currentMonth(): MonthKey {
  return monthOf(todayIso());
}

export function shiftMonth(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

export function monthRange(month: MonthKey): { start: IsoDate; end: IsoDate } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${pad(last)}` };
}

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatMonth(month: MonthKey): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatDay(iso: IsoDate): string {
  const [y, m, d] = iso.split('-').map(Number);
  const weekday = WEEKDAY_NAMES[new Date(y, m - 1, d).getDay()];
  return `${weekday}, ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

// ---------------------------------------------------------------- money periods ("salary-day month")

/**
 * The day a money month starts on, 1-28. People paid on the 7th think of "November" as 7 Nov - 6 Dec, so
 * budgets, Home and reports use that period. A period is named by the month it starts in. Calendar views
 * (the cash-flow calendar, "spent in October" questions) keep using calendar months.
 */
let periodStartDay = 1;

export const PERIOD_START_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);

export function setPeriodStartDay(day: number): void {
  periodStartDay = Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1;
}

export function getPeriodStartDay(): number {
  return periodStartDay;
}

/** The money month a date falls in. */
export function periodOf(iso: IsoDate): MonthKey {
  return periodStartDay === 1 ? monthOf(iso) : monthOf(addDays(iso, -(periodStartDay - 1)));
}

export function currentPeriod(): MonthKey {
  return periodOf(todayIso());
}

/** First and last day of a money month. */
export function periodRange(month: MonthKey): { start: IsoDate; end: IsoDate } {
  if (periodStartDay === 1) return monthRange(month);
  const start = `${month}-${String(periodStartDay).padStart(2, '0')}`;
  return { start, end: addDays(`${shiftMonth(month, 1)}-${String(periodStartDay).padStart(2, '0')}`, -1) };
}

/** "Nov 2026", or "7 Nov – 6 Dec" when the money month starts after the 1st. */
export function formatPeriod(month: MonthKey): string {
  if (periodStartDay === 1) return formatMonth(month);
  const { start, end } = periodRange(month);
  const label = (iso: IsoDate) => `${Number(iso.slice(8))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]}`;
  return `${label(start)} – ${label(end)}`;
}

/** SQL for the money month of a date column ("YYYY-MM"), matching `periodOf`. */
export function periodKeySql(column: string): string {
  return periodStartDay === 1 ? `substr(${column}, 1, 7)` : `substr(date(${column}, '-${periodStartDay - 1} days'), 1, 7)`;
}
