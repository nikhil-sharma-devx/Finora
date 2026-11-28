import type { TxKind } from './types';

/**
 * Turns a statement narration or note into a stable merchant key, so a
 * category the user picks once can be reused for every later transaction
 * with the same merchant.
 *
 *   "UPI/DR/412345678901/SWIGGY/YESB/swiggy@ybl/Payment" -> "swiggy"
 *   "POS 4321XXXX AMAZON PAY INDIA BANGALORE"            -> "amazon"
 *   "Zomato order"                                       -> "zomato"
 */
const NOISE = new Set([
  'upi', 'dr', 'cr', 'p2m', 'p2a', 'neft', 'imps', 'rtgs', 'nach', 'ecs', 'ach', 'pos', 'atm', 'mb', 'ib', 'bil', 'billpay',
  'payment', 'payments', 'paid', 'pay', 'to', 'from', 'by', 'via', 'ref', 'txn', 'transfer', 'trf', 'debit', 'credit', 'card',
  'india', 'pvt', 'ltd', 'private', 'limited', 'llp', 'inc', 'the', 'and', 'for', 'order', 'online', 'purchase', 'sent',
  'received', 'money', 'bank', 'ybl', 'okaxis', 'oksbi', 'okhdfcbank', 'okicici', 'paytm', 'apl', 'ibl', 'axl',
  'yesb', 'hdfc', 'icic', 'sbin', 'utib', 'kkbk', 'pytm', 'barb', 'punb', 'cnrb', 'idib', 'indb', 'fdrl',
  'bangalore', 'bengaluru', 'mumbai', 'delhi', 'gurgaon', 'gurugram', 'noida', 'pune', 'chennai', 'hyderabad', 'kolkata',
]);

export function merchantKey(text: string): string | null {
  const lower = text.toLowerCase();
  // A UPI handle names the merchant most reliably: "swiggy@ybl" -> "swiggy".
  // UPI handles never contain hyphens; the part before any dot names the merchant ("zomato.order" -> "zomato").
  const handle = /([a-z][a-z0-9._]{2,})@[a-z]+/.exec(lower)?.[1];
  if (handle) {
    const clean = handle.split(/[._]/)[0].replace(/[^a-z]/g, '');
    if (clean.length >= 3 && !NOISE.has(clean)) return clean;
  }
  // Skip masked digits such as "XXXX" in "4321XXXX".
  const words = lower.split(/[^a-z]+/).filter((w) => w.length >= 3 && !NOISE.has(w) && !/^x+$/.test(w));
  return words[0] ?? null;
}

/** The category the user taught Finora for this merchant, from rules keyed "kind:merchant". */
export function learnedCategory(rules: ReadonlyMap<string, string>, text: string, kind: TxKind): string | null {
  if (kind === 'transfer') return null;
  const key = merchantKey(text);
  return key ? (rules.get(`${kind}:${key}`) ?? null) : null;
}

/** Hashtags in a note: "Dinner #goa-trip #80D" -> ["goa-trip", "80d"]. */
export function extractTags(note: string): string[] {
  const tags = new Set<string>();
  for (const match of note.matchAll(/#([\p{L}\p{N}][\p{L}\p{N}_-]{0,30})/gu)) tags.add(match[1].toLowerCase());
  return [...tags];
}

/** Tax sections recognised by the tax helper, and what they cover. */
export const TAX_TAGS: Record<string, string> = {
  '80c': 'Section 80C: PF, PPF, ELSS, life insurance, tuition, home loan principal',
  '80d': 'Section 80D: health insurance premiums',
  '80e': 'Section 80E: education loan interest',
  '80g': 'Section 80G: donations',
  '24b': 'Section 24(b): home loan interest',
  hra: 'House rent allowance',
};
