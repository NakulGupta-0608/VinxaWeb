import { describe, expect, it } from 'vitest';
import { formatLogEntry, redactLogMeta } from './logger.js';

describe('structured logger', () => {
  it('redacts sensitive fields recursively', () => {
    const redacted = redactLogMeta({
      requestId: 'req_123',
      headers: {
        Authorization: 'Bearer secret-jwt',
      },
      nested: [{ apiKey: 'dg_live_123', ok: true }],
    }) as Record<string, unknown>;

    expect(redacted['requestId']).toBe('req_123');
    expect((redacted['headers'] as Record<string, unknown>)['Authorization']).toBe('[REDACTED]');
    expect((redacted['nested'] as Array<Record<string, unknown>>)[0]?.['apiKey']).toBe(
      '[REDACTED]',
    );
    expect((redacted['nested'] as Array<Record<string, unknown>>)[0]?.['ok']).toBe(true);
  });

  it('produces valid JSON structured log lines', () => {
    const line = formatLogEntry('info', 'HTTP request completed', {
      statusCode: 200,
      token: 'should-hide',
    });
    const parsed = JSON.parse(line) as {
      level: string;
      service: string;
      message: string;
      meta: { statusCode: number; token: string };
    };

    expect(parsed.level).toBe('info');
    expect(parsed.service).toBe('meetscribe-server');
    expect(parsed.message).toBe('HTTP request completed');
    expect(parsed.meta.statusCode).toBe(200);
    expect(parsed.meta.token).toBe('[REDACTED]');
  });
});
