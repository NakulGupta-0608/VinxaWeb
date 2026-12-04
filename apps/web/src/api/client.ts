import type { z } from 'zod';
import { ApiErrorEnvelopeSchema } from '@meetscribe/shared';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(options: { status: number; code: string; message: string; requestId?: string }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.status = options.status;
    this.code = options.code;
    this.requestId = options.requestId;
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '/api/v1';

export interface ApiRequestOptions extends RequestInit {
  accessToken?: string;
}

export async function apiRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: ApiRequestOptions,
): Promise<T> {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${API_BASE_URL.replace(/\/$/, '')}${normalizedPath}`;
  const { accessToken, ...fetchInit } = init ?? {};

  let response: Response;
  try {
    response = await fetch(url, {
      ...fetchInit,
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...fetchInit.headers,
      },
    });
  } catch (err) {
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message:
        err instanceof Error
          ? `Unable to reach backend (${err.message})`
          : 'Unable to reach backend API.',
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiClientError({
      status: response.status,
      code: 'INVALID_RESPONSE',
      message: `Backend returned a non-JSON response (HTTP ${response.status}).`,
    });
  }

  if (!response.ok) {
    const parsedError = ApiErrorEnvelopeSchema.safeParse(body);
    if (parsedError.success) {
      throw new ApiClientError({
        status: response.status,
        code: parsedError.data.error.code,
        message: parsedError.data.error.message,
        requestId: parsedError.data.error.requestId,
      });
    }

    throw new ApiClientError({
      status: response.status,
      code: 'HTTP_ERROR',
      message: `Request failed with HTTP ${response.status}.`,
    });
  }

  const parsedPayload = schema.safeParse(body);
  if (!parsedPayload.success) {
    throw new ApiClientError({
      status: response.status,
      code: 'SCHEMA_MISMATCH',
      message: 'Backend response did not match the expected contract.',
    });
  }

  return parsedPayload.data;
}
