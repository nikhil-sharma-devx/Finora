/**
 * Several expenses typed in one line: "chai 20 auto 10 sabzi 60", "auto 10, metro 40", "20 chai 15 samosa".
 * Each becomes a draft the user reviews; categories come from what Finora learned or recognises.
 */
import type { IsoDate } from './dates';

export interface QuickItem {
  note: string;
  amountMinor: number;
}

const AMOUNT = String.raw`(?:rs\.?|inr|₹)?\s*(\d{1,7}(?:\.\d{1,2})?)\s*(?:rs\.?|rupees?|\/-)?`;

function cleanNote(s: string): string {
  return s
    .replace(/\b(and|aur|for|on|ka|ki|ke)\b\s*$/i, '')
    .replace(/^[\s,;+&-]+|[\s,;+&-]+$/g, '')
    .replace(/^(and|aur|plus|then)\s+/i, '')
    .trim();
}

export function parseQuickLine(text: string, maxItems = 10): QuickItem[] {
  const line = text.trim();
  if (!line) return [];
  const items: QuickItem[] = [];
  // "20 chai 15 samosa": amounts come first when the line starts with a number.
  const numberFirst = new RegExp(String.raw`^\s*(?:rs\.?|₹)?\s*\d`, 'i').test(line);
  const re = numberFirst
    ? new RegExp(String.raw`${AMOUNT}\s+([^\d,;]+)`, 'gi')
    : new RegExp(String.raw`([^\d,;]+?)\s*[-:=]?\s*${AMOUNT}(?=[\s,;]|$)`, 'gi');
  for (const m of line.matchAll(re)) {
    const amountText = numberFirst ? m[1] : m[2];
    const note = cleanNote(numberFirst ? m[2] : m[1]);
    const amountMinor = Math.round(Number(amountText) * 100);
    if (!note || !/[a-zऀ-ॿ]/i.test(note) || !(amountMinor > 0)) continue;
    items.push({ note: note.slice(0, 100), amountMinor });
    if (items.length >= maxItems) break;
  }
  return items;
}

export function quickItemsToDrafts(items: readonly QuickItem[], today: IsoDate) {
  return items.map((i) => ({
    kind: 'expense' as const,
    amountMinor: i.amountMinor,
    categoryId: null,
    accountId: null,
    toAccountId: null,
    note: i.note,
    occurredOn: today,
  }));
}
