import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, parseEncryptionKey } from './crypto.js';
import { redactLogMeta } from './logger.js';
import { isPrivateOrReservedIp, validateOutboundWebhookUrl } from './ssrf.js';

const HEX_KEY = crypto.randomBytes(32).toString('hex');
const BASE64_KEY = crypto.randomBytes(32).toString('base64');
const UTF8_KEY = '12345678901234567890123456789012';

describe('AES-256-GCM integration credential encryption', () => {
  it('supports hex, base64, and 32-byte UTF-8 keys and randomizes IVs', () => {
    for (const key of [HEX_KEY, BASE64_KEY, UTF8_KEY]) {
      expect(parseEncryptionKey(key).length).toBe(32);

      const plaintext = JSON.stringify({
        usernameOrEmail: 'dev@acme.com',
        apiToken: 'secret-token-value',
      });
      const cipherA = encryptSecret(plaintext, key);
      const cipherB = encryptSecret(plaintext, key);

      expect(cipherA).not.toEqual(cipherB);
      expect(cipherA).not.toContain('secret-token-value');
      expect(decryptSecret(cipherA, key)).toBe(plaintext);
      expect(decryptSecret(cipherB, key)).toBe(plaintext);
    }
  });

  it('rejects tampered ciphertexts and malformed keys', () => {
    const encrypted = encryptSecret('top-secret', HEX_KEY);
    const tampered = `${encrypted.slice(0, -2)}00`;

    expect(() => decryptSecret(tampered, HEX_KEY)).toThrow(/Failed to decrypt/);
    expect(() => encryptSecret('top-secret', 'too-short')).toThrow(/exactly 32 bytes/);
    expect(() => encryptSecret('top-secret', undefined)).toThrow(/not configured/);
  });

  it('redacts sensitive credential fields from log metadata', () => {
    const sanitized = redactLogMeta({
      authorization: 'Bearer abc',
      apiToken: 'pat-secret',
      encryptedCredentials: 'v1:aa:bb:cc',
      nested: { credentials: 'raw', safeField: 'visible' },
    }) as Record<string, unknown>;

    expect(sanitized['authorization']).toBe('[REDACTED]');
    expect(sanitized['apiToken']).toBe('[REDACTED]');
    expect(sanitized['encryptedCredentials']).toBe('[REDACTED]');
    expect((sanitized['nested'] as Record<string, unknown>)['credentials']).toBe('[REDACTED]');
    expect((sanitized['nested'] as Record<string, unknown>)['safeField']).toBe('visible');
  });
});

describe('SSRF outbound webhook URL validation', () => {
  it('identifies private, loopback, link-local, and mapped IPv6 addresses', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('10.20.30.40')).toBe(true);
    expect(isPrivateOrReservedIp('172.16.5.4')).toBe(true);
    expect(isPrivateOrReservedIp('192.168.1.50')).toBe(true);
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true);
    expect(isPrivateOrReservedIp('::1')).toBe(true);
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true);
    expect(isPrivateOrReservedIp('fc00::1234')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true);

    expect(isPrivateOrReservedIp('52.82.100.12')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
  });

  it('rejects non-HTTPS URLs, metadata hosts, private IPs, and DNS rebinding', async () => {
    await expect(validateOutboundWebhookUrl('http://acme.atlassian.net')).rejects.toThrow(/HTTPS/);
    await expect(validateOutboundWebhookUrl('https://localhost/rest')).rejects.toThrow(
      /Blocked internal/,
    );
    await expect(
      validateOutboundWebhookUrl('https://169.254.169.254/latest/meta-data'),
    ).rejects.toThrow(/Private, loopback, or link-local/);
    await expect(
      validateOutboundWebhookUrl('https://user:pass@acme.atlassian.net'),
    ).rejects.toThrow(/credentials/);

    // Simulate DNS resolving a domain to AWS/GCP IMDS link-local IP
    await expect(
      validateOutboundWebhookUrl('https://evil-rebind.example.com', {
        lookup: () => Promise.resolve([{ address: '169.254.169.254', family: 4 }]),
      }),
    ).rejects.toThrow(/private, loopback, or metadata IP/);
  });

  it('accepts valid HTTPS integration URLs resolving to public IPs', async () => {
    const parsed = await validateOutboundWebhookUrl('https://acme.atlassian.net/', {
      lookup: () => Promise.resolve([{ address: '104.192.141.1', family: 4 }]),
    });
    expect(parsed.origin).toBe('https://acme.atlassian.net');
  });
});
