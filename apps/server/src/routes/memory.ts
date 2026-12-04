import { Router, type RequestHandler } from 'express';
import { MemoryQueryRequestSchema, type MemoryQueryRequest } from '@meetscribe/shared';
import { validateBody } from '../middleware/validate.js';
import type { MemoryService } from '../services/memoryService.js';

export function createMemoryRouter(deps: {
  authMiddleware: RequestHandler;
  memoryService: MemoryService;
}): Router {
  const router = Router();
  const { authMiddleware, memoryService } = deps;

  router.use(authMiddleware);

  router.post('/query', validateBody(MemoryQueryRequestSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const body = req.validatedBody as MemoryQueryRequest;
      const result = await memoryService.queryMemory(auth.userId, auth.accessToken, body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
