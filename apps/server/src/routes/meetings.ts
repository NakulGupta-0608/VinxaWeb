import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  CatchUpRequestSchema,
  CreateHighlightRequestSchema,
  CreateMeetingRequestSchema,
  HandoverContextQuerySchema,
  ListMeetingsQuerySchema,
  RenameParticipantRequestSchema,
  StopOrAnalyzeMeetingRequestSchema,
  UpdateMeetingRequestSchema,
  UpdateQuestionStatusRequestSchema,
  UuidSchema,
  type CatchUpRequest,
  type CreateHighlightRequest,
  type CreateMeetingRequest,
  type HandoverContextQuery,
  type ListMeetingsQuery,
  type RenameParticipantRequest,
  type UpdateMeetingRequest,
  type UpdateQuestionStatusRequest,
} from '@meetscribe/shared';
import { validateBody, validateParams, validateQuery } from '../middleware/validate.js';
import type { IntelligenceService } from '../services/intelligenceService.js';
import type { MeetingsService } from '../services/meetingsService.js';
import type { MemoryService } from '../services/memoryService.js';
import type { PromisesService } from '../services/promisesService.js';

const MeetingParamsSchema = z.object({
  id: UuidSchema,
});

const ParticipantParamsSchema = z.object({
  id: UuidSchema,
  speakerKey: z.string().trim().min(1).max(64),
});

const HighlightParamsSchema = z.object({
  id: UuidSchema,
  highlightId: UuidSchema,
});

const QuestionParamsSchema = z.object({
  id: UuidSchema,
  questionId: UuidSchema,
});

export function createMeetingsRouter(deps: {
  authMiddleware: RequestHandler;
  meetingsService: MeetingsService;
  intelligenceService?: IntelligenceService;
  promisesService?: PromisesService;
  memoryService?: MemoryService;
}): Router {
  const router = Router();
  const { authMiddleware, meetingsService, intelligenceService, promisesService, memoryService } =
    deps;

  router.use(authMiddleware);

  if (promisesService) {
    router.get(
      '/handover-context',
      validateQuery(HandoverContextQuerySchema),
      async (req, res, next) => {
        try {
          const auth = req.auth!;
          const { seriesId } = req.validatedQuery as HandoverContextQuery;
          const context = await promisesService.getHandoverContext(
            auth.userId,
            auth.accessToken,
            seriesId,
          );
          res.status(200).json(context);
        } catch (err) {
          next(err);
        }
      },
    );
  }

  router.get('/', validateQuery(ListMeetingsQuerySchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const query = req.validatedQuery as ListMeetingsQuery;
      const result = await meetingsService.listMeetings(auth.userId, auth.accessToken, query);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/', validateBody(CreateMeetingRequestSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const input = req.validatedBody as CreateMeetingRequest;
      const meeting = await meetingsService.createMeeting(auth.userId, auth.accessToken, input);
      res.status(201).json(meeting);
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', validateParams(MeetingParamsSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { id } = req.validatedParams as { id: string };
      const detail = await meetingsService.getMeetingDetail(auth.userId, auth.accessToken, id);
      res.status(200).json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id',
    validateParams(MeetingParamsSchema),
    validateBody(UpdateMeetingRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const input = req.validatedBody as UpdateMeetingRequest;
        const updated = await meetingsService.updateMeeting(
          auth.userId,
          auth.accessToken,
          id,
          input,
        );
        res.status(200).json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/:id', validateParams(MeetingParamsSchema), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const { id } = req.validatedParams as { id: string };
      await meetingsService.deleteMeeting(auth.userId, auth.accessToken, id);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id/participants/:speakerKey',
    validateParams(ParticipantParamsSchema),
    validateBody(RenameParticipantRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id, speakerKey } = req.validatedParams as { id: string; speakerKey: string };
        const { displayName } = req.validatedBody as RenameParticipantRequest;
        const participant = await meetingsService.renameParticipant(
          auth.userId,
          auth.accessToken,
          id,
          speakerKey,
          displayName,
        );
        res.status(200).json(participant);
      } catch (err) {
        next(err);
      }
    },
  );

  if (intelligenceService) {
    router.post('/:id/stop', validateParams(MeetingParamsSchema), async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const parsedBody = StopOrAnalyzeMeetingRequestSchema.parse(req.body ?? {});
        const result = await intelligenceService.stopAndAnalyzeMeeting(
          auth.userId,
          auth.accessToken,
          id,
          parsedBody,
        );
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    });

    router.post(
      '/:id/summary/regenerate',
      validateParams(MeetingParamsSchema),
      async (req, res, next) => {
        try {
          const auth = req.auth!;
          const { id } = req.validatedParams as { id: string };
          const parsedBody = StopOrAnalyzeMeetingRequestSchema.parse(req.body ?? {});
          const result = await intelligenceService.stopAndAnalyzeMeeting(
            auth.userId,
            auth.accessToken,
            id,
            parsedBody,
          );
          res.status(200).json(result);
        } catch (err) {
          next(err);
        }
      },
    );

    router.post(
      '/:id/catch-up',
      validateParams(MeetingParamsSchema),
      validateBody(CatchUpRequestSchema),
      async (req, res, next) => {
        try {
          const auth = req.auth!;
          const { id } = req.validatedParams as { id: string };
          const body = req.validatedBody as CatchUpRequest;
          const result = await intelligenceService.generateCatchUp(
            auth.userId,
            auth.accessToken,
            id,
            body,
          );
          res.status(200).json(result);
        } catch (err) {
          next(err);
        }
      },
    );

    router.post('/:id/share', validateParams(MeetingParamsSchema), async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const result = await intelligenceService.createShareLink(auth.userId, auth.accessToken, id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    });

    router.delete('/:id/share', validateParams(MeetingParamsSchema), async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const result = await intelligenceService.revokeShareLink(auth.userId, auth.accessToken, id);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    });
  }

  if (memoryService) {
    router.post(
      '/:id/index-memory',
      validateParams(MeetingParamsSchema),
      async (req, res, next) => {
        try {
          const auth = req.auth!;
          const { id } = req.validatedParams as { id: string };
          const result = await memoryService.indexMeeting(auth.userId, auth.accessToken, id);
          res.status(200).json(result);
        } catch (err) {
          next(err);
        }
      },
    );
  }

  router.post(
    '/:id/highlights',
    validateParams(MeetingParamsSchema),
    validateBody(CreateHighlightRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id } = req.validatedParams as { id: string };
        const input = req.validatedBody as CreateHighlightRequest;
        const highlight = await meetingsService.createHighlight(
          auth.userId,
          auth.accessToken,
          id,
          input,
        );
        res.status(201).json(highlight);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/:id/highlights/:highlightId',
    validateParams(HighlightParamsSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id, highlightId } = req.validatedParams as { id: string; highlightId: string };
        await meetingsService.deleteHighlight(auth.userId, auth.accessToken, id, highlightId);
        res.status(204).send();
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:id/questions/:questionId',
    validateParams(QuestionParamsSchema),
    validateBody(UpdateQuestionStatusRequestSchema),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const { id, questionId } = req.validatedParams as { id: string; questionId: string };
        const patch = req.validatedBody as UpdateQuestionStatusRequest;
        const question = await meetingsService.updateQuestionStatus(
          auth.userId,
          auth.accessToken,
          id,
          questionId,
          patch,
        );
        res.status(200).json(question);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
