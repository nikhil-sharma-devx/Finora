/**
 * Reads a payment out of a bank SMS, a UPI app notification or the text of a
 * payment-success screenshot. Pure and conservative: anything that is not a
 * completed debit or credit (requests, failures, OTPs, offers, reminders,
 * mandates, balance alerts) returns null, because a missed payment can be
 * added by hand but a wrong one erodes trust in every capture.
 *
 *   "Rs.590.00 debited from A/c XX1234 on 28-11-26 to VPA 9876543210@ybl (UPI Ref 412345678901)"
 *     -> { kind: 'expense', amountMinor: 59000, upiId: '9876543210@ybl', accountHint: '1234', ... }
 */
import { parseAmountToMinor } from '@/domain/money';

export interface ParsedPayment {
  kind: 'expense' | 'income';
  amountMinor: number;
  /** Who was paid or who paid, as written ("Ramesh Kumar", "AMAZON"); null when only a UPI ID is given. */
  payee: string | null;
  /** The other side's UPI ID, lower case ("9876543210@ybl"). */
  upiId: string | null;
  /** Last 3-4 digits of the user's account or card ("1234"). */
  accountHint: string | null;
  /** Bank or UPI reference number, to tell two payments of the same amount apart. */
  reference: string | null;
}

export interface ParseOptions {
  /**
   * Text recognised from a screenshot: the ₹ sign is often lost, so a line
   * holding only a number also counts as the amount.
   */
  screenshot?: boolean;
}

/** Largest amount accepted: ₹1 crore. Anything bigger is almost surely a misread. */
const MAX_AMOUNT_MINOR = 1_00_00_000 * 100;

