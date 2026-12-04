import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId =
    incoming && incoming.trim().length > 0 && incoming.length <= 64
      ? incoming.trim()
      : `req_${crypto.randomBytes(6).toString('hex')}`;

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}
