/**
 * Receipt OCR: snap/pick a receipt → ML Kit reads the text → we extract
 * (amount, merchant, date) and prefill the transaction form. The user still
 * confirms before saving — the OCR is a draft, not a decision.
 *
 * Parsing is deliberately simple-pattern based rather than ML:
 *   - Amount: look for lines containing "total"/"amount"/"grand" (with Rs/₹
 *     tolerated), take the LAST number on that line; fall back to the largest
 *     currency-prefixed number anywhere on the receipt, since in Indian
 *     receipts the grand total is usually the biggest printed number.
 *   - Merchant: the first non-numeric block from the top — most receipts put
 *     the shop name in a big header above the itemised rows.
 *   - Date: common Indian formats (dd/mm/yyyy, dd-mm-yyyy, dd Mon yyyy).
 */
import * as ImagePicker from 'expo-image-picker';
import { recognizeText } from '@infinitered/react-native-mlkit-text-recognition';

import { todayIso } from '@/domain/dates';

export interface ReceiptDraft {
  /** Parsed total in minor units; null when we could not find one. */
  amountMinor: number | null;
  /** Best-guess merchant name; empty string when unknown. */
  merchant: string;
  /** ISO date (yyyy-mm-dd); falls back to today when the receipt has no readable date. */
  occurredOn: string;
  /** Raw OCR text, kept for the "edit note" fallback if parsing misses something. */
  rawText: string;
}

/** Launches camera or library, returns a local file URI, or null if the user cancelled. */
export async function pickReceiptImage(source: 'camera' | 'library'): Promise<string | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access was not allowed. You can allow it in Settings.');
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.85,
    });
    if (result.canceled || !result.assets[0]) return null;
    return result.assets[0].uri;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 0.85,
  });
  if (result.canceled || !result.assets[0]) return null;
  return result.assets[0].uri;
}

/** Full pipeline: pick → OCR → parse. Throws on OCR errors; returns null on cancel. */
export async function scanReceipt(source: 'camera' | 'library'): Promise<ReceiptDraft | null> {
  const uri = await pickReceiptImage(source);
  if (!uri) return null;
  const ocr = await recognizeText(uri);
  return parseReceiptText(ocr.text);
}

/** Pure parser so unit tests can exercise it without a camera. */
export function parseReceiptText(rawText: string): ReceiptDraft {
  return {
    amountMinor: parseAmount(rawText),
    merchant: parseMerchant(rawText),
    occurredOn: parseDate(rawText) ?? todayIso(),
    rawText,
  };
}

/** Matches Rs/₹/INR followed by a number, or "amount"/"total"/"grand total" lines. */
const CURRENCY_NUMBER = /(?:rs\.?|inr|₹)\s*([0-9]{1,3}(?:[,0-9]{0,15})(?:\.[0-9]{1,2})?)/gi;
const TOTAL_LINE = /\b(grand\s*total|total|amount|net\s*payable|payable|amt)\b/i;
const NUMBER_ON_LINE = /([0-9]{1,3}(?:[,0-9]{0,15})(?:\.[0-9]{1,2})?)/g;
const DATE_PATTERNS: readonly RegExp[] = [
  /\b([0-3]?\d)[/\-.]([01]?\d)[/\-.]((?:19|20)\d{2})\b/,
  /\b((?:19|20)\d{2})[/\-.]([01]?\d)[/\-.]([0-3]?\d)\b/,
  /\b([0-3]?\d)\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+((?:19|20)\d{2})\b/i,
];
const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function parseAmount(text: string): number | null {
  // Prefer the number on a "total" line — that's the one the user cares about.
  for (const line of text.split(/\r?\n/)) {
    if (!TOTAL_LINE.test(line)) continue;
    const matches = [...line.matchAll(NUMBER_ON_LINE)];
    if (matches.length === 0) continue;
    const last = matches[matches.length - 1][1];
    const minor = asMinor(last);
    if (minor !== null) return minor;
  }
  // Fall back to the largest currency-prefixed number anywhere in the OCR.
  let best: number | null = null;
  for (const m of text.matchAll(CURRENCY_NUMBER)) {
    const minor = asMinor(m[1]);
    if (minor !== null && (best === null || minor > best)) best = minor;
  }
  return best;
}

function asMinor(raw: string): number | null {
  const normalised = raw.replace(/,/g, '');
  const n = Number(normalised);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100);
}

function parseMerchant(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // Take the first non-numeric line — shop headers are almost always first.
  for (const line of lines.slice(0, 6)) {
    if (/^\s*[0-9₹.,:\-\s]+$/.test(line)) continue;
    if (line.length < 2 || line.length > 48) continue;
    return line;
  }
  return '';
}

function parseDate(text: string): string | null {
  for (const re of DATE_PATTERNS) {
    const m = text.match(re);
    if (!m) continue;
    if (re === DATE_PATTERNS[0]) {
      const [, d, mo, y] = m;
      return `${y}-${pad(mo)}-${pad(d)}`;
    }
    if (re === DATE_PATTERNS[1]) {
      const [, y, mo, d] = m;
      return `${y}-${pad(mo)}-${pad(d)}`;
    }
    if (re === DATE_PATTERNS[2]) {
      const [, d, moName, y] = m;
      const mo = MONTHS[moName.slice(0, 3).toLowerCase()];
      if (!mo) continue;
      return `${y}-${mo}-${pad(d)}`;
    }
  }
  return null;
}

function pad(s: string): string {
  return s.padStart(2, '0');
}
