import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  ListPromisesQuerySchema,
  UpdatePromiseRequestSchema,
  UuidSchema,
  type ListPromisesQuery,
  type UpdatePromiseRequest,
} from '@meetscribe/shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import type { PromisesService } from '../services/promisesService.js';

const PromiseParamsSchema = z.object({
  id: UuidSchema,
});

export function createPromisesRouter(deps: {
  authMiddleware: RequestHandler;
  promisesService: PromisesService;
}): Router {
  const router = Router();
  const { authMiddleware, promisesService } = deps;

  router.use(authMiddleware);

  router.get('/', validateQuery(ListPromisesQuerySchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const query = req.validatedQuery as ListPromisesQuery;
      const result = await promisesService.listPromises(auth.userId, auth.accessToken, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id',
    validateParams(PromiseParamsSchema),
    validateBody(UpdatePromiseRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const patch = req.validatedBody as UpdatePromiseRequest;
        const updated = await promisesService.updatePromise(
          auth.userId,
          auth.accessToken,
          id,
          patch,
        );
        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
