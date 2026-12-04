import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from '../utils/errors.js';

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
}

/**
 * Simple fixed-window in-memory rate limiter for abuse protection on public, AI,
 * and integration routes without requiring external Redis infrastructure.
 */
export function createRateLimiter(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, BucketEntry>();
  const windowMs = Math.max(1_000, options.windowMs);
  const maxRequests = Math.max(1, options.maxRequests);

  return (req: Request, res: Response, next: NextFunction): void => {
    if (options.skip?.(req)) {
      next();
      return;
    }

    const key = options.keyGenerator?.(req) ?? req.auth?.userId ?? req.ip ?? 'anonymous';
    const now = Date.now();

    // Opportunistically prune expired entries if map grows large
    if (buckets.size > 5_000) {
      for (const [k, entry] of buckets.entries()) {
        if (entry.resetAtMs <= now) {
          buckets.delete(k);
        }
      }
    }

    const existing = buckets.get(key);
    if (!existing || existing.resetAtMs <= now) {
      const resetAtMs = now + windowMs;
      buckets.set(key, { count: 1, resetAtMs });
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(maxRequests - 1));
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', '0');
      next(
        new AppError({
          statusCode: 429,
          code: 'RATE_LIMITED',
          message: `Rate limit exceeded. Try again in ${retryAfterSec}s.`,
        }),
      );
      return;
    }

    existing.count += 1;
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - existing.count)));
    next();
  };
}