/** Messages that mention money but are not a completed payment. */
const IGNORE: readonly RegExp[] = [
  // Payment and collect requests, money you were asked for, reminders to pay.
  /\brequest(?:ed|ing|s)?\b/,
  /\bcollect\b/,
  /\bask(?:ed|ing|s)?\b/,
  /\bremind(?:er|ing|s)?\b/,
  /\bpay now\b/,
  // Not completed.
  /\b(?:fail(?:ed|ure|s)?|declined|unsuccessful|rejected|timed out|insufficient|could not|couldn't|not (?:been )?(?:processed|completed|successful))\b/,
  /\b(?:pending|in progress|initiated|on hold|awaiting|being processed|under process)\b/,
  /\bwill be (?:auto-?)?(?:debited|deducted|charged|credited|processed|refunded|reversed)\b/,
  // OTPs.
  /\botp\b|one[- ]time password|verification code|\bpasscode\b/,
  // Offers and cashback promos.
  /\b(?:offers?|coupons?|vouchers?|promo|use code|pre-?approved|eligible|apply now|limited (?:period|time)|hurry|claim|congratulations|lucky draw)\b/,
  /\b(?:get|win|earn|grab|avail|unlock|enjoy)\b[^.!\n]{0,30}\b(?:cashback|rewards?|off|discount)\b/,
  /\d+\s*%\s*(?:cashback|off|discount)/,
  // Autopay and mandates being set up, changed or announced (a completed autopay debit still counts).
  /\b(?:mandate|auto-?pay|auto-?debit|standing instruction|e-?nach)\b[^.\n]*\b(?:set ?up|created|registered|activated|scheduled|upcoming|revoked|paused|modified|approved|cancel(?:l?ed)?)\b/,
  /\b(?:set ?up|created|registered|activated)\b[^.\n]*\b(?:mandate|auto-?pay|auto-?debit|standing instruction|e-?nach)\b/,
  // Bills and statements.
  /\bdue (?:on|date|by|in|today|tomorrow|amount)\b|\b(?:minimum|min\.?|total|amount) (?:amount )?due\b|\boverdue\b/,
  /\bstatement\b|\bbill (?:is |has been )?generated\b|\bpay(?:able)? by\b|\blast date\b/,
];

/** "Cancelled" is only a non-payment when no refund was actually made. */
const CANCELLED = /\bcancel(?:l)?ed\b/;
const REFUND_DONE = /\brefund(?:ed)?\b[^\n]*\b(?:credited|processed|received|refunded|issued)\b|\brefunded\b/;

const CREDIT: readonly RegExp[] = [
  /\bcredited\b/,
  /\breceived\b/,
  /\brefund(?:ed)?\b/,
  /\b(?:paid|sent|transferred) you\b/,
  /\bdeposited\b/,
  /\bcredit of\b/,
];

const DEBIT: readonly RegExp[] = [
  /\bdebited\b/,
  /\bdeducted\b/,
  /\bwithdrawn\b/,
  /\bwithdrawal of\b/,
  /\bspent\b/,
  /\bpaid\b(?! you)/,
  /\bsent\b(?! you)/,
  /\btransferred to\b/,
  /\btxn of\b/,
  /\btransaction of\b/,
  /\bused (?:for|at)\b/,
  /\bpurchase of\b/,
  /\bdebit of\b/,
  /\bpayment (?:of\b[^.\n]*?\b)?(?:was |is |has been )?successful\b/,
];

/** Words that end a payee name: "to RAMESH KUMAR on 28-11-26", "to Swiggy via UPI". */
const PAYEE_END =
  String.raw`(?=\s+(?:on|via|from|using|ref|refno|ref\.|upi|for|at|with|is|has|was|avl|and|thru|through|successful|successfully|not|in|dated|date|txn|vpa)\b|\s*[;|()\n]|[.,:](?:\s|$)|\s*-\s|$)`;

/** A payee that is really the user's own account, a date or a phone number. */
const NOT_A_PAYEE = /^(?:your|ur|the|you|a\/c|ac|acct|account|card|self|date|bank a\/c)\b|^[\d\s+-]+$|^x+\d+$/i;

export function parseNotification(input: string, options: ParseOptions = {}): ParsedPayment | null {
  const text = normalize(input);
  if (!text) return null;
  const lower = text.toLowerCase();

  if (IGNORE.some((re) => re.test(lower))) return null;
  if (CANCELLED.test(lower) && !REFUND_DONE.test(lower)) return null;

  const kind = direction(lower);
  if (!kind) return null;

  const amountMinor = findAmount(text, options);
  if (amountMinor === null) return null;

  const upiId = findUpiId(text);
  return {
    kind,
    amountMinor,
    payee: kind === 'expense' ? expensePayee(text) : incomePayee(text),
    upiId,
    accountHint: findAccountHint(text),
    reference: findReference(text),
  };
}

/** A notification's title and body as one text for the parser (the title often names the payee or bank). */
export function notificationText(title: string, body: string): string {
  const t = title.trim();
  const b = body.trim();
  if (!t || b.includes(t)) return b;
  return `${t}\n${b}`;
}

/** Same amount and direction: the key for spotting one payment reported twice (bank SMS + UPI app). */
export function paymentFingerprint(p: Pick<ParsedPayment, 'kind' | 'amountMinor'>): string {
  return `${p.kind}:${p.amountMinor}`;
}

// ---------------------------------------------------------------- pieces

function normalize(input: string): string {
  return input
    .replace(/[   \t]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim();
}

/** Expense or income, from whichever completed-payment word comes first. */
function direction(lower: string): 'expense' | 'income' | null {
  const first = (patterns: readonly RegExp[]) => {
    let best = Infinity;
    for (const re of patterns) {
      const m = re.exec(lower);
      if (m && m.index < best) best = m.index;
    }
    return best;
  };
  const debit = first(DEBIT);
  const credit = first(CREDIT);
  if (debit === Infinity && credit === Infinity) return null;
  return debit <= credit ? 'expense' : 'income';
}

function toMinor(raw: string): number | null {
  const minor = parseAmountToMinor(raw.replace(/[.,]+$/, ''));
  return minor !== null && minor > 0 && minor <= MAX_AMOUNT_MINOR ? minor : null;
}

/** The first amount that is not a balance or limit ("Avl Bal Rs 10,000" is skipped). */
function findAmount(text: string, options: ParseOptions): number | null {
  for (const m of text.matchAll(/(?:₹|\brs(?![a-z])\.?|\binr(?![a-z]))\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 24), m.index).toLowerCase();
    if (/\b(?:bal|balance|limit|avl|available|outstanding)\b[^\d\n]*$/.test(before)) continue;
    const minor = toMinor(m[1]);
    if (minor !== null) return minor;
  }
  // SBI leaves out the currency: "A/C X1234 debited by 590.0 on date 28Nov26".
  const bare = /\b(?:debited|credited)\s+(?:by|with|for)\s+([0-9][0-9,]*(?:\.[0-9]{1,2})?)\b/i.exec(text);
  if (bare) return toMinor(bare[1]);
  if (options.screenshot) {
    for (const m of text.matchAll(/^\s*[₹]?\s*([0-9]{1,3}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?|[0-9]{1,5}(?:\.[0-9]{1,2})?)\s*$/gm)) {
      const minor = toMinor(m[1]);
      if (minor !== null) return minor;
    }
  }
  return null;
}

function findUpiId(text: string): string | null {
  const m = /(?:^|[\s:(/])([a-z0-9][a-z0-9._-]{1,}@[a-z][a-z0-9]{1,})(?![a-z0-9]|\.[a-z])/i.exec(text);
  return m ? m[1].toLowerCase() : null;
}

function findAccountHint(text: string): string | null {
  const m =
    /(?:\ba\/c\.?|\bacct\b|\baccount\b|\bac\b|\bcard\b)(?:\s*(?:no\.?|number|ending(?:\s+(?:with|in))?))?[\s:.-]*(?:[x*•#]+\s*)?(\d{3,})\b/i.exec(text) ??
    // Payment screenshots: "From: HDFC BANK 1234".
    /\bbank\b[\s:-]*(?:[x*•#]+\s*)?(\d{4})\b/i.exec(text);
  return m ? m[1].slice(-4) : null;
}

function findReference(text: string): string | null {
  const m = /\b(?:ref(?:erence)?|refno|utr|upi|txn|transaction)\b[^\d]{0,20}?(\d{6,})/i.exec(text);
  return m ? m[1] : null;
}

/** Trims a captured name and rejects things that are not one. */
function cleanPayee(raw: string | undefined): string | null {
  if (!raw) return null;
  const name = raw
    .replace(/\b(?:vpa|upi id|mr|mrs|ms)\b\.?\s*/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.,:-]+$/, '')
    .trim();
  if (name.length < 2 || name.length > 40 || name.split(' ').length > 5) return null;
  if (name.includes('@')) return null; // A UPI ID: reported as upiId instead.
  if (NOT_A_PAYEE.test(name)) return null;
  if (!/[a-z]/i.test(name)) return null;
  return name;
}

/** "UPI/P2A/412345678901/RAMESH KUMAR/SBIN/…" (Axis, statement style) -> "RAMESH KUMAR". */
function narrationPayee(text: string): string | null {
  const m = /\bupi\/[^\n]*/i.exec(text);
  if (!m) return null;
  const line = m[0].split(/\s+(?:not you|avl|bal|call|sms|if)\b/i)[0];
  for (const segment of line.split('/').slice(1)) {
    const s = segment.trim();
    if (/^(?:p2a|p2m|dr|cr|upi|payment|yesb|hdfc|icic|sbin|utib|kkbk|pytm|barb|punb|cnrb|idib|indb|fdrl)$/i.test(s)) continue;
    if (/^[a-z][a-z .]{2,}$/i.test(s)) return cleanPayee(s);
  }
  return null;
}

function firstMatch(text: string, re: RegExp): string | null {
  for (const m of text.matchAll(re)) {
    const name = cleanPayee(m[1]);
    if (name) return name;
  }
  return null;
}

function expensePayee(text: string): string | null {
  return (
    narrationPayee(text) ??
    firstMatch(text, new RegExp(String.raw`\b(?:to|towards)\s+(?:vpa\s+)?([^\n;|()]+?)${PAYEE_END}`, 'gi')) ??
    // Card purchases: "at AMAZON", or ICICI's "on 28-Nov-26 on AMAZON".
    firstMatch(text, new RegExp(String.raw`\bat\s+([a-z][^\n;|()]*?)${PAYEE_END}`, 'gi')) ??
    firstMatch(text, new RegExp(String.raw`\bon\s+(?!(?:hdfc|icici|sbi|axis|kotak|your|the|date)\b)([a-z][^\n;|()]*?)${PAYEE_END}`, 'gi')) ??
    // ICICI: "Acct XX234 debited for Rs 590.00 on 28-Nov-26; RAMESH KUMAR credited."
    firstMatch(text, /;\s*([a-z][a-z .]{1,40}?)\s+credited\b/gi)
  );
}

function incomePayee(text: string): string | null {
  return (
    narrationPayee(text) ??
    firstMatch(text, /(?:^|\n)\s*([a-z][a-z .]{1,40}?)\s+(?:has\s+)?(?:paid|sent|transferred)\s+you\b/gi) ??
    firstMatch(text, new RegExp(String.raw`\bfrom\s+(?:vpa\s+)?([^\n;|()]+?)${PAYEE_END}`, 'gi'))
  );
}
