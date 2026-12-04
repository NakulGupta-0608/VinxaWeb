import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  CreateIntegrationRequestSchema,
  UuidSchema,
  type CreateIntegrationRequest,
} from '@meetscribe/shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import type { IntegrationsService } from '../services/integrationsService.js';

const IntegrationParamsSchema = z.object({
  id: UuidSchema,
});

const ListDeliveriesQuerySchema = z.object({
  integrationId: UuidSchema.optional(),
});

export function createIntegrationsRouter(deps: {
  authMiddleware: RequestHandler;
  integrationsService: IntegrationsService;
}): Router {
  const router = Router();
  const { authMiddleware, integrationsService } = deps;

  router.use(authMiddleware);

  router.get('/', async (req, res, next) => {
    try {
      const auth = req.auth!;
      const integrations = await integrationsService.listIntegrations(
        auth.userId,
        auth.accessToken,
      );
      res.status(200).json({ integrations });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', validateBody(CreateIntegrationRequestSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const body = req.validatedBody as CreateIntegrationRequest;
      const integration = await integrationsService.createIntegration(
        auth.userId,
        auth.accessToken,
        body,
      );
      res.status(201).json(integration);
    } catch (err) {
      next(err);
    }
  });

  router.get('/deliveries', validateQuery(ListDeliveriesQuerySchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { integrationId } = req.validatedQuery as { integrationId?: string };
      const result = await integrationsService.listDeliveries(
        auth.userId,
        auth.accessToken,
        integrationId,
      );
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/test', validateParams(IntegrationParamsSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { id } = req.validatedParams as { id: string };
      const result = await integrationsService.testIntegration(auth.userId, auth.accessToken, id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', validateParams(IntegrationParamsSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { id } = req.validatedParams as { id: string };
      await integrationsService.deleteIntegration(auth.userId, auth.accessToken, id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
