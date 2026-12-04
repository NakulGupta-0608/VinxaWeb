import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type {
  ActionItemDto,
  CatchUpResponse,
  CatchUpSummary,
  CreateMeetingRequest,
  CreateMeetingSeriesRequest,
  ListMeetingsResponse,
  MeetingDetailDto,
  MeetingDto,
  MeetingSeriesDto,
  PublicMeetingNotesDto,
  TranscriptSegmentDto,
  UpdateMeetingRequest,
} from '@meetscribe/shared';
import { createApp } from '../app.js';
import type { IntelligenceRepository } from '../db/intelligenceRepository.js';
import type { MeetingsRepository } from '../db/meetingsRepository.js';
import { createRequireAuth } from '../middleware/auth.js';
import type { AiProvider } from '../providers/ai/types.js';
import { IntelligenceService } from '../services/intelligenceService.js';
import { MeetingsService } from '../services/meetingsService.js';

const USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const MEETING_ID = '11111111-1111-4111-8111-111111111111';
const SEG_1 = '22222222-2222-4222-8222-222222222222';
const SEG_2 = '33333333-3333-4333-8333-333333333333';

class LiveMeetingMemoryStore implements MeetingsRepository, IntelligenceRepository {
  public meeting: MeetingDto;
  public segments: TranscriptSegmentDto[] = [];

