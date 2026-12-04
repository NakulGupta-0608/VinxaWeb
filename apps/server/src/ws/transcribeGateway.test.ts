import crypto from 'node:crypto';
import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import type {
  CreateHighlightRequest,
  HighlightDto,
  MeetingParticipantDto,
  MeetingQuestionDto,
  TranscriptSegmentDto,
  UpdateQuestionStatusRequest,
  WsServerEvent,
} from '@meetscribe/shared';
import type { HighlightsRepository } from '../db/highlightsRepository.js';
import type {
  InsertSegmentInput,
  SessionTranscriptState,
  TranscriptRepository,
  UpsertParticipantInput,
} from '../db/transcriptRepository.js';
import type {
  SpeechToTextProvider,
  SttLiveSession,
  SttStreamConfig,
  SttTranscriptEvent,
} from '../providers/stt/types.js';
import { attachTranscribeGateway } from './transcribeGateway.js';

class FakeTranscriptRepo implements TranscriptRepository, HighlightsRepository {
  public readonly participants = new Map<string, MeetingParticipantDto>();
  public readonly segments: TranscriptSegmentDto[] = [];
  public readonly highlights: HighlightDto[] = [];
  public readonly questions: MeetingQuestionDto[] = [];
  public completedDuration: number | null = null;

  constructor(
    private readonly ownerId: string,
    private readonly meetingId: string,
  ) {}

  public getSessionState(
    userId: string,
    _accessToken: string,
    meetingId: string,
  ): Promise<SessionTranscriptState | null> {
    if (userId !== this.ownerId || meetingId !== this.meetingId) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      participants: Array.from(this.participants.values()),
      maxSequenceNum: this.segments.length,
    });
  }

  public upsertParticipant(
    _accessToken: string,
    input: UpsertParticipantInput,
  ): Promise<MeetingParticipantDto> {
    const existing = this.participants.get(input.speakerKey);
    const record: MeetingParticipantDto = {
      id: existing?.id ?? crypto.randomUUID(),
      meetingId: input.meetingId,
      speakerKey: input.speakerKey,
      displayName: input.displayName,
      sourceChannel: input.sourceChannel,
      speakingMs: input.speakingMs,
      wordCount: input.wordCount,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    this.participants.set(input.speakerKey, record);
    return Promise.resolve(record);
  }

  public insertSegment(
    _accessToken: string,
    input: InsertSegmentInput,
  ): Promise<TranscriptSegmentDto> {
    const record: TranscriptSegmentDto = {
      id: crypto.randomUUID(),
      meetingId: input.meetingId,
      participantId: input.participantId,
      speakerKey: input.speakerKey,
      sourceChannel: input.sourceChannel,
      sequenceNum: input.sequenceNum,
      text: input.text,
      startMs: input.startMs,
      endMs: input.endMs,
      confidence: input.confidence,
      detectedLanguage: input.detectedLanguage,
      createdAt: new Date().toISOString(),
    };
    this.segments.push(record);
    return Promise.resolve(record);
  }

  public renameParticipant(): Promise<MeetingParticipantDto | null> {
    return Promise.resolve(null);
  }

  public markMeetingCompleted(
    _userId: string,
    _accessToken: string,
    _meetingId: string,
    durationSeconds: number,
  ): Promise<void> {
    this.completedDuration = durationSeconds;
    return Promise.resolve();
  }

  public createHighlight(
    userId: string,
    _t: string,
    meetingId: string,
    input: CreateHighlightRequest,
  ): Promise<HighlightDto | null> {
    if (userId !== this.ownerId || meetingId !== this.meetingId) return Promise.resolve(null);
    const h: HighlightDto = {
      id: crypto.randomUUID(),
      meetingId,
      transcriptSegmentId: input.transcriptSegmentId ?? null,
      label: input.label,
      note: input.note ?? null,
      timestampMs: input.timestampMs,
      createdAt: new Date().toISOString(),
    };
    this.highlights.push(h);
    return Promise.resolve(h);
  }

  public deleteHighlight(): Promise<boolean> {
    return Promise.resolve(true);
  }

  public insertQuestion(
    _t: string,
    input: {
      meetingId: string;
      transcriptSegmentId: string;
      askedBy: string;
      questionText: string;
    },
  ): Promise<MeetingQuestionDto> {
    const q: MeetingQuestionDto = {
      id: crypto.randomUUID(),
      meetingId: input.meetingId,
      transcriptSegmentId: input.transcriptSegmentId,
      answeredSegmentId: null,
      askedBy: input.askedBy,
      questionText: input.questionText,
      status: 'unanswered',
      createdAt: new Date().toISOString(),
    };
    this.questions.push(q);
    return Promise.resolve(q);
  }

  public markQuestionAnswered(
    _t: string,
    questionId: string,
    answeredSegmentId: string,
  ): Promise<void> {
    const q = this.questions.find((item) => item.id === questionId);
    if (q) {
      q.status = 'answered';
      q.answeredSegmentId = answeredSegmentId;
    }
    return Promise.resolve();
  }

  public updateQuestionStatus(
    _u: string,
    _t: string,
    _m: string,
    _q: string,
    _p: UpdateQuestionStatusRequest,
  ): Promise<MeetingQuestionDto | null> {
    return Promise.resolve(null);
  }
}

