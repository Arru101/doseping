import crypto from 'crypto';
import { env } from '../config/env';

const AES_ALGO = 'aes-256-gcm';

function getEncryptionKey(): Buffer {
  const buf = Buffer.from(env.encryptionKeyHex, 'hex');
  if (buf.length !== 32) {
    return crypto.createHash('sha256').update(env.encryptionKeyHex).digest();
  }
  return buf;
}

/** Password hashing using Node built-in scrypt (zero native deps, memory-hard) */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

/** AES-256-GCM authenticated encryption-at-rest for sensitive tokens (ID refs, MFA secrets) */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(AES_ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  const [ivHex, authTagHex, dataHex] = payload.split(':');
  if (!ivHex || !authTagHex || !dataHex) {
    throw new Error('Invalid encrypted payload format');
  }
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(AES_ALGO, key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/** HMAC-SHA256 blind index for deduplicating encrypted Aadhaar/ID values without exposing raw ID */
export function computeBlindIndex(rawValue: string): string {
  const normalized = rawValue.replace(/\s+/g, '').toUpperCase();
  return crypto.createHmac('sha256', env.blindIndexKey).update(normalized).digest('hex');
}

/** Masks Aadhaar or government ID so only the last 4 characters are ever displayed or logged */
export function maskIdNumber(rawValue: string): string {
  const clean = rawValue.replace(/\s+/g, '');
  if (clean.length <= 4) return 'XXXX-' + clean;
  const last4 = clean.slice(-4);
  return `XXXX-XXXX-${last4}`;
}

// =============================================================================
// RFC 6238 TOTP MFA (pure Node crypto, base32 secret compatible with Authenticator apps)
// =============================================================================
const BASE32_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(byteLength = 20): string {
  const buf = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHA[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHA[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(encoded: string): Buffer {
  const clean = encoded.replace(/=+$/, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHA.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, stepOffset = 0): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter & 0xffffffff, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, candidate: string, window = 1): boolean {
  const token = candidate.trim();
  if (!/^\d{6}$/.test(token)) return false;
  for (let offset = -window; offset <= window; offset++) {
    if (generateTotpCode(secretBase32, offset) === token) {
      return true;
    }
  }
  return false;
}
