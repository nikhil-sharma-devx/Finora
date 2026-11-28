import { parseAmountToMinor } from '@/domain/money';

import { parseStatementDate } from '../statement-date';
import { detectMapping } from '../tabular-parser';
import type { Table } from '../types';

/** A run of text on a PDF page, as pdf.js reports it (PDF units, y grows upwards). */
export interface PdfTextItem {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

interface Cell {
  text: string;
  x0: number;
  x1: number;
}

interface Line {
  page: number;
  y: number;
  cells: Cell[];
}

/** Items closer than this (in PDF units) on one line belong to the same cell. */
const WORD_GAP = 4;
/**
 * Wrapped narration lines sit right next to their transaction. Around the first and last
 * transaction of a page, only lines this close (chained line to line) belong to it, so page
 * headers, footers and repeated column titles are left out.
 */
const MAX_CONTINUATION_GAP = 18;
/** A header-less table needs at least this many transaction lines before its columns are trusted. */
const MIN_ROWS_TO_INFER = 3;

const isAmountLike = (s: string) => /^[-+(]?\s*(₹|rs\.?|inr)?\s*[\d,]+(\.\d{1,2})?\)?\s*(dr|cr)?\.?$/i.test(s.trim());
/** Statements print "-" (or nothing) in an empty amount cell. */
const isEmptyMark = (s: string) => /^[-–—]?$/.test(s.trim());
const amountOf = (s: string): number | null => parseAmountToMinor(s.replace(/\s*(dr|cr)\.?$/i, ''));

/** Groups items into lines (top to bottom, page by page), each line into cells (left to right). */
export function itemsToLines(items: readonly PdfTextItem[]): Line[] {
  const lines: Line[] = [];
  const pages = [...new Set(items.map((i) => i.page))].sort((a, b) => a - b);
  for (const page of pages) {
    const onPage = items.filter((i) => i.page === page && i.text.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
    let current: PdfTextItem[] = [];
    let lineY = Number.NaN;
    const flush = () => {
      if (current.length === 0) return;
      const sorted = current.sort((a, b) => a.x - b.x);
      const cells: Cell[] = [];
      for (const item of sorted) {
        const last = cells.at(-1);
        if (last && item.x - last.x1 < WORD_GAP) {
          last.text += (item.x - last.x1 > 0.8 ? ' ' : '') + item.text;
          last.x1 = Math.max(last.x1, item.x + item.width);
        } else {
          cells.push({ text: item.text, x0: item.x, x1: item.x + item.width });
        }
      }
      lines.push({ page, y: lineY, cells: cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })) });
      current = [];
    };
    for (const item of onPage) {
      // Same line if vertically within ~half a character height of the line's first item.
      const tolerance = Math.max(item.height, 6) * 0.5;
      if (current.length > 0 && Math.abs(item.y - lineY) > tolerance) flush();
      if (current.length === 0) lineY = item.y;
      current.push(item);
    }
    flush();
  }
  return lines;
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** A line that is one transaction: it has a date and at least one amount. */
function isTransactionLine(line: Line): boolean {
  return line.cells.some((c) => parseStatementDate(c.text) !== null) && line.cells.some((c) => isAmountLike(c.text));
}

/**
 * Infers the column layout from the transaction lines themselves, for PDFs
 * whose column titles are not real text (drawn as outlines or images, as some
 * banks do). Each column's role is read from its contents: dates; the always
 * filled right-most number is the balance; the other number columns are debit
 * and credit, told apart by whether the balance goes down or up; the longest
 * text is the narration. Returns header cells labelled in words the tabular
 * parser understands, or null when the lines do not form a consistent table.
 */
