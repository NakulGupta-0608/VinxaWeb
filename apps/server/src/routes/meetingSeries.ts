import { Router, type RequestHandler } from 'express';
import {
  CreateMeetingSeriesRequestSchema,
  type CreateMeetingSeriesRequest,
} from '@meetscribe/shared';
import { validateBody } from '../middleware/validate.js';
import type { MeetingsService } from '../services/meetingsService.js';

export function createMeetingSeriesRouter(deps: {
  authMiddleware: RequestHandler;
  meetingsService: MeetingsService;
}): Router {
  const router = Router();
  const { authMiddleware, meetingsService } = deps;

  router.use(authMiddleware);

  router.get('/', async (req, res, next) => {
    try {
      const auth = req.auth!;
      const result = await meetingsService.listSeries(auth.userId, auth.accessToken);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', validateBody(CreateMeetingSeriesRequestSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const input = req.validatedBody as CreateMeetingSeriesRequest;
      const series = await meetingsService.createSeries(auth.userId, auth.accessToken, input);
      res.status(201).json(series);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
