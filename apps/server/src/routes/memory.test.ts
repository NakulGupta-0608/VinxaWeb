import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type {
  CreateMeetingRequest,
  CreateMeetingSeriesRequest,
  IndexMeetingMemoryResponse,
  ListMeetingsQuery,
  ListMeetingsResponse,
  MeetingDetailDto,
  MeetingDto,
  MeetingSeriesDto,
  MemoryQueryResponse,
  UpdateMeetingRequest,
} from '@meetscribe/shared';
import { createApp } from '../app.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import type { IndexedChunkInput, MemoryRepository } from '../db/memoryRepository.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AiProvider, RetrievedMemoryChunk } from '../providers/ai/types.js';
import { MemoryService } from '../services/memoryService.js';

class InMemoryRagTestStore implements MeetingsRepository, MemoryRepository {
  private readonly rows: Array<{
    userId: string;
    meetingId: string;
    meetingTitle: string;
    startedAt: string;
    chunk: IndexedChunkInput;
  }> = [];

  constructor(
    private readonly ownerA: string,
    private readonly meetingAId: string,
  ) {}

  public listSeries(): Promise<MeetingSeriesDto[]> {
    return Promise.resolve([]);
  }
  public createSeries(
    _u: string,
    _t: string,
    input: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto> {
    throw new Error(input.name);
  }
  public findSeriesById(): Promise<MeetingSeriesDto | null> {
    return Promise.resolve(null);
  }
  public listMeetings(_u: string, _t: string, q: ListMeetingsQuery): Promise<ListMeetingsResponse> {
    return Promise.resolve({ meetings: [], total: 0, limit: q.limit, offset: q.offset });
  }
  public createMeeting(_u: string, _t: string, i: CreateMeetingRequest): Promise<MeetingDto> {
    throw new Error(i.title);
  }
  public updateMeeting(
    _u: string,
    _t: string,
    _id: string,
    _i: UpdateMeetingRequest,
  ): Promise<MeetingDto | null> {
    return Promise.resolve(null);
  }
  public deleteMeeting(): Promise<boolean> {
    return Promise.resolve(false);
  }

  public getMeetingDetail(
    userId: string,
    _t: string,
    meetingId: string,
  ): Promise<MeetingDetailDto | null> {
    if (userId !== this.ownerA || meetingId !== this.meetingAId) return Promise.resolve(null);
    const now = '2026-12-04T10:00:00.000Z';
    return Promise.resolve({
      meeting: {
        id: this.meetingAId,
        userId: this.ownerA,
        seriesId: null,
        title: 'Database Architecture Sync',
        status: 'completed',
        languageCode: 'en-US',
        sttProvider: 'deepgram',
        aiProvider: 'gemini',
        captureMode: 'mic_and_tab',
        meetingUrl: null,
        meetingProvider: 'custom',
        startedAt: now,
        endedAt: now,
        durationSeconds: 120,
        shareEnabled: false,
        shareExpiresAt: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
      },
      participants: [
        {
          id: 'p1',
          meetingId: this.meetingAId,
          speakerKey: 'you',
          displayName: 'You',
          sourceChannel: 'mic',
          speakingMs: 3000,
          wordCount: 8,
          createdAt: now,
        },
      ],
      segments: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          meetingId: this.meetingAId,
          participantId: 'p1',
          speakerKey: 'you',
          sourceChannel: 'mic',
          sequenceNum: 1,
          text: 'We selected pgvector with 768 dimensions for RAG memory.',
          startMs: 4000,
          endMs: 7000,
          confidence: 0.98,
          detectedLanguage: 'en',
          createdAt: now,
        },
      ],
      summary: null,
      decisions: [],
      actionItems: [],
      highlights: [],
      questions: [],
      promises: [],
    });
  }

  public replaceMeetingEmbeddings(
    userId: string,
    _t: string,
    meetingId: string,
    chunks: IndexedChunkInput[],
  ): Promise<void> {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if (this.rows[i]?.userId === userId && this.rows[i]?.meetingId === meetingId) {
        this.rows.splice(i, 1);
      }
    }
    for (const chunk of chunks) {
      this.rows.push({
        userId,
        meetingId,
        meetingTitle: 'Database Architecture Sync',
        startedAt: '2026-12-04T10:00:00.000Z',
        chunk,
      });
    }
    return Promise.resolve();
  }

  public searchMeetingChunks(
    userId: string,
    _t: string,
    _queryEmbedding: number[],
    topK: number,
  ): Promise<RetrievedMemoryChunk[]> {
    return Promise.resolve(
      this.rows
        .filter((r) => r.userId === userId)
        .slice(0, topK)
        .map((r) => ({
          meetingId: r.meetingId,
          meetingTitle: r.meetingTitle,
          startedAt: r.startedAt,
          startMs: r.chunk.startMs,
          endMs: r.chunk.endMs,
          content: r.chunk.content,
          similarity: 0.91,
        })),
    );
  }
}

describe('Phase 6 Smart Meeting Memory (pgvector RAG)', () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const USER_B = '22222222-2222-4222-8222-222222222222';
  const MEETING_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  function buildApp() {
    const store = new InMemoryRagTestStore(USER_A, MEETING_A);
    const fakeAi: AiProvider = {
      name: 'gemini',
      modelName: 'gemini-3.8-flash',
      generateMeetingIntelligence: () => {
        throw new Error('Unused');
      },
      embedTexts: (texts) => Promise.resolve(texts.map(() => Array<number>(768).fill(0.1))),
      answerMemoryQuestion: () =>
        Promise.resolve({
          answer: 'In Database Architecture Sync, the team selected pgvector with 768 dimensions.',
          citedChunkIndices: [0, 99], // 99 should be safely filtered out
        }),
    };

    const memoryService = new MemoryService(store, store, () => fakeAi);
    return createApp({
      authMiddleware: createRequireAuth((token) => {
        if (token === 'token-a') return Promise.resolve({ id: USER_A, email: 'a@example.com' });
        if (token === 'token-b') return Promise.resolve({ id: USER_B, email: 'b@example.com' });
        return Promise.resolve(null);
      }),
      memoryService,
    });
  }

  it('indexes meeting chunks, answers with grounded citations, and isolates users', async () => {
    const app = buildApp();

    const indexRes = await request(app)
      .post(`/api/v1/meetings/${MEETING_A}/index-memory`)
      .set('Authorization', 'Bearer token-a');
    expect(indexRes.status).toBe(200);
    expect((indexRes.body as IndexMeetingMemoryResponse).indexedChunksCount).toBe(1);

    const queryA = await request(app)
      .post('/api/v1/memory/query')
      .set('Authorization', 'Bearer token-a')
      .send({ question: 'Which vector database did we choose?' });
    expect(queryA.status).toBe(200);
    const bodyA = queryA.body as MemoryQueryResponse;
    expect(bodyA.answer).toContain('pgvector');
    expect(bodyA.citations).toHaveLength(1);
    expect(bodyA.citations[0]?.meetingId).toBe(MEETING_A);
    expect(bodyA.citations[0]?.startMs).toBe(4000);

    // User B cannot retrieve User A's embeddings
    const queryB = await request(app)
      .post('/api/v1/memory/query')
      .set('Authorization', 'Bearer token-b')
      .send({ question: 'Which vector database did we choose?' });
    expect(queryB.status).toBe(200);
    const bodyB = queryB.body as MemoryQueryResponse;
    expect(bodyB.searchedChunksCount).toBe(0);
    expect(bodyB.citations).toHaveLength(0);
  });
});
