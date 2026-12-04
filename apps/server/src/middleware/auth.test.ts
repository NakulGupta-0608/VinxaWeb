import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ApiErrorEnvelopeSchema } from '@meetscribe/shared';
import { createRequireAuth } from './auth.js';
import { errorHandlerMiddleware } from './errorHandler.js';
import { requestIdMiddleware } from './requestId.js';

function createAuthTestApp(verifier: Parameters<typeof createRequireAuth>[0]): express.Express {
  const app = express();
  app.use(requestIdMiddleware);
  app.get('/protected', createRequireAuth(verifier), (req, res) => {
    res.status(200).json({ userId: req.auth?.userId, email: req.auth?.email });
  });
  app.use(errorHandlerMiddleware);
  return app;
}

describe('requireAuth middleware', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const app = createAuthTestApp(() => Promise.resolve({ id: 'user-1' }));
    const res = await request(app).get('/protected');

    expect(res.status).toBe(401);
    const parsed = ApiErrorEnvelopeSchema.parse(res.body);
    expect(parsed.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 when Authorization header does not use Bearer scheme', async () => {
    const app = createAuthTestApp(() => Promise.resolve({ id: 'user-1' }));
    const res = await request(app).get('/protected').set('Authorization', 'Basic abc123');

    expect(res.status).toBe(401);
    const parsed = ApiErrorEnvelopeSchema.parse(res.body);
    expect(parsed.error.code).toBe('UNAUTHORIZED');
  });

  it('returns 401 when token verifier returns null', async () => {
    const app = createAuthTestApp(() => Promise.resolve(null));
    const res = await request(app).get('/protected').set('Authorization', 'Bearer expired-token');

    expect(res.status).toBe(401);
    const parsed = ApiErrorEnvelopeSchema.parse(res.body);
    expect(parsed.error.code).toBe('UNAUTHORIZED');
  });

  it('attaches auth context when token is valid', async () => {
    const app = createAuthTestApp((token) =>
      Promise.resolve(
        token === 'valid-jwt' ? { id: 'user-uuid-1', email: 'dev@meetscribe.ai' } : null,
      ),
    );

    const res = await request(app).get('/protected').set('Authorization', 'Bearer valid-jwt');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      userId: 'user-uuid-1',
      email: 'dev@meetscribe.ai',
    });
  });
});
