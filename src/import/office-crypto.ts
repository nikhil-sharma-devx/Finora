/**
 * Opens password-protected Excel (.xlsx) statements on the phone. Banks email
 * statements encrypted with the standard Office scheme ([MS-OFFCRYPTO]); the
 * spreadsheet library cannot open those, so they are decrypted here first and
 * the result handed to it as a normal file. Nothing leaves the phone.
 *
 * Supports "Agile" encryption (Office 2010 and later, what banks send today) and
 * the older "Standard" encryption (Office 2007). Legacy .xls (RC4) is not
 * supported and is reported as such.
 */
import { cbc, ecb } from '@noble/ciphers/aes.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2.js';
import * as XLSX from 'xlsx';

/** The file needs a password, or the one given is wrong. */
export class OfficePasswordError extends Error {
  readonly incorrect: boolean;
  constructor(incorrect: boolean) {
    super(incorrect ? 'That password is not correct.' : 'This file is password-protected.');
    this.name = 'OfficePasswordError';
    this.incorrect = incorrect;
  }
}

/** Encrypted in a way Finora cannot open (for example an old .xls protected with RC4). */
export class UnsupportedEncryptionError extends Error {
  constructor() {
    super('This file uses an old type of password protection Finora cannot open. Download the statement as .xlsx, CSV or PDF instead.');
    this.name = 'UnsupportedEncryptionError';
  }
}

type HashFn = (data: Uint8Array) => Uint8Array;
const HASHES: Record<string, HashFn> = { SHA1: sha1, 'SHA-1': sha1, SHA256: sha256, 'SHA-256': sha256, SHA384: sha384, 'SHA-384': sha384, SHA512: sha512, 'SHA-512': sha512 };

const CFB_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const SEGMENT = 4096;

// Block keys from [MS-OFFCRYPTO] 2.3.4.13.
const BLOCK_VERIFIER_INPUT = Uint8Array.of(0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79);
const BLOCK_VERIFIER_VALUE = Uint8Array.of(0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e);
const BLOCK_KEY_VALUE = Uint8Array.of(0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function le32(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}

function utf16le(text: string): Uint8Array {
  const b = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    b[i * 2] = c & 0xff;
    b[i * 2 + 1] = c >> 8;
  }
  return b;
}

function base64(text: string): Uint8Array {
  const bin = globalThis.atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Truncates or pads (with `pad`) to exactly `length` bytes. */
function fit(bytes: Uint8Array, length: number, pad: number): Uint8Array {
  if (bytes.length >= length) return bytes.slice(0, length);
  const out = new Uint8Array(length).fill(pad);
  out.set(bytes);
  return out;
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** H0 = H(salt + password), then `spinCount` rounds of H(iterator + H). */
function spunPasswordHash(hash: HashFn, salt: Uint8Array, password: string, spinCount: number): Uint8Array {
  let h = hash(concat(salt, utf16le(password)));
  const buf = new Uint8Array(4 + h.length);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < spinCount; i++) {
    view.setUint32(0, i, true);
    buf.set(h, 4);
    h = hash(buf);
  }
  return h;
}

function readStream(cfb: ReturnType<typeof XLSX.CFB.read>, name: string): Uint8Array | null {
  const entry = XLSX.CFB.find(cfb, name);
  if (!entry?.content) return null;
  const c = entry.content as unknown;
  return c instanceof Uint8Array ? c : Uint8Array.from(c as ArrayLike<number>);
}

/** True when the bytes are an encrypted Office document (an OLE container with an EncryptionInfo stream). */
export function isEncryptedOffice(bytes: Uint8Array): boolean {
  if (bytes.length < 8 || CFB_MAGIC.some((b, i) => bytes[i] !== b)) return false;
  try {
    const cfb = XLSX.CFB.read(bytes, { type: 'array' });
    return readStream(cfb, 'EncryptionInfo') !== null && readStream(cfb, 'EncryptedPackage') !== null;
  } catch {
    return false;
  }
}

function packageSize(pkg: Uint8Array): number {
  const view = new DataView(pkg.buffer, pkg.byteOffset, 8);
  return view.getUint32(0, true) + view.getUint32(4, true) * 2 ** 32;
}

// ---------------------------------------------------------------- Agile (version 4.4, XML descriptor)

function attr(xml: string, element: string, name: string): string {
  // The first <element ...> tag (namespace prefixes allowed) and its attribute.
  const tag = new RegExp(`<(?:\\w+:)?${element}\\b[^>]*>`).exec(xml)?.[0];
  const value = tag && new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
  if (value === undefined) throw new UnsupportedEncryptionError();
  return value;
}

function hashFor(name: string): HashFn {
  const fn = HASHES[name.toUpperCase()];
  if (!fn) throw new UnsupportedEncryptionError();
  return fn;
}

function aesCbcDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  return cbc(key, iv, { disablePadding: true }).decrypt(data);
}

