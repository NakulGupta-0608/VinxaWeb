import { AppError } from '../../utils/errors.js';
import { validateOutboundWebhookUrl } from '../../utils/ssrf.js';
import type { OutboundRequestOptions } from './types.js';

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BASE_RETRY_DELAY_MS = 300;
const MAX_STORED_RESPONSE_CHARS = 2_000;

export interface RetryHttpResponse {
  ok: boolean;
  statusCode: number | null;
  bodyText: string | null;
  attemptCount: number;
  latencyMs: number;
  errorMessage: string | null;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

function truncateBody(text: string | null): string | null {
  if (!text) return null;
  if (text.length <= MAX_STORED_RESPONSE_CHARS) return text;
  return `${text.slice(0, MAX_STORED_RESPONSE_CHARS)}...[truncated]`;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

/**
 * Executes an outbound HTTP request with SSRF validation, manual redirect rejection,
 * 10-second timeout, and exponential backoff retries on 429/5xx/network failures.
 */
export async function executeWebhookHttp(
  url: string,
  init: {
    method: 'GET' | 'POST';
    headers: Record<string, string>;
    body?: string;
  },
  options: OutboundRequestOptions = {},
): Promise<RetryHttpResponse> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const baseDelayMs = Math.max(0, options.baseRetryDelayMs ?? DEFAULT_BASE_RETRY_DELAY_MS);
  const timeoutMs = Math.max(500, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let validatedUrl: URL;
  try {
    validatedUrl = await validateOutboundWebhookUrl(url, {
      requireHttps: options.requireHttps ?? true,
      lookup: options.lookup,
    });
  } catch (err) {
    if (err instanceof AppError) {
      return {
        ok: false,
        statusCode: null,
        bodyText: null,
        attemptCount: 0,
        latencyMs: 0,
        errorMessage: err.message,
      };
    }
    throw err;
  }

  const startedAt = Date.now();
  let lastStatus: number | null = null;
  let lastBody: string | null = null;
  let lastError: string | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchImpl(validatedUrl.toString(), {
        method: init.method,
        headers: init.headers,
        body: init.body,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });

      lastStatus = response.status;

      // Reject open redirects to prevent SSRF bypass to internal hosts.
      if (response.status >= 300 && response.status < 400) {
        return {
          ok: false,
          statusCode: response.status,
          bodyText: null,
          attemptCount: attempt,
          latencyMs: Date.now() - startedAt,
          errorMessage:
            'Outbound integration endpoint attempted an HTTP redirect, which is blocked.',
        };
      }

      const rawText = await response.text();
      lastBody = truncateBody(rawText);

      if (response.ok) {
        return {
          ok: true,
          statusCode: response.status,
          bodyText: lastBody,
          attemptCount: attempt,
          latencyMs: Date.now() - startedAt,
          errorMessage: null,
        };
      }

      lastError = `Upstream responded with HTTP ${response.status}.`;
      if (!isRetryableStatus(response.status) || attempt === maxAttempts) {
        return {
          ok: false,
          statusCode: response.status,
          bodyText: lastBody,
          attemptCount: attempt,
          latencyMs: Date.now() - startedAt,
          errorMessage: lastError,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling integration.';
      if (attempt === maxAttempts) {
        return {
          ok: false,
          statusCode: lastStatus,
          bodyText: lastBody,
          attemptCount: attempt,
          latencyMs: Date.now() - startedAt,
          errorMessage: lastError,
        };
      }
    }

    const backoffMs = baseDelayMs * Math.pow(2, attempt - 1);
    await sleep(backoffMs);
  }

  return {
    ok: false,
    statusCode: lastStatus,
    bodyText: lastBody,
    attemptCount: maxAttempts,
    latencyMs: Date.now() - startedAt,
    errorMessage: lastError ?? 'Integration request failed.',
  };
}
