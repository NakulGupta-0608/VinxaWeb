import cors from 'cors';
import express, { type RequestHandler } from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { SupabaseHighlightsRepository } from './db/highlightsRepository.js';
import { SupabaseIntegrationsRepository } from './db/integrationsRepository.js';
import { SupabaseIntelligenceRepository } from './db/intelligenceRepository.js';
import { SupabaseMeetingsRepository } from './db/meetingsRepository.js';
import { SupabaseMemoryRepository } from './db/memoryRepository.js';
import { SupabasePromisesRepository } from './db/promisesRepository.js';
import { SupabaseTranscriptRepository } from './db/transcriptRepository.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandlerMiddleware } from './middleware/errorHandler.js';
import { notFoundMiddleware } from './middleware/notFound.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { requestLoggerMiddleware } from './middleware/requestLogger.js';
import { createAiProvider } from './providers/ai/factory.js';
import { createApiV1Router } from './routes/index.js';
import { IntegrationsService } from './services/integrationsService.js';
import { IntelligenceService } from './services/intelligenceService.js';
import { MeetingsService } from './services/meetingsService.js';
import { MemoryService } from './services/memoryService.js';
import { PromisesService } from './services/promisesService.js';

export interface AppDependencies {
  authMiddleware?: RequestHandler;
  meetingsService?: MeetingsService;
  intelligenceService?: IntelligenceService;
  promisesService?: PromisesService;
  memoryService?: MemoryService;
  integrationsService?: IntegrationsService;
}

export function createApp(deps: AppDependencies = {}): express.Express {
  const app = express();

  const meetingsRepo = new SupabaseMeetingsRepository();
  const authMiddleware = deps.authMiddleware ?? requireAuth;
  const meetingsService =
    deps.meetingsService ??
    new MeetingsService(
      meetingsRepo,
      new SupabaseTranscriptRepository(),
      new SupabaseHighlightsRepository(),
    );
  const memoryService =
    deps.memoryService ?? new MemoryService(meetingsRepo, new SupabaseMemoryRepository());
  const intelligenceService =
    deps.intelligenceService ??
    new IntelligenceService(
      meetingsRepo,
      new SupabaseIntelligenceRepository(),
      createAiProvider,
      memoryService,
    );
  const promisesService =
    deps.promisesService ?? new PromisesService(new SupabasePromisesRepository());
  const integrationsService =
    deps.integrationsService ?? new IntegrationsService(new SupabaseIntegrationsRepository());

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin: (requestOrigin, callback) => {
        if (!requestOrigin) {
          callback(null, true);
          return;
        }
        if (allowedOrigins.includes(requestOrigin)) {
          callback(null, true);
          return;
        }
        // Allow Chrome & Edge MV3 extension Side Panels communicating via Bearer JWTs in dev/test
        if (
          env.NODE_ENV !== 'production' &&
          (requestOrigin.startsWith('chrome-extension://') ||
            requestOrigin.startsWith('extension://'))
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${requestOrigin} not allowed by CORS`));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);

  app.use(
    '/api/v1',
    createApiV1Router({
      authMiddleware,
      meetingsService,
      intelligenceService,
      promisesService,
      memoryService,
      integrationsService,
    }),
  );

  app.use(notFoundMiddleware);
  app.use(errorHandlerMiddleware);

  return app;
}