class FakeSttProvider implements SpeechToTextProvider {
  public readonly name = 'deepgram' as const;
  public readonly receivedAudioChunks: Buffer[] = [];
  private onTranscriptCb: ((event: SttTranscriptEvent) => void) | null = null;

  public emit(event: SttTranscriptEvent): void {
    this.onTranscriptCb?.(event);
  }

  public createLiveSession(
    _config: SttStreamConfig,
    callbacks: {
      onReady?: () => void;
      onTranscript: (event: SttTranscriptEvent) => void;
      onError: (err: Error) => void;
    },
  ): Promise<SttLiveSession> {
    this.onTranscriptCb = callbacks.onTranscript;
    callbacks.onReady?.();
    return Promise.resolve({
      sendAudio: (pcmChunk: Buffer) => {
        this.receivedAudioChunks.push(pcmChunk);
      },
      keepAlive: () => undefined,
      close: () => Promise.resolve(),
    });
  }
}

describe('WebSocket /ws/transcribe gateway', () => {
  const serversToClose: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      serversToClose.map(
        (s) =>
          new Promise<void>((resolve) => {
            s.close(() => resolve());
          }),
      ),
    );
    serversToClose.length = 0;
  });

  it('streams audio, persists segments, emits live health/questions/highlights, and stops cleanly', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const meetingId = '22222222-2222-4222-8222-222222222222';
    const repo = new FakeTranscriptRepo(userId, meetingId);
    const stt = new FakeSttProvider();

    const server = http.createServer();
    serversToClose.push(server);
    attachTranscribeGateway(server, {
      tokenVerifier: (token) =>
        Promise.resolve(token === 'good-token' ? { id: userId, email: 'a@b.com' } : null),
      transcriptRepository: repo,
      highlightsRepository: repo,
      sttProviderFactory: () => stt,
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws/transcribe`);

    const events: WsServerEvent[] = [];
    await new Promise<void>((resolve) => ws.once('open', () => resolve()));

    ws.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : Buffer.from(raw as Buffer).toString('utf8');
      events.push(JSON.parse(text) as WsServerEvent);
    });

    ws.send(
      JSON.stringify({
        type: 'session.start',
        accessToken: 'good-token',
        meetingId,
        sampleRate: 16000,
        channels: 2,
        languageCode: 'multi',
      }),
    );

    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'session.ready')).toBe(true);
    });

    ws.send(Buffer.from([1, 2, 3, 4]));
    await vi.waitFor(() => {
      expect(stt.receivedAudioChunks).toHaveLength(1);
    });

    stt.emit({
      type: 'final',
      channelIndex: 0,
      sourceChannel: 'mic',
      speakerKey: 'you',
      text: 'Should we deploy today?',
      startMs: 100,
      endMs: 1600,
      confidence: 0.96,
    });

    stt.emit({
      type: 'final',
      channelIndex: 1,
      sourceChannel: 'tab',
      speakerKey: 'speaker_0',
      text: 'Yes, deploy after tests pass.',
      startMs: 1800,
      endMs: 3300,
      confidence: 0.97,
      detectedLanguage: 'en',
    });

    ws.send(
      JSON.stringify({
        type: 'highlight.create',
        timestampMs: 2000,
        label: 'Decision',
        note: 'Deploy decision',
      }),
    );

    await vi.waitFor(() => {
      expect(events.filter((e) => e.type === 'transcript.final')).toHaveLength(2);
      expect(events.some((e) => e.type === 'highlight.saved')).toBe(true);
      expect(events.some((e) => e.type === 'question.detected' && e.status === 'answered')).toBe(
        true,
      );
    });

    const latestHealth = [...events].reverse().find((e) => e.type === 'health.update');
    expect(latestHealth?.type).toBe('health.update');
    if (latestHealth?.type === 'health.update') {
      expect(latestHealth.balanceScore).toBe(100);
      expect(latestHealth.unansweredQuestionsCount).toBe(0);
    }

    ws.send(JSON.stringify({ type: 'session.stop' }));
    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'session.stopped')).toBe(true);
    });
    expect(repo.completedDuration).toBeGreaterThanOrEqual(1);
  });
});
