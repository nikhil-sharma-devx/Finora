// Password-protected Excel statements (banks email them encrypted). The fixture is an anonymised,
// SBI-style statement encrypted by msoffcrypto-tool — an independent implementation — with Agile
// AES-256/SHA-512; real bank files seen so far use Agile AES-128/SHA-1, which the same code path handles.
import { decryptOffice, isEncryptedOffice, OfficePasswordError, UnsupportedEncryptionError } from '../office-crypto';
import { parseStatement } from '../parse-statement';
import { workbookTables } from '../read-file';

jest.mock('expo-file-system', () => ({ File: class {} }));

// The app has no Node typings; read the binary fixture through Jest's real fs.
declare const __dirname: string;
const { readFileSync } = jest.requireActual('fs') as { readFileSync(path: string): Uint8Array };
const { join } = jest.requireActual('path') as { join(...parts: string[]): string };

const encrypted = new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'sbi-style-encrypted.xlsx')));
const PASSWORD = 'finora-test';

describe('office-crypto', () => {
  it('recognises an encrypted workbook and not a plain one', () => {
    expect(isEncryptedOffice(encrypted)).toBe(true);
    const plain = decryptOffice(encrypted, PASSWORD);
    expect(String.fromCharCode(plain[0], plain[1])).toBe('PK'); // an ordinary .xlsx (zip) after decryption
    expect(isEncryptedOffice(plain)).toBe(false);
    expect(isEncryptedOffice(new TextEncoder().encode('Date,Narration,Debit\n'))).toBe(false);
  });

  it('asks for a password, and rejects a wrong one', () => {
    expect(() => decryptOffice(encrypted, '')).toThrow(OfficePasswordError);
    try {
      decryptOffice(encrypted, 'not-the-password');
      throw new Error('accepted a wrong password');
    } catch (e) {
      expect(e).toBeInstanceOf(OfficePasswordError);
      expect((e as OfficePasswordError).incorrect).toBe(true);
    }
  });

  it('reports encryption it cannot open instead of failing obscurely', () => {
    // Same container, EncryptionInfo version changed to an unknown one.
    const tampered = encrypted.slice();
    const info = findStream(tampered);
    tampered[info] = 9;
    expect(() => decryptOffice(tampered, PASSWORD)).toThrow(UnsupportedEncryptionError);
  });

  it('opens the statement and imports every transaction with the right direction and amount', () => {
    expect(() => workbookTables(encrypted)).toThrow(OfficePasswordError);
    const parsed = parseStatement(workbookTables(encrypted, PASSWORD));
    expect(parsed?.lines.map((l) => [l.occurredOn, l.kind, l.amountMinor])).toEqual([
      ['2026-11-01', 'expense', 2000],
      ['2026-11-02', 'expense', 15000],
      ['2026-11-03', 'income', 25000],
      ['2026-11-04', 'expense', 50000],
      ['2026-11-05', 'income', 200000],
    ]);
    expect(parsed?.lines[0].description).toContain('Tea Stall');
    expect(parsed?.lines[4].reference).toBe('N123456789');
  });
});

/** Byte offset of the EncryptionInfo stream's version field (located by its known Agile header). */
function findStream(bytes: Uint8Array): number {
  for (let i = 0; i < bytes.length - 8; i++) {
    // version 4.4, flags 0x40
    if (bytes[i] === 4 && bytes[i + 1] === 0 && bytes[i + 2] === 4 && bytes[i + 3] === 0 && bytes[i + 4] === 0x40 && bytes[i + 5] === 0) return i;
  }
  throw new Error('EncryptionInfo not found');
}
