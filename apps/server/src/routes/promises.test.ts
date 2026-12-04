import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type {
  HandoverContextResponse,
  ListPromisesQuery,
  ListPromisesResponse,
  PromiseDto,
  UpdatePromiseRequest,
} from '@meetscribe/shared';
import { createApp } from '../app.js';
import type { HandoverRawData, PromisesRepository } from '../db/promisesRepository.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AiProvider } from '../providers/ai/types.js';
import { PromisesService } from '../services/promisesService.js';

class InMemoryPromisesTestRepo implements PromisesRepository {
  public readonly promises: PromiseDto[];
  private readonly seriesId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  private readonly meeting1Id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  constructor(private readonly ownerId: string) {
    const now = new Date().toISOString();
    this.promises = [
      {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        userId: ownerId,
        originMeetingId: this.meeting1Id,
        originMeetingTitle: 'Weekly Sync #1',
        fulfilledMeetingId: null,
        sourceSegmentId: null,
        promisor: 'You',
        promisee: 'Priya',
        commitmentText: 'Send API benchmark report',
        dueDate: '2026-12-06',
        status: 'open',
        createdAt: now,
        updatedAt: now,
      },
    ];
  }

  public listPromises(
    userId: string,
    _t: string,
    query: ListPromisesQuery,
  ): Promise<ListPromisesResponse> {
    const filtered = this.promises.filter((p) => {
      if (p.userId !== userId) return false;
      if (query.status && p.status !== query.status) return false;
      return true;
    });
    return Promise.resolve({
      promises: filtered.slice(query.offset, query.offset + query.limit),
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
    });
  }

  public updatePromise(
    userId: string,
    _t: string,
    promiseId: string,
    patch: UpdatePromiseRequest,
  ): Promise<PromiseDto | null> {
    const found = this.promises.find((p) => p.id === promiseId && p.userId === userId);
    if (!found) return Promise.resolve(null);
    if (patch.status !== undefined) found.status = patch.status;
    if (patch.fulfilledMeetingId !== undefined) {
      found.fulfilledMeetingId = patch.fulfilledMeetingId;
    }
    return Promise.resolve(found);
  }

  public getHandoverData(userId: string, _t: string, seriesId?: string): Promise<HandoverRawData> {
    if (userId !== this.ownerId) {
      return Promise.resolve({
        seriesId: seriesId ?? null,
        seriesName: null,
        previousMeeting: null,
        openPromises: [],
        openActionItems: [],
        unresolvedQuestions: [],
      });
    }

    const openPromises = this.promises.filter((p) => p.status === 'open' || p.status === 'overdue');
    const now = new Date().toISOString();

    return Promise.resolve({
      seriesId: seriesId ?? this.seriesId,
      seriesName: 'Weekly Engineering',
      previousMeeting: {
        id: this.meeting1Id,
        title: 'Weekly Sync #1',
        startedAt: now,
        summaryOverview: 'Discussed latency benchmarks and rollout.',
      },
      openPromises,
      openActionItems: [
        {
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          meetingId: this.meeting1Id,
          meetingTitle: 'Weekly Sync #1',
          sourceSegmentId: null,
          assigneeName: 'You',
          description: 'Provision staging database',
          dueDate: null,
          priority: 'high',
          status: 'open',
          externalProvider: null,
          externalIssueKey: null,
          externalIssueUrl: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      unresolvedQuestions: [
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          meetingId: this.meeting1Id,
          meetingTitle: 'Weekly Sync #1',
          transcriptSegmentId: null,
          answeredSegmentId: null,
          askedBy: 'Speaker 1',
          questionText: 'What is our target SLA for enterprise customers?',
          status: 'unanswered',
          createdAt: now,
        },
      ],
    });
  }
}

describe('Phase 5 Promise Tracker & Smart Meeting Handover', () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const USER_B = '22222222-2222-4222-8222-222222222222';
  const SERIES_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  function buildApp() {
    const repo = new InMemoryPromisesTestRepo(USER_A);
    const fakeAi: AiProvider = {
      name: 'gemini',
      modelName: 'gemini-3.8-flash',
      generateMeetingIntelligence: () => {
        throw new Error('Unused');
      },
      generateHandoverBrief: () =>
        Promise.resolve(
          'Carryover from Weekly Sync #1: Send API benchmark report and provision staging database; SLA question remains open.',
        ),
      embedTexts: () => Promise.resolve([]),
      answerMemoryQuestion: () => Promise.resolve({ answer: '', citedChunkIndices: [] }),
    };

    return createApp({
      authMiddleware: createRequireAuth((token) => {
        if (token === 'token-a') return Promise.resolve({ id: USER_A, email: 'a@example.com' });
        if (token === 'token-b') return Promise.resolve({ id: USER_B, email: 'b@example.com' });
        return Promise.resolve(null);
      }),
      promisesService: new PromisesService(repo, () => fakeAi),
    });
  }

  it('carries over open promises, action items, and questions in handover, and tracks fulfillment', async () => {
    const app = buildApp();

    const handover1 = await request(app)
      .get(`/api/v1/meetings/handover-context?seriesId=${SERIES_ID}`)
      .set('Authorization', 'Bearer token-a');
    expect(handover1.status).toBe(200);
    const body1 = handover1.body as HandoverContextResponse;
    expect(body1.openPromises).toHaveLength(1);
    expect(body1.openActionItems).toHaveLength(1);
    expect(body1.unresolvedQuestions).toHaveLength(1);
    expect(body1.handoverBrief).toContain('Weekly Sync #1');

    // User B sees empty promises
    const listB = await request(app).get('/api/v1/promises').set('Authorization', 'Bearer token-b');
    expect(listB.status).toBe(200);
    expect((listB.body as ListPromisesResponse).promises).toHaveLength(0);

    // User A fulfills the promise
    const fulfillRes = await request(app)
      .patch('/api/v1/promises/cccccccc-cccc-4ccc-8ccc-cccccccccccc')
      .set('Authorization', 'Bearer token-a')
      .send({ status: 'fulfilled' });
    expect(fulfillRes.status).toBe(200);
    expect((fulfillRes.body as PromiseDto).status).toBe('fulfilled');

    // Handover now shows 0 open promises
    const handover2 = await request(app)
      .get(`/api/v1/meetings/handover-context?seriesId=${SERIES_ID}`)
      .set('Authorization', 'Bearer token-a');
    expect((handover2.body as HandoverContextResponse).openPromises).toHaveLength(0);
  });
});
