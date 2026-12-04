import type {
  ClientRedactedSegment,
  IndexMeetingMemoryResponse,
  MemoryQueryRequest,
  MemoryQueryResponse,
} from '@meetscribe/shared';
import { env } from '../config/env.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import type { MemoryRepository } from '../db/memoryRepository.js';
import { createAiProvider } from '../providers/ai/factory.js';
import type { AiProvider } from '../providers/ai/types.js';
import { AppError } from '../utils/errors.js';
import { chunkTranscriptSegments } from './ragChunker.js';

export class MemoryService {
  constructor(
    private readonly meetingsRepository: MeetingsRepository,
    private readonly memoryRepository: MemoryRepository,
    private readonly aiProviderFactory: () => AiProvider = createAiProvider,
  ) {}

  public async indexMeeting(
    userId: string,
    accessToken: string,
    meetingId: string,
    options: { redactedSegments?: ClientRedactedSegment[] } = {},
  ): Promise<IndexMeetingMemoryResponse> {
    const detail = await this.meetingsRepository.getMeetingDetail(userId, accessToken, meetingId);
    if (!detail) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Meeting not found.',
      });
    }

    const redactedMap = new Map(
      (options.redactedSegments ?? []).map((item) => [item.id, item.text]),
    );
    const effectiveSegments = detail.segments.map((seg) => ({
      ...seg,
      text: redactedMap.get(seg.id) ?? seg.text,
    }));

    const chunks = chunkTranscriptSegments(effectiveSegments, detail.participants);
    if (chunks.length === 0) {
      await this.memoryRepository.replaceMeetingEmbeddings(userId, accessToken, meetingId, []);
      return { meetingId, indexedChunksCount: 0 };
    }

    const ai = this.aiProviderFactory();
    const vectors = await ai.embedTexts(
      chunks.map((c) => c.content),
      env.GEMINI_EMBEDDING_DIMENSIONS,
    );

    const indexed = chunks.map((chunk, idx) => ({
      ...chunk,
      embedding: vectors[idx]!,
    }));

    await this.memoryRepository.replaceMeetingEmbeddings(userId, accessToken, meetingId, indexed);
    return {
      meetingId,
      indexedChunksCount: indexed.length,
    };
  }

  public async queryMemory(
    userId: string,
    accessToken: string,
    input: MemoryQueryRequest,
  ): Promise<MemoryQueryResponse> {
    const ai = this.aiProviderFactory();
    const [queryVector] = await ai.embedTexts([input.question], env.GEMINI_EMBEDDING_DIMENSIONS);

    if (!queryVector) {
      throw new AppError({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'Failed to embed memory query.',
      });
    }

    const chunks = await this.memoryRepository.searchMeetingChunks(
      userId,
      accessToken,
      queryVector,
      input.topK,
      input.meetingId,
    );

    if (chunks.length === 0) {
      return {
        answer:
          'No relevant meeting transcript passages were found in your indexed meetings. Record and summarize a meeting first, or try rephrasing your question.',
        citations: [],
        searchedChunksCount: 0,
      };
    }

    const ragResult = await ai.answerMemoryQuestion({
      question: input.question,
      chunks,
    });

    const chosenIndices =
      ragResult.citedChunkIndices.length > 0
        ? ragResult.citedChunkIndices
        : chunks.slice(0, Math.min(3, chunks.length)).map((_, i) => i);

    const citations = chosenIndices
      .map((idx) => chunks[idx])
      .filter((chunk): chunk is NonNullable<typeof chunk> => chunk !== undefined)
      .map((chunk) => ({
        meetingId: chunk.meetingId,
        meetingTitle: chunk.meetingTitle,
        startedAt: chunk.startedAt,
        startMs: chunk.startMs,
        endMs: chunk.endMs,
        quote: chunk.content.slice(0, 320),
        similarity: chunk.similarity,
      }));

    return {
      answer: ragResult.answer,
      citations,
      searchedChunksCount: chunks.length,
    };
  }
}
