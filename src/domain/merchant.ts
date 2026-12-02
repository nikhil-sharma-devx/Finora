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
  // UPI handles never contain hyphens.
  const upi = /([a-z0-9][a-z0-9._]{2,})@([a-z]{2,})/.exec(lower);
  if (upi) {
    const [full, local] = upi;
    // A person or a small shop's QR (auto driver, thela, kirana): "9876543210@ybl", "paytmqr2810050501@paytm",
    // "q123456789@ybl". Their UPI ID is the only stable name, so it is the key: one person never merges with another.
    if ((local.match(/\d/g) ?? []).length >= 5) return full;
    // A business handle names the merchant: "swiggy@ybl" -> "swiggy", "zomato.order@hdfcbank" -> "zomato".
    const clean = local.split(/[._]/)[0].replace(/[^a-z]/g, '');
    if (clean.length >= 3 && !NOISE.has(clean)) return clean;
  }
  // A UPI narration without a usable handle: the payee's whole name ("RAMESH KUMAR" -> "ramesh kumar"), so
  // two people who share a first name stay apart.
  const name = upiPayeeSegment(text);
  if (name) return name.toLowerCase();
  // Skip masked digits such as "XXXX" in "4321XXXX".
  const words = lower.split(/[^a-z]+/).filter((w) => w.length >= 3 && !NOISE.has(w) && !/^x+$/.test(w));
  return words[0] ?? null;
}

/** The payee in a UPI narration ("UPI/DR/4123/RAMESH KUMAR/SBIN/…" -> "RAMESH KUMAR"), up to 3 words. */
function upiPayeeSegment(text: string): string | null {
  if (!/^\W*((to|by) transfer-)?upi\b/i.test(text.trim())) return null;
  for (const segment of text.split(/[/-]/).slice(1)) {
    const trimmed = segment.trim();
    // Letters only (no reference numbers, UPI IDs or IFSC codes), and not just a bank code or noise word.
    if (!/^[a-z][a-z .]*$/i.test(trimmed)) continue;
    const words = trimmed.split(/[\s.]+/).filter((w) => w.length >= 2 && !NOISE.has(w.toLowerCase()));
    if (words.length > 1 || (words.length === 1 && words[0].length >= 3)) return words.slice(0, 3).join(' ');
  }
  return null;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * A readable name for who was paid, for grouping and labels: "Ramesh Kumar", "Swiggy", or the UPI ID when
 * that is all a statement shows ("9876543210@ybl").
 */
export function payeeLabel(text: string): string {
  const name = upiPayeeSegment(text);
  if (name) return titleCase(name);
  const key = merchantKey(text);
  if (!key) return text.trim().slice(0, 40) || 'Unknown';
  return key.includes('@') ? key : titleCase(key);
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