export function inferHeader(lines: readonly Line[]): Cell[] | null {
  const anchors = lines.filter(isTransactionLine);
  if (anchors.length < MIN_ROWS_TO_INFER) return null;
  // Use the most common cell count as the template (wrapped or odd lines vary).
  const counts = new Map<number, number>();
  for (const a of anchors) counts.set(a.cells.length, (counts.get(a.cells.length) ?? 0) + 1);
  const [width, freq] = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  if (freq < MIN_ROWS_TO_INFER) return null;
  const sample = anchors.filter((a) => a.cells.length === width);
  const columns = Array.from({ length: width }, (_, j) => {
    const texts = sample.map((a) => a.cells[j].text);
    return {
      x0: median(sample.map((a) => a.cells[j].x0)),
      x1: median(sample.map((a) => a.cells[j].x1)),
      dateShare: texts.filter((t) => parseStatementDate(t) !== null).length / texts.length,
      numberShare: texts.filter((t) => isAmountLike(t) || isEmptyMark(t)).length / texts.length,
      filledShare: texts.filter((t) => isAmountLike(t) && amountOf(t) !== null).length / texts.length,
      textLength: texts.reduce((n, t) => n + t.length, 0) / texts.length,
    };
  });

  const labels = new Array<string>(width).fill('');
  const dateCols = columns.map((c, j) => (c.dateShare >= 0.8 ? j : -1)).filter((j) => j >= 0);
  if (dateCols.length === 0) return null;
  dateCols.forEach((j, k) => (labels[j] = k === 0 ? 'Txn Date' : 'Value Date'));

  const numberCols = columns.map((c, j) => (!labels[j] && c.numberShare >= 0.9 && c.filledShare > 0 ? j : -1)).filter((j) => j >= 0);
  // Columns that are only ever "-" or blank (an unused reference column) carry nothing.
  columns.forEach((c, j) => {
    if (!labels[j] && c.numberShare >= 0.9 && c.filledShare === 0) labels[j] = 'Unused';
  });
  if (numberCols.length === 0) return null;

  const balanceCol = numberCols.length >= 2 ? [...numberCols].reverse().find((j) => columns[j].filledShare >= 0.9) : undefined;
  if (balanceCol !== undefined) labels[balanceCol] = 'Balance';
  const flows = numberCols.filter((j) => j !== balanceCol);
  if (flows.length === 1) labels[flows[0]] = 'Amount';
  else if (flows.length === 2) {
    const [debit, credit] = debitFirst(sample, flows[0], flows[1], balanceCol) ? flows : [flows[1], flows[0]];
    labels[debit] = 'Debit';
    labels[credit] = 'Credit';
  } else return null;

  const textCols = columns.map((c, j) => (labels[j] ? -1 : j)).filter((j) => j >= 0);
  if (textCols.length === 0) return null;
  const narration = textCols.reduce((best, j) => (columns[j].textLength > columns[best].textLength ? j : best));
  labels[narration] = 'Narration';
  textCols.forEach((j) => {
    if (j !== narration) labels[j] = 'Ref No';
  });
  return columns.map((c, j) => ({ text: labels[j], x0: c.x0, x1: c.x1 }));
}

/**
 * True when column `a` holds debits (and `b` credits): across consecutive
 * transactions the balance falls by `a`'s amounts and rises by `b`'s. Without a
 * balance column, Indian statements put withdrawals before deposits.
 */
function debitFirst(sample: readonly Line[], a: number, b: number, balance: number | undefined): boolean {
  if (balance === undefined) return true;
  let evidence = 0;
  for (let i = 1; i < sample.length; i++) {
    const before = amountOf(sample[i - 1].cells[balance].text);
    const after = amountOf(sample[i].cells[balance].text);
    if (before === null || after === null) continue;
    const delta = after - before;
    const va = amountOf(sample[i].cells[a].text);
    const vb = amountOf(sample[i].cells[b].text);
    if (va !== null && va !== 0) evidence += delta === -va ? 1 : delta === va ? -1 : 0;
    if (vb !== null && vb !== 0) evidence += delta === vb ? 1 : delta === -vb ? -1 : 0;
  }
  return evidence >= 0;
}

