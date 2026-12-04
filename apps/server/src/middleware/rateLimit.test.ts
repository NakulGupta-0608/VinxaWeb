import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandlerMiddleware } from './errorHandler.js';
import { createRateLimiter } from './rateLimit.js';

describe('createRateLimiter middleware', () => {
  it('allows requests up to the limit and responds 429 afterwards', async () => {
    const app = express();
    app.use(
      '/limited',
      createRateLimiter({
        windowMs: 60_000,
        maxRequests: 2,
        keyGenerator: () => 'fixed-client',
      }),
    );
    app.get('/limited', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandlerMiddleware);

    const res1 = await request(app).get('/limited');
    const res2 = await request(app).get('/limited');
    const res3 = await request(app).get('/limited');

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res3.status).toBe(429);
    expect((res3.body as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
  });
});
