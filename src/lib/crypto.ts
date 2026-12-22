import type { AuthRecord, EncryptedBlob, WrappedKeyBlock } from '../types/erp';

export const PASSWORD_ITERATIONS = 310000;

const te = new TextEncoder();
const td = new TextDecoder();

export const b64 = {
  enc(buf: ArrayBuffer | Uint8Array): string {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return btoa(s);
  },
  dec(str: string): Uint8Array {
    const bin = atob(str);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
};

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveBits']);
  const result = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: PASSWORD_ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return bytesToHex(new Uint8Array(result));
}

export function hashesMatch(left: string, right: string): boolean {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

export async function deriveKek(secret: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', te.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function wrapDek(rawDek: Uint8Array, secret: string): Promise<WrappedKeyBlock> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const kek = await deriveKek(secret, salt, PASSWORD_ITERATIONS);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, rawDek as BufferSource);
  return { salt: b64.enc(salt), iv: b64.enc(iv), ct: b64.enc(ct), iter: PASSWORD_ITERATIONS };
}

export async function unwrapDek(block: WrappedKeyBlock, secret: string): Promise<Uint8Array> {
  const kek = await deriveKek(secret, b64.dec(block.salt), block.iter || PASSWORD_ITERATIONS);
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64.dec(block.iv) as BufferSource },
    kek,
    b64.dec(block.ct) as BufferSource
  );
  return new Uint8Array(raw);
}

export function importDek(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptString(text: string, key: CryptoKey): Promise<EncryptedBlob> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(text));
  return { v: 1, iv, ct };
}

export async function decryptString(blob: EncryptedBlob, key: CryptoKey): Promise<string> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: blob.iv as BufferSource },
    key,
    blob.ct
  );
  return td.decode(plain);
}

export function generateRecoveryKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let s = '';
  for (const b of bytes) s += alphabet[b % 32];
  return s.match(/.{4}/g)?.join('-') || s;
}

export function normalizeRecoveryKey(s: string): string {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function buildAuthRecord(password: string, rawDek: Uint8Array): Promise<{ record: AuthRecord; recoveryKey: string }> {
  const recoveryKey = generateRecoveryKey();
  const record: AuthRecord = {
    version: 2,
    createdAt: new Date().toISOString(),
    pw: await wrapDek(rawDek, password),
    recovery: await wrapDek(rawDek, normalizeRecoveryKey(recoveryKey)),
    failed: 0,
    lockUntil: 0
  };
  return { record, recoveryKey };
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}

export function evaluatePasswordStrength(pw: string): PasswordStrength {
  if (!pw) return { score: 0, label: 'أدخل كلمة مرور' };
  let pts = 0;
  if (pw.length >= 8) pts += 1;
  if (pw.length >= 12) pts += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) pts += 1;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) pts += 1;
  const score = Math.min(4, pts) as 0 | 1 | 2 | 3 | 4;
  const labels: Record<number, string> = {
    0: 'ضعيفة جداً',
    1: 'ضعيفة',
    2: 'متوسطة',
    3: 'جيدة',
    4: 'قوية'
  };
  return { score, label: labels[score] };
}
