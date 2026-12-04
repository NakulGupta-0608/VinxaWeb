import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type {
  ActionItemDto,
  CreateMeetingRequest,
  CreateMeetingSeriesRequest,
  ListMeetingsQuery,
  ListMeetingsResponse,
  MeetingDetailDto,
  MeetingDto,
  MeetingSeriesDto,
  PublicMeetingNotesDto,
  ShareLinkResponse,
  StopMeetingResponse,
  UpdateActionItemRequest,
  UpdateMeetingRequest,
} from '@meetscribe/shared';
import { createApp } from '../app.js';
import type { IntelligenceRepository } from '../db/intelligenceRepository.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AiProvider, GroundedMeetingAnalysis } from '../providers/ai/types.js';
import { IntelligenceService } from '../services/intelligenceService.js';
import { MeetingsService } from '../services/meetingsService.js';

class InMemoryPhase3Store implements MeetingsRepository, IntelligenceRepository {
  public readonly meeting: MeetingDto;
  public readonly segmentId = '33333333-3333-4333-8333-333333333333';
  public shareTokenHash: string | null = null;
  public shareEnabled = false;
  public analysis: GroundedMeetingAnalysis | null = null;
  public actionItems: ActionItemDto[] = [];

  constructor(ownerId: string, meetingId: string) {
    const now = new Date().toISOString();
    this.meeting = {
      id: meetingId,
      userId: ownerId,
      seriesId: null,
      title: 'Architecture Alignment',
      status: 'recording',
      languageCode: 'en-US',
      sttProvider: 'deepgram',
      aiProvider: null,
      captureMode: 'mic_and_tab',
      meetingUrl: null,
      meetingProvider: 'custom',
      startedAt: now,
      endedAt: null,
      durationSeconds: null,
      shareEnabled: false,
      shareExpiresAt: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  public listSeries(): Promise<MeetingSeriesDto[]> {
    return Promise.resolve([]);
  }
  public createSeries(
    _u: string,
    _t: string,
    input: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto> {
    throw new Error(`Unexpected createSeries ${input.name}`);
  }
  public findSeriesById(): Promise<MeetingSeriesDto | null> {
    return Promise.resolve(null);
  }
  public listMeetings(
    _u: string,
    _t: string,
    query: ListMeetingsQuery,
  ): Promise<ListMeetingsResponse> {
    return Promise.resolve({
      meetings: [this.meeting],
      total: 1,
      limit: query.limit,
      offset: query.offset,
    });
  }
  public createMeeting(_u: string, _t: string, input: CreateMeetingRequest): Promise<MeetingDto> {
    throw new Error(`Unexpected createMeeting ${input.title}`);
  }
  public updateMeeting(
    _u: string,
    _t: string,
    _id: string,
    _input: UpdateMeetingRequest,
  ): Promise<MeetingDto | null> {
    return Promise.resolve(this.meeting);
  }
  public deleteMeeting(): Promise<boolean> {
    return Promise.resolve(true);
  }

  public getMeetingDetail(
    userId: string,
    _accessToken: string,
    meetingId: string,
  ): Promise<MeetingDetailDto | null> {
    if (userId !== this.meeting.userId || meetingId !== this.meeting.id) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      meeting: this.meeting,
      participants: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          meetingId: this.meeting.id,
          speakerKey: 'you',
          displayName: 'You',
          sourceChannel: 'mic',
          speakingMs: 4000,
          wordCount: 9,
          createdAt: this.meeting.createdAt,
        },
      ],
      segments: [
        {
          id: this.segmentId,
          meetingId: this.meeting.id,
          participantId: '44444444-4444-4444-8444-444444444444',
          speakerKey: 'you',
          sourceChannel: 'mic',
          sequenceNum: 1,
          text: 'We decided to use PostgreSQL pgvector for meeting memory.',
          startMs: 1000,
          endMs: 5000,
          confidence: 0.99,
          detectedLanguage: 'en',
          createdAt: this.meeting.createdAt,
        },
      ],
      summary: null,
      decisions: [],
      actionItems: this.actionItems,
      highlights: [],
      questions: [],
      promises: [],
    });
  }

  public setMeetingStatus(
    _u: string,
    _t: string,
    _m: string,
    status: 'processing' | 'completed' | 'failed',
  ): Promise<void> {
    this.meeting.status = status;
    return Promise.resolve();
  }

  public saveMeetingIntelligence(
    _u: string,
    _t: string,
    meetingId: string,
    analysis: GroundedMeetingAnalysis,
    durationSeconds: number | null,
  ): Promise<void> {
    this.analysis = analysis;
    this.meeting.status = 'completed';
    this.meeting.durationSeconds = durationSeconds;
    const now = new Date().toISOString();
    this.actionItems = analysis.actionItems.map((item) => ({
      id: '55555555-5555-4555-8555-555555555555',
      meetingId,
      sourceSegmentId: item.sourceSegmentId,
      assigneeName: item.assigneeName,
      description: item.description,
      dueDate: item.dueDate,
      priority: item.priority,
      status: 'open',
      externalProvider: null,
      externalIssueKey: null,
      externalIssueUrl: null,
      createdAt: now,
      updatedAt: now,
    }));
    return Promise.resolve();
  }

  public updateActionItem(
    userId: string,
    _t: string,
    actionItemId: string,
    patch: UpdateActionItemRequest,
  ): Promise<ActionItemDto | null> {
    if (userId !== this.meeting.userId) return Promise.resolve(null);
    const item = this.actionItems.find((a) => a.id === actionItemId);
    if (!item) return Promise.resolve(null);
    if (patch.status) item.status = patch.status;
    return Promise.resolve(item);
  }

  public enableShareLink(
    userId: string,
    _t: string,
    meetingId: string,
    tokenHash: string,
  ): Promise<{ shareEnabled: boolean; shareExpiresAt: string | null } | null> {
    if (userId !== this.meeting.userId || meetingId !== this.meeting.id) {
      return Promise.resolve(null);
    }
    this.shareEnabled = true;
    this.shareTokenHash = tokenHash;
    return Promise.resolve({ shareEnabled: true, shareExpiresAt: null });
  }

  public disableShareLink(userId: string, _t: string, meetingId: string): Promise<boolean> {
    if (userId !== this.meeting.userId || meetingId !== this.meeting.id) {
      return Promise.resolve(false);
    }
    this.shareEnabled = false;
    this.shareTokenHash = null;
    return Promise.resolve(true);
  }

  public getPublicMeetingByTokenHash(tokenHash: string): Promise<PublicMeetingNotesDto | null> {
    if (!this.shareEnabled || this.shareTokenHash !== tokenHash) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      id: this.meeting.id,
      title: this.meeting.title,
      status: this.meeting.status,
      languageCode: this.meeting.languageCode,
      startedAt: this.meeting.startedAt,
      endedAt: this.meeting.endedAt,
      durationSeconds: this.meeting.durationSeconds,
      participants: [
        {
          speakerKey: 'you',
          displayName: 'You',
          sourceChannel: 'mic',
          speakingMs: 4000,
        },
      ],
      segments: [
        {
          id: this.segmentId,
          speakerKey: 'you',
          displayName: 'You',
          sourceChannel: 'mic',
          sequenceNum: 1,
          text: 'We decided to use PostgreSQL pgvector for meeting memory.',
          startMs: 1000,
          endMs: 5000,
        },
      ],
      summary: this.analysis
        ? {
            overview: this.analysis.overview,
            keyTopics: this.analysis.keyTopics,
            modelName: this.analysis.modelName,
          }
        : null,
      decisions: [],
      actionItems: this.actionItems,
      highlights: [],
    });
  }
}

