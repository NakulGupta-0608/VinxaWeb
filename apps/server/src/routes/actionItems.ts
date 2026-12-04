import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  ExportActionItemRequestSchema,
  UpdateActionItemRequestSchema,
  UuidSchema,
  type ExportActionItemRequest,
  type UpdateActionItemRequest,
} from '@meetscribe/shared';
import { validateBody, validateParams } from '../middleware/validate.js';
import type { IntegrationsService } from '../services/integrationsService.js';
import type { IntelligenceService } from '../services/intelligenceService.js';

const ActionItemParamsSchema = z.object({
  id: UuidSchema,
});

export function createActionItemsRouter(deps: {
  authMiddleware: RequestHandler;
  intelligenceService: IntelligenceService;
  integrationsService: IntegrationsService;
}): Router {
  const router = Router();
  const { authMiddleware, intelligenceService, integrationsService } = deps;

  router.use(authMiddleware);

  router.patch(
    '/:id',
    validateParams(ActionItemParamsSchema),
    validateBody(UpdateActionItemRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const patch = req.validatedBody as UpdateActionItemRequest;
        const updated = await intelligenceService.updateActionItem(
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

  router.post(
    '/:id/export',
    validateParams(ActionItemParamsSchema),
    validateBody(ExportActionItemRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const { integrationId } = req.validatedBody as ExportActionItemRequest;
        const exported = await integrationsService.exportActionItem(
          auth.userId,
          auth.accessToken,
          id,
          integrationId,
        );
        res.status(200).json(exported);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
