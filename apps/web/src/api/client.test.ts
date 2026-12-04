import { describe, expect, it, vi } from 'vitest';
import { HealthResponseSchema } from '@meetscribe/shared';
import { ApiClientError, apiRequest } from './client';

describe('apiRequest', () => {
  it('parses valid JSON responses against the Zod schema', async () => {
    const mockPayload = {
      status: 'ok',
      service: 'meetscribe-server',
      environment: 'development',
      timestamp: '2026-12-04T12:00:00.000Z',
      uptimeSeconds: 4.5,
      providers: {
        stt: { selected: 'deepgram', status: 'unconfigured' },
        ai: { selected: 'gemini', status: 'unconfigured' },
        db: { selected: 'supabase', status: 'unconfigured' },
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const data = await apiRequest('/health', HealthResponseSchema);
    expect(data.status).toBe('ok');
    expect(data.providers.stt.selected).toBe('deepgram');

    vi.unstubAllGlobals();
  });

  it('throws ApiClientError with parsed envelope on HTTP errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'NOT_FOUND',
              message: 'Route not found',
              requestId: 'req_abc123',
            },
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(apiRequest('/missing', HealthResponseSchema)).rejects.toMatchObject({
      name: ApiClientError.name,
      status: 404,
      code: 'NOT_FOUND',
      requestId: 'req_abc123',
    });

    vi.unstubAllGlobals();
  });
});
