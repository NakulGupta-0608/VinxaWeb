import crypto from 'node:crypto';
import { AppError } from './errors.js';

const AES_ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_BYTES = 32;
const PAYLOAD_PREFIX = 'v1';

/**
 * Decodes a 256-bit (32-byte) key encoded as 64 hex chars, base64, or raw 32-byte UTF-8.
 */
export function parseEncryptionKey(rawKey: string | undefined): Buffer {
  if (!rawKey || rawKey.trim() === '') {
    throw new AppError({
      statusCode: 503,
      code: 'PROVIDER_UNCONFIGURED',
      message: 'INTEGRATION_ENCRYPTION_KEY is not configured on the server.',
    });
  }

  const trimmed = rawKey.trim();

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }

  // Standard 32-byte base64 strings decode to 32 bytes cleanly
  if (/^[A-Za-z0-9+/=]{43,44}$/.test(trimmed)) {
    const decoded = Buffer.from(trimmed, 'base64');
    if (decoded.length === KEY_BYTES) {
      return decoded;
    }
  }

  const utf8 = Buffer.from(trimmed, 'utf8');
  if (utf8.length === KEY_BYTES) {
    return utf8;
  }

  throw new AppError({
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message:
      'INTEGRATION_ENCRYPTION_KEY must represent exactly 32 bytes (64 hex chars, 44-char base64, or 32-byte UTF-8).',
  });
}

export function isValidEncryptionKey(rawKey: string | undefined): boolean {
  if (!rawKey) return false;
  try {
    return parseEncryptionKey(rawKey).length === KEY_BYTES;
  } catch {
    return false;
  }
}

export function encryptSecret(plaintext: string, rawKey: string | undefined): string {
  const key = parseEncryptionKey(rawKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    PAYLOAD_PREFIX,
    iv.toString('hex'),
    authTag.toString('hex'),
    encrypted.toString('hex'),
  ].join(':');
}

export function decryptSecret(payload: string, rawKey: string | undefined): string {
  const key = parseEncryptionKey(rawKey);
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PAYLOAD_PREFIX) {
    throw new AppError({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Stored integration credentials have an invalid envelope format.',
    });
  }

  const [, ivHex, tagHex, cipherHex] = parts;
  if (!ivHex || !tagHex || !cipherHex) {
    throw new AppError({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Stored integration credentials are corrupted.',
    });
  }

  try {
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(tagHex, 'hex');
    const ciphertext = Buffer.from(cipherHex, 'hex');

    const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new AppError({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Failed to decrypt integration credentials.',
    });
  }
}

export function maskCredentialHint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) {
    return '••••••••';
  }
  return `••••••••${trimmed.slice(-4)}`;
}
