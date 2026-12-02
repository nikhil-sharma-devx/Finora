import { File } from 'expo-file-system';
import * as XLSX from 'xlsx';

import { parseCsv } from './csv';
import { decryptOffice, isEncryptedOffice } from './office-crypto';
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

/**
 * Turns spreadsheet bytes into one table per sheet. Password-protected
 * workbooks are decrypted first with `password` (OfficePasswordError if it is
 * missing or wrong). Everything happens on the device.
 */
export function workbookTables(bytes: Uint8Array, password?: string): Table[] {
  const plain = isEncryptedOffice(bytes) ? decryptOffice(bytes, password ?? '') : bytes;
  // raw: keep text cells as text, so "05/11/2026" is never re-read as a US date.
  // Real Excel date cells stay as serial numbers, which parseStatementDate converts exactly.
  const workbook = XLSX.read(plain, { type: 'array', raw: true });
  return workbook.SheetNames.map((sheetName) =>
    XLSX.utils.sheet_to_json<(string | number)[]>(workbook.Sheets[sheetName], {
      header: 1,
      raw: true,
      defval: '',
      blankrows: false,
    }),
  );
}

/** Reads a picked statement file into one table per sheet. Parsing happens entirely on the device. */
export async function readStatementFile(uri: string, name: string, password?: string): Promise<Table[]> {
  const file = new File(uri);
  const ext = extensionOf(name);
  const bytes = await file.bytes();

  // Banks sometimes send a protected workbook under a .xls or even .csv name: go by the contents.
  if (isEncryptedOffice(bytes) || ext === 'xls' || ext === 'xlsx') return workbookTables(bytes, password);
  if (ext === 'csv' || ext === 'txt') return [parseCsv(new TextDecoder('utf-8').decode(bytes))];
  throw new UnsupportedFileError(name);
}
