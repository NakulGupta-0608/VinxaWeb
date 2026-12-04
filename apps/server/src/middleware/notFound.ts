import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.js';

export function notFoundMiddleware(req: Request, _res: Response, next: NextFunction): void {
  next(
    new AppError({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    }),
  );
}
