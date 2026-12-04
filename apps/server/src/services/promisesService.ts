import type {
  HandoverContextResponse,
  ListPromisesQuery,
  ListPromisesResponse,
  PromiseDto,
  UpdatePromiseRequest,
} from '@meetscribe/shared';
import type { PromisesRepository } from '../db/promisesRepository.js';
import { createAiProvider } from '../providers/ai/factory.js';
import type { AiProvider } from '../providers/ai/types.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export class PromisesService {
  constructor(
    private readonly repository: PromisesRepository,
    private readonly aiProviderFactory: () => AiProvider = createAiProvider,
  ) {}

  public async listPromises(
    userId: string,
    accessToken: string,
    query: ListPromisesQuery,
  ): Promise<ListPromisesResponse> {
    return this.repository.listPromises(userId, accessToken, query);
  }

  public async updatePromise(
    userId: string,
    accessToken: string,
    promiseId: string,
    patch: UpdatePromiseRequest,
  ): Promise<PromiseDto> {
    const updated = await this.repository.updatePromise(userId, accessToken, promiseId, patch);
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Promise not found.',
      });
    }
    return updated;
  }

  public async getHandoverContext(
    userId: string,
    accessToken: string,
    seriesId?: string,
  ): Promise<HandoverContextResponse> {
    const raw = await this.repository.getHandoverData(userId, accessToken, seriesId);

    const hasCarryoverItems =
      raw.openPromises.length > 0 ||
      raw.openActionItems.length > 0 ||
      raw.unresolvedQuestions.length > 0;

    let handoverBrief: string | null = null;
    if (hasCarryoverItems) {
      try {
        const ai = this.aiProviderFactory();
        if (ai.generateHandoverBrief) {
          const brief = await ai.generateHandoverBrief({
            seriesName: raw.seriesName,
            previousMeetingTitle: raw.previousMeeting?.title ?? null,
            previousSummaryOverview: raw.previousMeeting?.summaryOverview ?? null,
            openPromises: raw.openPromises.map((p) => ({
              promisor: p.promisor,
              commitmentText: p.commitmentText,
              dueDate: p.dueDate,
            })),
            openActionItems: raw.openActionItems.map((a) => ({
              description: a.description,
              assigneeName: a.assigneeName,
              dueDate: a.dueDate,
            })),
            unresolvedQuestions: raw.unresolvedQuestions.map((q) => ({
              askedBy: q.askedBy,
              questionText: q.questionText,
            })),
          });
          handoverBrief = brief || null;
        }
      } catch (err) {
        logger.warn('Handover AI brief skipped', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return {
      ...raw,
      handoverBrief,
    };
  }
}
