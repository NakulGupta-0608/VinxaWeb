import { describe, expect, it } from 'vitest';
import {
  ApiErrorEnvelopeSchema,
  HealthResponseSchema,
  PaginationQuerySchema,
  UuidSchema,
} from './contracts.js';

describe('@meetscribe/shared contracts', () => {
  it('validates a valid health response payload', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      service: 'meetscribe-server',
      environment: 'development',
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12.4,
      providers: {
        stt: { selected: 'deepgram', status: 'unconfigured' },
        ai: { selected: 'gemini', status: 'unconfigured' },
        db: { selected: 'supabase', status: 'unconfigured' },
      },
    });

    expect(parsed.status).toBe('ok');
    expect(parsed.providers.stt.selected).toBe('deepgram');
  });

  it('validates a standard API error envelope', () => {
    const parsed = ApiErrorEnvelopeSchema.parse({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found',
        requestId: 'req_1234',
      },
    });

    expect(parsed.error.code).toBe('NOT_FOUND');
  });

  it('validates pagination defaults and UUID format', () => {
    const page = PaginationQuerySchema.parse({});
    expect(page).toEqual({ limit: 20, offset: 0 });
    expect(UuidSchema.safeParse('not-a-uuid').success).toBe(false);
    expect(UuidSchema.safeParse('6f3e42a1-9f22-4c8d-9b11-1234567890ab').success).toBe(true);
  });
});
