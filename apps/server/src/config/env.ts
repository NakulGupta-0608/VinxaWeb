import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import type { ProviderStatus } from '@meetscribe/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env first, then allow local apps/server/.env overrides if present
const rootEnvPath = path.resolve(__dirname, '../../../../.env');
const localEnvPath = path.resolve(__dirname, '../../.env');

if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath, override: true });
}

const optionalNonEmptyString = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().url().optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    // External providers (optional at Milestone 1; enforced when respective phases run)
    SUPABASE_URL: optionalUrl,
    SUPABASE_ANON_KEY: optionalNonEmptyString,
    SUPABASE_SERVICE_ROLE_KEY: optionalNonEmptyString,

    STT_PROVIDER: z.enum(['deepgram', 'assemblyai']).default('deepgram'),
    DEEPGRAM_API_KEY: optionalNonEmptyString,
    DEEPGRAM_MODEL: z.string().default('nova-3'),
    ASSEMBLYAI_API_KEY: optionalNonEmptyString,
    ASSEMBLYAI_MODEL: z.string().default('universal-streaming-multilingual'),

    AI_PROVIDER: z.literal('gemini').default('gemini'),
    GEMINI_API_KEY: optionalNonEmptyString,
    GEMINI_MODEL: z.string().default('gemini-3.1-flash-lite'),
    GEMINI_EMBEDDING_MODEL: z.string().default('gemini-embedding-001'),
    GEMINI_EMBEDDING_DIMENSIONS: z.coerce.number().int().min(256).max(3072).default(768),

    WS_MAX_CONCURRENT_SESSIONS_PER_USER: z.coerce.number().int().min(1).max(10).default(2),
    WS_IDLE_TIMEOUT_MS: z.coerce.number().int().min(10000).max(600000).default(120000),
    PUBLIC_APP_URL: z.string().url().default('http://localhost:5173'),
    INTEGRATION_ENCRYPTION_KEY: optionalNonEmptyString,
  })
  .superRefine((data, ctx) => {
    const key = data.INTEGRATION_ENCRYPTION_KEY;
    if (key && !key.toLowerCase().startsWith('your-')) {
      const trimmed = key.trim();
      const isHex32 = /^[0-9a-fA-F]{64}$/.test(trimmed);
      const isBase64_32 =
        /^[A-Za-z0-9+/=]{43,44}$/.test(trimmed) && Buffer.from(trimmed, 'base64').length === 32;
      const isUtf8_32 = Buffer.from(trimmed, 'utf8').length === 32;

      if (!isHex32 && !isBase64_32 && !isUtf8_32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['INTEGRATION_ENCRYPTION_KEY'],
          message: 'Must be exactly 32 bytes (64 hex chars, 44-char base64, or 32-byte UTF-8).',
        });
      }
    }

    if (data.NODE_ENV === 'production') {
      if (!key) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['INTEGRATION_ENCRYPTION_KEY'],
          message: 'INTEGRATION_ENCRYPTION_KEY is required in production.',
        });
      }
      if (data.CORS_ORIGIN.includes('*')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGIN'],
          message: 'Wildcard CORS_ORIGIN (*) is forbidden in production.',
        });
      }
    }
  });

export type ServerEnv = z.infer<typeof envSchema>;

export function loadEnv(rawEnv: NodeJS.ProcessEnv = process.env): ServerEnv {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid server environment configuration:\n${formatted}`);
  }
  return result.data;
}

export const env: ServerEnv = loadEnv();

function isConfiguredValue(value: string | undefined): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return !lower.startsWith('your-') && !lower.includes('placeholder');
}

export function getProviderStatuses(config: ServerEnv = env): {
  stt: { selected: 'deepgram' | 'assemblyai'; status: ProviderStatus };
  ai: { selected: 'gemini'; status: ProviderStatus };
  db: { selected: 'supabase'; status: ProviderStatus };
} {
  const sttKey =
    config.STT_PROVIDER === 'deepgram' ? config.DEEPGRAM_API_KEY : config.ASSEMBLYAI_API_KEY;
  const dbReady =
    isConfiguredValue(config.SUPABASE_URL) && isConfiguredValue(config.SUPABASE_SERVICE_ROLE_KEY);

  return {
    stt: {
      selected: config.STT_PROVIDER,
      status: isConfiguredValue(sttKey) ? 'configured' : 'unconfigured',
    },
    ai: {
      selected: config.AI_PROVIDER,
      status: isConfiguredValue(config.GEMINI_API_KEY) ? 'configured' : 'unconfigured',
    },
    db: {
      selected: 'supabase',
      status: dbReady ? 'configured' : 'unconfigured',
    },
  };
}
