import { env } from '../config/env.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const REDACTED_KEYS = new Set([
  'authorization',
  'accesstoken',
  'access_token',
  'apikey',
  'api_key',
  'apitoken',
  'api_token',
  'pat',
  'secret',
  'token',
  'password',
  'credentials',
  'encrypted_credentials',
  'encryptedcredentials',
  'integration_encryption_key',
  'share_token',
]);

export function redactLogMeta(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactLogMeta(item));
  }

  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactLogMeta(entry);
      }
    }
    return out;
  }

  return value;
}

export function formatLogEntry(
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
): string {
  const sanitizedMeta = meta ? (redactLogMeta(meta) as Record<string, unknown>) : undefined;
  return JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service: 'meetscribe-server',
    message,
    ...(sanitizedMeta && Object.keys(sanitizedMeta).length > 0 ? { meta: sanitizedMeta } : {}),
  });
}

function shouldLog(level: LogLevel, configuredLevel: LogLevel = env.LOG_LEVEL): boolean {
  if (env.NODE_ENV === 'test' && level !== 'error') {
    return false;
  }
  return LEVEL_PRIORITY[level] >= LEVEL_PRIORITY[configuredLevel];
}

export const logger = {
  debug(message: string, meta?: Record<string, unknown>): void {
    if (shouldLog('debug')) {
      console.debug(formatLogEntry('debug', message, meta));
    }
  },
  info(message: string, meta?: Record<string, unknown>): void {
    if (shouldLog('info')) {
      console.info(formatLogEntry('info', message, meta));
    }
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    if (shouldLog('warn')) {
      console.warn(formatLogEntry('warn', message, meta));
    }
  },
  error(message: string, meta?: Record<string, unknown>): void {
    if (shouldLog('error')) {
      console.error(formatLogEntry('error', message, meta));
    }
  },
};
