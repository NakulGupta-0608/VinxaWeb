import { Router, type RequestHandler } from 'express';
import { env } from '../config/env.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import type { IntegrationsService } from '../services/integrationsService.js';
import type { IntelligenceService } from '../services/intelligenceService.js';
import type { MeetingsService } from '../services/meetingsService.js';
import type { MemoryService } from '../services/memoryService.js';
import type { PromisesService } from '../services/promisesService.js';
import { createActionItemsRouter } from './actionItems.js';
import { healthRouter } from './health.js';
import { createIntegrationsRouter } from './integrations.js';
import { createMeetingsRouter } from './meetings.js';
import { createMeetingSeriesRouter } from './meetingSeries.js';
import { createMemoryRouter } from './memory.js';
import { createPromisesRouter } from './promises.js';
import { createPublicMeetingsRouter } from './publicMeetings.js';

export function createApiV1Router(deps: {
  authMiddleware: RequestHandler;
  meetingsService: MeetingsService;
  intelligenceService: IntelligenceService;
  promisesService: PromisesService;
  memoryService: MemoryService;
  integrationsService: IntegrationsService;
}): Router {
  const router = Router();
  const isTestEnv = env.NODE_ENV === 'test';

  const publicShareLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    skip: () => isTestEnv,
  });

  const aiAndWebhookLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    skip: () => isTestEnv,
  });

  router.use('/health', healthRouter);
  router.use('/meetings', createMeetingsRouter(deps));
  router.use('/meeting-series', createMeetingSeriesRouter(deps));
  router.use('/action-items', createActionItemsRouter(deps));
  router.use('/promises', createPromisesRouter(deps));
  router.use('/memory', aiAndWebhookLimiter, createMemoryRouter(deps));
  router.use('/integrations', aiAndWebhookLimiter, createIntegrationsRouter(deps));
  router.use('/public/meetings', publicShareLimiter, createPublicMeetingsRouter(deps));

  return router;
}
