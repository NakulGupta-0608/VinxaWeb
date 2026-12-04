import crypto from 'node:crypto';
import {
  detectAndRedactPii,
  type ActionItemDto,
  type CatchUpRequest,
  type CatchUpResponse,
  type ClientRedactedSegment,
  type PublicMeetingNotesDto,
  type ShareLinkResponse,
  type StopMeetingResponse,
  type StopOrAnalyzeMeetingRequest,
  type UpdateActionItemRequest,
} from '@meetscribe/shared';
import { env } from '../config/env.js';
import type { IntelligenceRepository } from '../db/intelligenceRepository.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import { createAiProvider } from '../providers/ai/factory.js';
import { groundAnalysisAgainstSegments } from '../providers/ai/grounding.js';
import type { AiProvider } from '../providers/ai/types.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { computeHealthFromParticipants } from './healthMonitor.js';
import type { MemoryService } from './memoryService.js';

export function hashShareToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export class IntelligenceService {
  constructor(
    private readonly meetingsRepository: MeetingsRepository,
    private readonly intelligenceRepository: IntelligenceRepository,
    private readonly aiProviderFactory: () => AiProvider = createAiProvider,
    private readonly memoryService?: MemoryService,
  ) {}

  public async stopAndAnalyzeMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
    options: StopOrAnalyzeMeetingRequest = {},
  ): Promise<StopMeetingResponse> {
    const detail = await this.meetingsRepository.getMeetingDetail(userId, accessToken, meetingId);
    if (!detail) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }

    const durationSeconds =
      detail.meeting.durationSeconds ??
      (detail.segments.length > 0
        ? Math.round(Math.max(...detail.segments.map((s) => s.endMs)) / 1000)
        : Math.max(
            0,
            Math.round((Date.now() - new Date(detail.meeting.startedAt).getTime()) / 1000),
          ));

    const unansweredCount = detail.questions.filter((q) => q.status === 'unanswered').length;
    const healthSnapshot = computeHealthFromParticipants(
      detail.participants,
      unansweredCount,
    ) as unknown as Record<string, unknown>;

    if (detail.segments.length === 0) {
      await this.intelligenceRepository.saveMeetingIntelligence(
        userId,
        accessToken,
        meetingId,
        {
          modelName: 'none',
          overview: 'No spoken transcript segments were recorded for this meeting.',
          keyTopics: [],
          healthSnapshot,
          decisions: [],
          actionItems: [],
          promises: [],
        },
        durationSeconds,
      );

      return {
        meetingId,
        status: 'completed',
        durationSeconds,
        summary: {
          overview: 'No spoken transcript segments were recorded for this meeting.',
          keyTopics: [],
        },
        decisionsCount: 0,
        actionItemsCount: 0,
        promisesCount: 0,
      };
    }

    const aiProvider = this.aiProviderFactory();
    await this.intelligenceRepository.setMeetingStatus(
      userId,
      accessToken,
      meetingId,
      'processing',
    );

    const speakerMap = new Map(detail.participants.map((p) => [p.speakerKey, p.displayName]));
    const redactedMap = new Map<string, string>(
      (options.redactedSegments ?? []).map((item) => [item.id, item.text]),
    );
    const effectiveSegments = detail.segments.map((s) => {
      let safeText = redactedMap.get(s.id) ?? s.text;
      if (options.piiRedactedOnDevice && !redactedMap.has(s.id)) {
        safeText = detectAndRedactPii(safeText, { redact: true }).redactedText;
      }
      return {
        ...s,
        text: safeText,
      };
    });
    const effectiveRedactedList: ClientRedactedSegment[] = options.piiRedactedOnDevice
      ? effectiveSegments.map((s) => ({ id: s.id, text: s.text }))
      : (options.redactedSegments ?? []);

    try {
      const rawAnalysis = await aiProvider.generateMeetingIntelligence({
        meetingTitle: detail.meeting.title,
        startedAt: detail.meeting.startedAt,
        segments: effectiveSegments.map((s) => ({
          id: s.id,
          speakerName: speakerMap.get(s.speakerKey) ?? s.speakerKey,
          text: s.text,
          startMs: s.startMs,
          endMs: s.endMs,
        })),
      });

      const grounded = groundAnalysisAgainstSegments(
        rawAnalysis,
        effectiveSegments,
        aiProvider.modelName,
      );
      grounded.healthSnapshot = healthSnapshot;

      await this.intelligenceRepository.saveMeetingIntelligence(
        userId,
        accessToken,
        meetingId,
        grounded,
        durationSeconds,
      );

      if (this.memoryService) {
        try {
          await this.memoryService.indexMeeting(userId, accessToken, meetingId, {
            redactedSegments: effectiveRedactedList,
          });
        } catch (indexErr) {
          logger.warn('Best-effort meeting memory indexing skipped', {
            meetingId,
            error: indexErr instanceof Error ? indexErr.message : String(indexErr),
          });
        }
      }

      return {
        meetingId,
        status: 'completed',
        durationSeconds,
        summary: {
          overview: grounded.overview,
          keyTopics: grounded.keyTopics,
        },
        decisionsCount: grounded.decisions.length,
        actionItemsCount: grounded.actionItems.length,
        promisesCount: grounded.promises.length,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI summary generation failed.';
      await this.intelligenceRepository.setMeetingStatus(userId, accessToken, meetingId, 'failed', {
        errorMessage: message,
      });

      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError({
        statusCode: 502,
        code: 'INTERNAL_ERROR',
        message: `AI analysis failed: ${message}`,
      });
    }
  }

  public async generateCatchUp(
    userId: string,
    accessToken: string,
    meetingId: string,
    input: CatchUpRequest = {},
  ): Promise<CatchUpResponse> {
    const detail = await this.meetingsRepository.getMeetingDetail(userId, accessToken, meetingId);
    if (!detail) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }

    const nowIso = new Date().toISOString();
    if (detail.segments.length === 0) {
      return {
        meetingId,
        generatedAt: nowIso,
        segmentsAnalyzedCount: 0,
        lastSequenceNum: 0,
        incremental: false,
        isEmpty: true,
        message: 'No transcript lines have been captured yet. Start speaking or wait a moment.',
        summary: {
          meetingOverview: 'No discussion recorded yet for this session.',
          importantPoints: [],
          decisionsMade: [],
          actionItems: [],
          currentDiscussion: 'Waiting for participants to speak.',
          pendingQuestions: [],
        },
      };
    }

    const sortedSegments = [...detail.segments].sort((a, b) => a.sequenceNum - b.sequenceNum);
    const lastSequenceNum = sortedSegments[sortedSegments.length - 1]!.sequenceNum;

    if (
      input.previousCatchUp &&
      input.sinceSequenceNum !== undefined &&
      lastSequenceNum <= input.sinceSequenceNum
    ) {
      return {
        meetingId,
        generatedAt: nowIso,
        segmentsAnalyzedCount: sortedSegments.length,
        lastSequenceNum,
        incremental: true,
        isEmpty: false,
        message: 'Up to date — no new transcript lines since your last Catch Me Up.',
        summary: input.previousCatchUp,
      };
    }

    const aiProvider = this.aiProviderFactory();
    if (!aiProvider.generateCatchUpSummary) {
      throw new AppError({
        statusCode: 503,
        code: 'PROVIDER_UNCONFIGURED',
        message: 'Configured AI provider does not support Catch Me Up summarization.',
      });
    }

    const speakerMap = new Map(detail.participants.map((p) => [p.speakerKey, p.displayName]));
    const redactedMap = new Map<string, string>(
      (input.redactedSegments ?? []).map((item) => [item.id, item.text]),
    );

    const isIncremental = Boolean(input.previousCatchUp) && input.sinceSequenceNum !== undefined;
    const targetSegments = isIncremental
      ? sortedSegments.filter((s) => s.sequenceNum > input.sinceSequenceNum!)
      : sortedSegments;

    const preparedSegments = targetSegments.map((s) => {
      let safeText = redactedMap.get(s.id) ?? s.text;
      if (input.piiRedactedOnDevice && !redactedMap.has(s.id)) {
        safeText = detectAndRedactPii(safeText, { redact: true }).redactedText;
      }
      return {
        id: s.id,
        speakerName: speakerMap.get(s.speakerKey) ?? s.speakerKey,
        text: safeText,
        startMs: s.startMs,
        endMs: s.endMs,
      };
    });

    const unresolvedQuestions = detail.questions
      .filter((q) => q.status === 'unanswered')
      .map((q) => ({ askedBy: q.askedBy, questionText: q.questionText }));

    try {
      const summary = await aiProvider.generateCatchUpSummary({
        meetingTitle: detail.meeting.title,
        startedAt: detail.meeting.startedAt,
        segments: preparedSegments,
        previousCatchUp: isIncremental ? input.previousCatchUp : undefined,
        unresolvedQuestions,
      });

      return {
        meetingId,
        generatedAt: nowIso,
        segmentsAnalyzedCount: sortedSegments.length,
        lastSequenceNum,
        incremental: isIncremental,
        isEmpty: false,
        message: null,
        summary,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      const message = err instanceof Error ? err.message : 'Catch Me Up generation failed.';
      throw new AppError({
        statusCode: 502,
        code: 'INTERNAL_ERROR',
        message: `Catch Me Up failed: ${message}`,
      });
    }
  }

  public async updateActionItem(
    userId: string,
    accessToken: string,
    actionItemId: string,
    patch: UpdateActionItemRequest,
  ): Promise<ActionItemDto> {
    const updated = await this.intelligenceRepository.updateActionItem(
      userId,
      accessToken,
      actionItemId,
      patch,
    );
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Action item not found.',
      });
    }
    return updated;
  }

  public async createShareLink(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<ShareLinkResponse> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashShareToken(rawToken);
    const updated = await this.intelligenceRepository.enableShareLink(
      userId,
      accessToken,
      meetingId,
      tokenHash,
    );

    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }

    const baseUrl = env.PUBLIC_APP_URL.replace(/\/$/, '');
    return {
      shareEnabled: updated.shareEnabled,
      shareUrl: `${baseUrl}/share/${rawToken}`,
      shareExpiresAt: updated.shareExpiresAt,
    };
  }

  public async revokeShareLink(
    userId: string,
    accessToken: string,
    meetingId: string,
  ): Promise<ShareLinkResponse> {
    const ok = await this.intelligenceRepository.disableShareLink(userId, accessToken, meetingId);
    if (!ok) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }

    return {
      shareEnabled: false,
      shareUrl: null,
      shareExpiresAt: null,
    };
  }

  public async getPublicMeetingNotes(rawToken: string): Promise<PublicMeetingNotesDto> {
    const tokenHash = hashShareToken(rawToken);
    const notes = await this.intelligenceRepository.getPublicMeetingByTokenHash(tokenHash);
    if (!notes) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Shared meeting notes not found or link has been revoked.',
      });
    }
    return notes;
  }
}
