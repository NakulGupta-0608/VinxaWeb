import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ApiErrorEnvelopeSchema, HealthResponseSchema } from '@meetscribe/shared';
import { createApp } from '../app.js';

describe('API v1 health and error handling', () => {
  const app = createApp();

  it('GET /api/v1/health returns a valid health response with X-Request-Id', async () => {
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();

    const parsed = HealthResponseSchema.parse(res.body);
    expect(parsed.status).toBe('ok');
    expect(parsed.service).toBe('meetscribe-server');
    expect(['deepgram', 'assemblyai']).toContain(parsed.providers.stt.selected);
  });

  it('returns standardized 404 error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBeTruthy();

    const parsed = ApiErrorEnvelopeSchema.parse(res.body);
    expect(parsed.error.code).toBe('NOT_FOUND');
    expect(parsed.error.requestId).toBe(res.headers['x-request-id']);
  });
});
