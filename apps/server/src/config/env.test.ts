import { describe, expect, it } from 'vitest';
import { getProviderStatuses, loadEnv } from './env.js';

describe('server environment validation', () => {
  it('loads valid defaults when optional provider keys are omitted', () => {
    const parsed = loadEnv({
      NODE_ENV: 'test',
      PORT: '4000',
      CORS_ORIGIN: 'http://localhost:5173',
    });

    expect(parsed.PORT).toBe(4000);
    expect(parsed.STT_PROVIDER).toBe('deepgram');

    const providers = getProviderStatuses(parsed);
    expect(providers.stt.status).toBe('unconfigured');
    expect(providers.ai.status).toBe('unconfigured');
    expect(providers.db.status).toBe('unconfigured');
  });

  it('rejects invalid port numbers', () => {
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        PORT: '99999',
      }),
    ).toThrow(/Invalid server environment configuration/);
  });

  it('marks providers configured only when non-placeholder keys are supplied', () => {
    const parsed = loadEnv({
      NODE_ENV: 'test',
      DEEPGRAM_API_KEY: 'your-deepgram-api-key',
      GEMINI_API_KEY: 'real-looking-key-123',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-123',
    });

    const providers = getProviderStatuses(parsed);
    expect(providers.stt.status).toBe('unconfigured');
    expect(providers.ai.status).toBe('configured');
    expect(providers.db.status).toBe('configured');
  });
});