describe('Phase 3 stop/analyze, action items, and shareable read-only routes', () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const MEETING_ID = '22222222-2222-4222-8222-222222222222';

  function buildApp() {
    const store = new InMemoryPhase3Store(USER_A, MEETING_ID);
    const fakeAi: AiProvider = {
      name: 'gemini',
      modelName: 'gemini-3.8-flash',
      generateMeetingIntelligence: () =>
        Promise.resolve({
          overview: 'Selected pgvector for meeting memory.',
          keyTopics: ['pgvector'],
          decisions: [
            {
              title: 'Use pgvector',
              description: 'Store meeting memory vectors in Supabase PostgreSQL.',
              status: 'confirmed',
              evidence: [
                {
                  segmentId: store.segmentId,
                  quoteText: 'We decided to use PostgreSQL pgvector for meeting memory.',
                },
                {
                  segmentId: '99999999-9999-4999-8999-999999999999',
                  quoteText: 'Hallucinated evidence',
                },
              ],
            },
          ],
          actionItems: [
            {
              description: 'Enable pgvector extension',
              assigneeName: 'You',
              priority: 'high',
              sourceSegmentId: store.segmentId,
            },
          ],
          promises: [],
        }),
      embedTexts: () => Promise.resolve([]),
      answerMemoryQuestion: () => Promise.resolve({ answer: '', citedChunkIndices: [] }),
    };

    const app = createApp({
      authMiddleware: createRequireAuth((token) =>
        Promise.resolve(token === 'token-a' ? { id: USER_A, email: 'a@example.com' } : null),
      ),
      meetingsService: new MeetingsService(store),
      intelligenceService: new IntelligenceService(store, store, () => fakeAi),
    });

    return { app, store };
  }

  it('analyzes meeting on stop, strips hallucinated evidence, updates action item, and manages public share links', async () => {
    const { app, store } = buildApp();

    const stopRes = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/stop`)
      .set('Authorization', 'Bearer token-a');

    expect(stopRes.status).toBe(200);
    const stopBody = stopRes.body as StopMeetingResponse;
    expect(stopBody.decisionsCount).toBe(1);
    expect(stopBody.actionItemsCount).toBe(1);
    expect(store.analysis?.decisions[0]?.evidence).toHaveLength(1);

    const patchActionRes = await request(app)
      .patch('/api/v1/action-items/55555555-5555-4555-8555-555555555555')
      .set('Authorization', 'Bearer token-a')
      .send({ status: 'done' });
    expect(patchActionRes.status).toBe(200);
    expect((patchActionRes.body as ActionItemDto).status).toBe('done');

    const shareRes = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/share`)
      .set('Authorization', 'Bearer token-a');
    expect(shareRes.status).toBe(200);
    const shareBody = shareRes.body as ShareLinkResponse;
    expect(shareBody.shareEnabled).toBe(true);
    const rawToken = shareBody.shareUrl?.split('/share/')[1];
    expect(rawToken).toBeTruthy();

    // Stored token must be SHA-256 hash, never plaintext
    expect(store.shareTokenHash).toBe(crypto.createHash('sha256').update(rawToken!).digest('hex'));

    const publicRes = await request(app).get(`/api/v1/public/meetings/${rawToken}`);
    expect(publicRes.status).toBe(200);
    const publicNotes = publicRes.body as PublicMeetingNotesDto;
    expect(publicNotes.title).toBe('Architecture Alignment');
    expect((publicNotes as Record<string, unknown>)['userId']).toBeUndefined();

    // Revoke share link -> public link returns 404
    const revokeRes = await request(app)
      .delete(`/api/v1/meetings/${MEETING_ID}/share`)
      .set('Authorization', 'Bearer token-a');
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await request(app).get(`/api/v1/public/meetings/${rawToken}`);
    expect(afterRevoke.status).toBe(404);
  });
});
