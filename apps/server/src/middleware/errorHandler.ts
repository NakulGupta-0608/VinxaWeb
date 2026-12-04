import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorEnvelope } from '@meetscribe/shared';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId ?? 'req_unknown';

  if (err instanceof AppError) {
    const payload: ApiErrorEnvelope = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
        requestId,
      },
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof ZodError) {
    const payload: ApiErrorEnvelope = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed.',
        details: err.issues.map((issue) => ({
          path: issue.path.filter(
            (segment): segment is string | number =>
              typeof segment === 'string' || typeof segment === 'number',
          ),
          message: issue.message,
        })),
        requestId,
      },
    };
    res.status(400).json(payload);
    return;
  }

  // Handle malformed JSON body from express.json()
  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    const payload: ApiErrorEnvelope = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Malformed JSON request body.',
        requestId,
      },
    };
    res.status(400).json(payload);
    return;
  }

  if (env.NODE_ENV !== 'test') {
    logger.error('Unhandled request error', {
      requestId,
      method: req.method,
      path: req.originalUrl,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
  }

  const payload: ApiErrorEnvelope = {
    error: {
      code: 'INTERNAL_ERROR',
      message:
        env.NODE_ENV === 'production'
          ? 'An unexpected internal error occurred.'
          : err instanceof Error
            ? err.message
            : 'Unknown error',
      requestId,
    },
  };
  res.status(500).json(payload);
}