/** Puts each cell of a line under the header column it sits beneath (amounts by right edge, text by overlap). */
function placeCells(line: Line, header: readonly Cell[], amountColumns: ReadonlySet<number>): string[] {
  const row = new Array<string>(header.length).fill('');
  for (const cell of line.cells) {
    let best = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    header.forEach((h, i) => {
      let score: number;
      if ((isAmountLike(cell.text) || isEmptyMark(cell.text)) && amountColumns.has(i)) {
        score = Math.abs(cell.x1 - h.x1);
      } else {
        const overlap = Math.min(cell.x1, h.x1) - Math.max(cell.x0, h.x0);
        score = overlap > 0 ? -overlap : Math.abs((cell.x0 + cell.x1) / 2 - (h.x0 + h.x1) / 2);
      }
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (isEmptyMark(cell.text)) continue;
    row[best] = row[best] ? `${row[best]} ${cell.text}` : cell.text;
  }
  return row;
}

interface Built {
  line: Line;
  /** Has a date: a real transaction. Undated lines with amounts (opening balance, totals) are kept but never own narration lines. */
  dated: boolean;
  cells: string[];
  before: string[];
  after: string[];
}

/**
 * Rebuilds a statement table from PDF text. Finds the header row (or, when the
 * column titles are not real text, infers the columns from the transaction
 * lines), puts each cell under its column, and joins wrapped narration lines to
 * their transaction. Narrations may wrap above as well as below the line with
 * the date and amounts; lines between two transactions are split at the
 * widest vertical gap, which separates one table row from the next. Returns
 * null if no table is recognised.
 */
export function pdfItemsToTable(items: readonly PdfTextItem[]): Table | null {
  const lines = itemsToLines(items);
  let headerIndex = lines.findIndex((line) => detectMapping([line.cells.map((c) => c.text)]) !== null);
  let header: Cell[];
  if (headerIndex >= 0) {
    header = lines[headerIndex].cells;
  } else {
    const inferred = inferHeader(lines);
    if (!inferred) return null;
    header = inferred;
    // Start just above the first transaction, including narration lines wrapped above it.
    let start = lines.findIndex(isTransactionLine);
    while (
      start > 0 &&
      !isTransactionLine(lines[start - 1]) &&
      lines[start - 1].page === lines[start].page &&
      lines[start - 1].y - lines[start].y <= MAX_CONTINUATION_GAP
    ) {
      start--;
    }
    headerIndex = start - 1;
  }
  const headerTexts = header.map((c) => c.text);
  const mapping = detectMapping([headerTexts])?.columns;
  if (!mapping) return null;
  const amountColumns = new Set([mapping.debit, mapping.credit, mapping.amount, mapping.balance].filter((i): i is number => i !== undefined));
  const sameAsHeader = (cells: Cell[]) => cells.length === header.length && cells.every((c, i) => c.text === headerTexts[i]);

  const rows: Built[] = [];
  let pending: { line: Line; text: string }[] = [];

  /** Hands the lines between the previous transaction and `next` (or the end) to the right transaction. */
  const settle = (next: Built | null) => {
    const last = rows.at(-1) ?? null;
    const prev = last?.dated ? last : null;
    const linked = (a: Line, b: Line) => a.page === b.page && Math.abs(a.y - b.y) <= MAX_CONTINUATION_GAP;
    if (prev && next && prev.line.page === next.line.page && pending.every((p) => p.line.page === next.line.page)) {
      // Split at the widest gap: lines above it continue `prev`, lines below it belong to `next`.
      const ys = [prev.line.y, ...pending.map((p) => p.line.y), next.line.y];
      let split = 0;
      let widest = -1;
      for (let i = 0; i < ys.length - 1; i++) {
        const gap = ys[i] - ys[i + 1];
        if (gap >= widest) {
          widest = gap;
          split = i;
        }
      }
      prev.after.push(...pending.slice(0, split).map((p) => p.text));
      next.before.push(...pending.slice(split).map((p) => p.text));
    } else {
      // Across a page break (or at either end): only lines chained closely to a transaction join it.
      let anchor = prev?.line ?? null;
      for (const p of pending) {
        if (anchor && prev && linked(anchor, p.line)) {
          prev.after.push(p.text);
          anchor = p.line;
        } else break;
      }
      if (next) {
        let below = next.line;
        const taken: string[] = [];
        for (const p of [...pending].reverse()) {
          if (prev && prev.after.includes(p.text) && linked(prev.line, p.line)) break;
          if (linked(p.line, below)) {
            taken.unshift(p.text);
            below = p.line;
          } else break;
        }
        next.before.push(...taken);
      }
    }
    pending = [];
  };

  for (const line of lines.slice(headerIndex + 1)) {
    if (sameAsHeader(line.cells)) continue;
    const row = placeCells(line, header, amountColumns);
    const hasDate = mapping.date !== undefined && parseStatementDate(row[mapping.date]) !== null;
    const hasAmount = [...amountColumns].some((i) => row[i] && amountOf(row[i]) !== null);
    if (!hasDate && !hasAmount) {
      const text = row.filter(Boolean).join(' ');
      if (text) pending.push({ line, text });
      continue;
    }
    const built: Built = { line, cells: row, dated: hasDate, before: [], after: [] };
    if (hasDate) settle(built);
    else pending = [];
    rows.push(built);
  }
  settle(null);

  // Undated lines with figures before the first or after the last transaction are summary blocks
  // (account summary, totals, closing balance), not transactions: leave them out. Ones in between are
  // kept, so the parser can still report a transaction it could not read.
  const firstDated = rows.findIndex((r) => r.dated);
  const lastDated = rows.findLastIndex((r) => r.dated);
  const inRange = firstDated < 0 ? [] : rows.slice(firstDated, lastDated + 1);

  const description = mapping.description;
  return [
    headerTexts,
    ...inRange.map((r) => {
      if (description === undefined) return r.cells;
      const cells = [...r.cells];
      cells[description] = [...r.before, cells[description], ...r.after].filter(Boolean).join(' ').trim();
      return cells;
    }),
  ];
}
