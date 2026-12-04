import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { validateParams } from '../middleware/validate.js';
import type { IntelligenceService } from '../services/intelligenceService.js';
import { AppError } from '../utils/errors.js';

const PublicTokenParamsSchema = z.object({
  token: z
    .string()
    .min(16)
    .max(128)
    .regex(/^[A-Za-z0-9_-]+$/, 'Invalid share token format.'),
});

function createPublicRateLimiter(maxRequestsPerMinute = 60) {
  const hits = new Map<string, { count: number; windowStart: number }>();

  return (req: Request, _res: Response, next: NextFunction): void => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const record = hits.get(ip);

    if (!record || now - record.windowStart > 60_000) {
      hits.set(ip, { count: 1, windowStart: now });
      next();
      return;
    }

    record.count += 1;
    if (record.count > maxRequestsPerMinute) {
      next(
        new AppError({
          statusCode: 429,
          code: 'RATE_LIMITED',
          message: 'Too many requests to public share endpoint. Please wait a minute.',
        }),
      );
      return;
    }

    next();
  };
}

export function createPublicMeetingsRouter(deps: {
  intelligenceService: IntelligenceService;
}): Router {
  const router = Router();
  const rateLimit = createPublicRateLimiter(60);

  router.get(
    '/:token',
    rateLimit,
    validateParams(PublicTokenParamsSchema),
    async (req, res, next) => {
      try {
        const { token } = req.validatedParams as { token: string };
        const notes = await deps.intelligenceService.getPublicMeetingNotes(token);
        res.status(200).json(notes);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
