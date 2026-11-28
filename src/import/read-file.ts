import { File } from 'expo-file-system';
import * as XLSX from 'xlsx';

import { parseCsv } from './csv';
import type { Table } from './types';

export class UnsupportedFileError extends Error {
  constructor(name: string) {
    super(`"${name}" is not a statement file. Choose a PDF, CSV or Excel (.xls / .xlsx) statement.`);
    this.name = 'UnsupportedFileError';
  }
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** Reads a picked statement file into one table per sheet. Parsing happens entirely on the device. */
export async function readStatementFile(uri: string, name: string): Promise<Table[]> {
  const file = new File(uri);
  const ext = extensionOf(name);

  if (ext === 'csv' || ext === 'txt') {
    return [parseCsv(await file.text())];
  }

  if (ext === 'xls' || ext === 'xlsx') {
    // raw: keep text cells as text, so "05/11/2026" is never re-read as a US date.
    // Real Excel date cells stay as serial numbers, which parseStatementDate converts exactly.
    const workbook = XLSX.read(await file.bytes(), { type: 'array', raw: true });
    return workbook.SheetNames.map((sheetName) =>
      XLSX.utils.sheet_to_json<(string | number)[]>(workbook.Sheets[sheetName], {
        header: 1,
        raw: true,
        defval: '',
        blankrows: false,
      }),
    );
  }

  throw new UnsupportedFileError(name);
}