function decryptAgile(info: Uint8Array, pkg: Uint8Array, password: string): Uint8Array {
  const xml = new TextDecoder('utf-8').decode(info.subarray(8));
  if (!/keyEncryptor\/password/.test(xml)) throw new UnsupportedEncryptionError(); // certificate-only encryption
  if (attr(xml, 'keyData', 'cipherAlgorithm') !== 'AES' || attr(xml, 'keyData', 'cipherChaining') !== 'ChainingModeCBC') {
    throw new UnsupportedEncryptionError();
  }

  // The password key encryptor: derive a key from the password, check it, and unwrap the file key.
  const ke = (name: string) => attr(xml, 'encryptedKey', name);
  const keHash = hashFor(ke('hashAlgorithm'));
  const keKeyBytes = Number(ke('keyBits')) / 8;
  const keBlock = Number(ke('blockSize'));
  const keSalt = base64(ke('saltValue'));
  const h = spunPasswordHash(keHash, keSalt, password, Number(ke('spinCount')));
  const derive = (blockKey: Uint8Array) => fit(keHash(concat(h, blockKey)), keKeyBytes, 0x36);
  const iv = fit(keSalt, keBlock, 0x36);

  const hashSize = Number(ke('hashSize'));
  const verifierInput = aesCbcDecrypt(derive(BLOCK_VERIFIER_INPUT), iv, base64(ke('encryptedVerifierHashInput')));
  const verifierValue = aesCbcDecrypt(derive(BLOCK_VERIFIER_VALUE), iv, base64(ke('encryptedVerifierHashValue')));
  const saltSize = Number(ke('saltSize'));
  if (!equal(keHash(verifierInput.subarray(0, saltSize)).subarray(0, hashSize), verifierValue.subarray(0, hashSize))) {
    throw new OfficePasswordError(true);
  }
  const fileKey = aesCbcDecrypt(derive(BLOCK_KEY_VALUE), iv, base64(ke('encryptedKeyValue'))).subarray(0, Number(attr(xml, 'keyData', 'keyBits')) / 8);

  // The package: 8-byte size, then 4096-byte segments, each with IV = H(keyData salt + segment index).
  const kdHash = hashFor(attr(xml, 'keyData', 'hashAlgorithm'));
  const kdSalt = base64(attr(xml, 'keyData', 'saltValue'));
  const kdBlock = Number(attr(xml, 'keyData', 'blockSize'));
  const size = packageSize(pkg);
  const body = pkg.subarray(8);
  const out = new Uint8Array(Math.ceil(body.length / SEGMENT) * SEGMENT);
  for (let i = 0, at = 0; at < body.length; i++, at += SEGMENT) {
    const segment = body.subarray(at, Math.min(at + SEGMENT, body.length));
    const segIv = fit(kdHash(concat(kdSalt, le32(i))), kdBlock, 0x36);
    // Segments are whole blocks; a short tail is padded by the writer, so decrypt what is a block multiple.
    const whole = segment.subarray(0, segment.length - (segment.length % kdBlock));
    out.set(aesCbcDecrypt(fileKey, segIv, whole), at);
  }
  return out.subarray(0, size);
}

// ---------------------------------------------------------------- Standard (versions 2/3/4 . 2, binary header)

function decryptStandard(info: Uint8Array, pkg: Uint8Array, password: string): Uint8Array {
  const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
  const headerSize = view.getUint32(8, true);
  const header = 12; // EncryptionHeader starts after version (4), flags (4) and header size (4)
  const algId = view.getUint32(header + 8, true);
  const keyBits = view.getUint32(header + 16, true);
  // AES-128/192/256 only (0x660E/0x660F/0x6610); RC4 (0x6801) is the legacy scheme.
  if (![0x660e, 0x660f, 0x6610].includes(algId)) throw new UnsupportedEncryptionError();
  const verifier = header + headerSize;
  const saltSize = view.getUint32(verifier, true);
  const salt = info.subarray(verifier + 4, verifier + 4 + saltSize);
  const encVerifier = info.subarray(verifier + 4 + saltSize, verifier + 20 + saltSize);
  const verifierHashSize = view.getUint32(verifier + 20 + saltSize, true);
  const encVerifierHash = info.subarray(verifier + 24 + saltSize, verifier + 24 + saltSize + 32);

  // [MS-OFFCRYPTO] 2.3.4.7: SHA-1 password hash, 50,000 rounds, then the X1/X2 derivation.
  const h = sha1(concat(spunPasswordHash(sha1, salt, password, 50_000), le32(0)));
  const xor = (fill: number) => {
    const b = new Uint8Array(64).fill(fill);
    for (let i = 0; i < h.length; i++) b[i] ^= h[i];
    return sha1(b);
  };
  const key = concat(xor(0x36), xor(0x5c)).subarray(0, keyBits / 8);

  const aes = ecb(key, { disablePadding: true });
  const plainVerifier = aes.decrypt(encVerifier);
  const plainHash = aes.decrypt(encVerifierHash).subarray(0, verifierHashSize);
  if (!equal(sha1(plainVerifier), plainHash)) throw new OfficePasswordError(true);

  const body = pkg.subarray(8);
  const whole = body.subarray(0, body.length - (body.length % 16));
  return ecb(key, { disablePadding: true }).decrypt(whole).subarray(0, packageSize(pkg));
}

/**
 * Decrypts a password-protected Office file and returns the plain document
 * (an .xlsx zip). Throws OfficePasswordError when the password is missing or
 * wrong, UnsupportedEncryptionError for schemes Finora cannot open.
 */
export function decryptOffice(bytes: Uint8Array, password: string): Uint8Array {
  const cfb = XLSX.CFB.read(bytes, { type: 'array' });
  const info = readStream(cfb, 'EncryptionInfo');
  const pkg = readStream(cfb, 'EncryptedPackage');
  if (!info || !pkg) throw new UnsupportedEncryptionError();
  if (password === '') throw new OfficePasswordError(false);
  const major = info[0] | (info[1] << 8);
  const minor = info[2] | (info[3] << 8);
  if (major === 4 && minor === 4) return decryptAgile(info, pkg, password);
  if ((major === 2 || major === 3 || major === 4) && minor === 2) return decryptStandard(info, pkg, password);
  throw new UnsupportedEncryptionError();
}
