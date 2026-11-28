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
/** A wrapped narration line sits right under its transaction; anything further away (footers) is not one. */
const MAX_CONTINUATION_GAP = 18;

const isAmountLike = (s: string) => /^[-+(]?\s*(₹|rs\.?|inr)?\s*[\d,]+(\.\d{1,2})?\)?\s*(dr|cr)?\.?$/i.test(s.trim());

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

/**
 * Rebuilds a statement table from PDF text: finds the header row, then puts
 * each cell of every later line under the header column it sits beneath.
 * Amounts are right-aligned in statements, so numbers are matched by their
 * right edge; text by its overlap with the header. Narrations that wrap onto
 * extra lines are joined back onto their transaction, and headers repeated on
 * each page are dropped. Returns null if no header row is recognised.
 */
export function pdfItemsToTable(items: readonly PdfTextItem[]): Table | null {
  const lines = itemsToLines(items);
  const headerIndex = lines.findIndex((line) => detectMapping([line.cells.map((c) => c.text)]) !== null);
  if (headerIndex < 0) return null;

  const header = lines[headerIndex].cells;
  const headerTexts = header.map((c) => c.text);
  const mapping = detectMapping([headerTexts])!.columns;
  const amountColumns = new Set([mapping.debit, mapping.credit, mapping.amount, mapping.balance].filter((i): i is number => i !== undefined));
  const sameAsHeader = (cells: Cell[]) => cells.length === header.length && cells.every((c, i) => c.text === headerTexts[i]);

  const rows: string[][] = [];
  let previousLine: Line | null = null;
  for (const line of lines.slice(headerIndex + 1)) {
    if (sameAsHeader(line.cells)) continue;
    const row = new Array<string>(header.length).fill('');
    for (const cell of line.cells) {
      let best = 0;
      let bestScore = Number.POSITIVE_INFINITY;
      header.forEach((h, i) => {
        let score: number;
        if (isAmountLike(cell.text) && amountColumns.has(i)) {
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
      row[best] = row[best] ? `${row[best]} ${cell.text}` : cell.text;
    }

    // A line with no date and no amounts, right under a transaction, continues its narration.
    // Other such lines (page footers, notes) are dropped.
    const hasDate = mapping.date !== undefined && parseStatementDate(row[mapping.date]) !== null;
    const hasAmount = [...amountColumns].some((i) => row[i] && parseAmountToMinor(row[i].replace(/\s*(dr|cr)\.?$/i, '')) !== null);
    if (!hasDate && !hasAmount) {
      const previous = rows.at(-1);
      const adjacent = previousLine && previousLine.page === line.page && previousLine.y - line.y <= MAX_CONTINUATION_GAP;
      if (previous && adjacent && mapping.description !== undefined) {
        const extra = row.filter(Boolean).join(' ');
        if (extra) previous[mapping.description] = `${previous[mapping.description]} ${extra}`.trim();
        previousLine = line;
      }
      continue;
    }
    rows.push(row);
    previousLine = line;
  }
  return [headerTexts, ...rows];
}