  constructor() {
    const now = '2026-12-04T10:00:00.000Z';
    this.meeting = {
      id: MEETING_ID,
      userId: USER_A,
      seriesId: null,
      title: 'Live Architecture Sync',
      status: 'recording',
      languageCode: 'en-US',
      sttProvider: 'assemblyai',
      aiProvider: null,
      captureMode: 'mic_and_tab',
      meetingUrl: 'https://meet.google.com/abc-defg-hij',
      meetingProvider: 'google_meet',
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
    i: CreateMeetingSeriesRequest,
  ): Promise<MeetingSeriesDto> {
    return Promise.resolve({
      id: crypto.randomUUID(),
      userId: USER_A,
      name: i.name,
      description: i.description ?? null,
      createdAt: '',
      updatedAt: '',
    });
  }
  public findSeriesById(): Promise<MeetingSeriesDto | null> {
    return Promise.resolve(null);
  }
  public listMeetings(): Promise<ListMeetingsResponse> {
    return Promise.resolve({ meetings: [this.meeting], total: 1, limit: 20, offset: 0 });
  }
  public createMeeting(_u: string, _t: string, _i: CreateMeetingRequest): Promise<MeetingDto> {
    return Promise.resolve(this.meeting);
  }
  public getMeetingDetail(
    userId: string,
    _t: string,
    meetingId: string,
  ): Promise<MeetingDetailDto | null> {
    if (userId !== USER_A || meetingId !== MEETING_ID) return Promise.resolve(null);
    return Promise.resolve({
      meeting: this.meeting,
      participants: [
        {
          id: 'p1',
          meetingId: MEETING_ID,
          speakerKey: 'you',
          displayName: 'Priya',
          sourceChannel: 'mic',
          speakingMs: 4000,
          wordCount: 18,
          createdAt: this.meeting.startedAt,
        },
      ],
      segments: this.segments,
      summary: null,
      decisions: [],
      actionItems: [],
      highlights: [],
      questions: [
        {
          id: 'q1',
          meetingId: MEETING_ID,
          transcriptSegmentId: SEG_1,
          answeredSegmentId: null,
          askedBy: 'Priya',
          questionText: 'Should we ship Monday?',
          status: 'unanswered',
          createdAt: this.meeting.startedAt,
        },
      ],
      promises: [],
    });
  }
  public updateMeeting(
    _u: string,
    _t: string,
    _m: string,
    _i: UpdateMeetingRequest,
  ): Promise<MeetingDto | null> {
    return Promise.resolve(this.meeting);
  }
  public deleteMeeting(): Promise<boolean> {
    return Promise.resolve(false);
  }
  public renameParticipant(): Promise<null> {
    return Promise.resolve(null);
  }
  public setMeetingStatus(
    _u: string,
    _t: string,
    _m: string,
    status: MeetingDto['status'],
  ): Promise<void> {
    this.meeting = { ...this.meeting, status };
    return Promise.resolve();
  }
  public saveMeetingIntelligence(): Promise<void> {
    this.meeting = { ...this.meeting, status: 'completed' };
    return Promise.resolve();
  }
  public updateActionItem(): Promise<ActionItemDto | null> {
    return Promise.resolve(null);
  }
  public enableShareLink(): Promise<MeetingDto | null> {
    return Promise.resolve(null);
  }
  public disableShareLink(): Promise<boolean> {
    return Promise.resolve(false);
  }
  public getPublicMeetingByTokenHash(): Promise<PublicMeetingNotesDto | null> {
    return Promise.resolve(null);
  }
}

describe('Catch Me Up & On-Device PII Redaction integration', () => {
  it('handles empty transcripts, incremental updates, non-blocking live state, and redacted AI payloads', async () => {
    const store = new LiveMeetingMemoryStore();
    const generateCatchUpSpy = vi.fn(
      (input: { segments: Array<{ text: string }> }): Promise<CatchUpSummary> =>
        Promise.resolve({
          meetingOverview: 'Engineering reviewed deployment plans.',
          importantPoints: ['Switched to AssemblyAI streaming'],
          decisionsMade: [{ statement: 'Ship v1 on Monday', status: 'confirmed' }],
          actionItems: [{ task: 'Notify vendor', owner: 'Priya', deadline: '2026-12-08' }],
          currentDiscussion: input.segments[input.segments.length - 1]?.text ?? '',
          pendingQuestions: ['Should we ship Monday?'],
        }),
    );

    const mockAi: AiProvider = {
      name: 'gemini',
      modelName: 'gemini-3.1-flash-lite',
      generateMeetingIntelligence: vi.fn(() =>
        Promise.resolve({
          overview: 'Summary complete.',
          keyTopics: [],
          decisions: [],
          actionItems: [],
          promises: [],
        }),
      ),
      generateCatchUpSummary: generateCatchUpSpy,
      embedTexts: () => Promise.resolve([]),
      answerMemoryQuestion: () => Promise.resolve({ answer: '', citedChunkIndices: [] }),
    };

    const intelligenceService = new IntelligenceService(store, store, () => mockAi);
    const meetingsService = new MeetingsService(store);
    const authMiddleware = createRequireAuth((token) => {
      if (token === 'token-a') return Promise.resolve({ id: USER_A, email: 'a@example.com' });
      if (token === 'token-b') return Promise.resolve({ id: USER_B, email: 'b@example.com' });
      return Promise.resolve(null);
    });

    const app = createApp({ authMiddleware, meetingsService, intelligenceService });

    // 1. Empty ongoing transcript returns clean message without calling AI
    const emptyRes = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/catch-up`)
      .set('Authorization', 'Bearer token-a')
      .send({});
    expect(emptyRes.status).toBe(200);
    expect((emptyRes.body as CatchUpResponse).isEmpty).toBe(true);
    expect(generateCatchUpSpy).not.toHaveBeenCalled();

    // 2. Add ongoing transcript segments (with raw PII on server) and pass locally redacted segments
    store.segments = [
      {
        id: SEG_1,
        meetingId: MEETING_ID,
        participantId: 'p1',
        speakerKey: 'you',
        sourceChannel: 'mic',
        sequenceNum: 1,
        text: 'Let us ship on Monday. Email vendor@secret.io and call +1 415-555-0199.',
        startMs: 1000,
        endMs: 4000,
        confidence: 0.95,
        detectedLanguage: 'en',
        createdAt: store.meeting.startedAt,
      },
    ];

    const firstCatchUp = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/catch-up`)
      .set('Authorization', 'Bearer token-a')
      .send({
        piiRedactedOnDevice: true,
        redactedSegments: [
          {
            id: SEG_1,
            text: 'Let us ship on Monday. Email [EMAIL ADDRESS] and call [PHONE NUMBER].',
          },
        ],
      });

    expect(firstCatchUp.status).toBe(200);
    const body1 = firstCatchUp.body as CatchUpResponse;
    expect(body1.isEmpty).toBe(false);
    expect(body1.lastSequenceNum).toBe(1);
    expect(store.meeting.status).toBe('recording'); // Did NOT interrupt live recording!

    // Verify Gemini received redacted placeholders, NEVER raw PII
    const passedToAi = generateCatchUpSpy.mock.calls[0]?.[0];
    expect(passedToAi?.segments[0]?.text).not.toContain('vendor@secret.io');
    expect(passedToAi?.segments[0]?.text).not.toContain('415-555-0199');
    expect(passedToAi?.segments[0]?.text).toContain('[EMAIL ADDRESS]');

    // 3. Incremental call with no new segments skips redundant AI call
    const cachedCatchUp = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/catch-up`)
      .set('Authorization', 'Bearer token-a')
      .send({
        previousCatchUp: body1.summary,
        sinceSequenceNum: body1.lastSequenceNum,
      });
    expect(cachedCatchUp.status).toBe(200);
    expect((cachedCatchUp.body as CatchUpResponse).incremental).toBe(true);
    expect(generateCatchUpSpy).toHaveBeenCalledTimes(1);

    // 4. New segment arrives -> incremental Catch Me Up only sends delta segment 2
    store.segments.push({
      id: SEG_2,
      meetingId: MEETING_ID,
      participantId: 'p1',
      speakerKey: 'you',
      sourceChannel: 'mic',
      sequenceNum: 2,
      text: 'Now discussing Q4 rollout checklist.',
      startMs: 5000,
      endMs: 8000,
      confidence: 0.96,
      detectedLanguage: 'en',
      createdAt: store.meeting.startedAt,
    });

    const deltaCatchUp = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/catch-up`)
      .set('Authorization', 'Bearer token-a')
      .send({
        previousCatchUp: body1.summary,
        sinceSequenceNum: 1,
      });
    expect(deltaCatchUp.status).toBe(200);
    expect(generateCatchUpSpy).toHaveBeenCalledTimes(2);
    expect(generateCatchUpSpy.mock.calls[1]?.[0].segments).toHaveLength(1);
    expect((deltaCatchUp.body as CatchUpResponse).lastSequenceNum).toBe(2);

    // 5. Cross-user isolation enforced
    const unauthorizedCatchUp = await request(app)
      .post(`/api/v1/meetings/${MEETING_ID}/catch-up`)
      .set('Authorization', 'Bearer token-b')
      .send({});
    expect(unauthorizedCatchUp.status).toBe(404);
  });
});
