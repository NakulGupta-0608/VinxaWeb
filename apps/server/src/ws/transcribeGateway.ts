import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  WsClientControlSchema,
  type WsServerEvent,
  type WsSessionStartControl,
} from '@meetscribe/shared';
import { env } from '../config/env.js';
import {
  SupabaseHighlightsRepository,
  type HighlightsRepository,
} from '../db/highlightsRepository.js';
import {
  SupabaseTranscriptRepository,
  type TranscriptRepository,
} from '../db/transcriptRepository.js';
import { verifySupabaseJwt, type TokenVerifier } from '../middleware/auth.js';
import { createSttProvider } from '../providers/stt/factory.js';
import type {
  SpeechToTextProvider,
  SttLiveSession,
  SttTranscriptEvent,
} from '../providers/stt/types.js';
import { MeetingHealthTracker } from '../services/healthMonitor.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export interface TranscribeGatewayDeps {
  tokenVerifier?: TokenVerifier;
  transcriptRepository?: TranscriptRepository;
  highlightsRepository?: HighlightsRepository;
  sttProviderFactory?: () => SpeechToTextProvider;
  maxConcurrentSessionsPerUser?: number;
  idleTimeoutMs?: number;
  authTimeoutMs?: number;
}

interface ParticipantCacheEntry {
  id: string;
  displayName: string;
  speakingMs: number;
  wordCount: number;
}

function defaultDisplayName(speakerKey: string): string {
  if (speakerKey === 'you') return 'You';
  const numMatch = /^speaker_(\d+)$/.exec(speakerKey);
  if (numMatch?.[1] !== undefined) {
    return `Speaker ${Number(numMatch[1]) + 1}`;
  }
  const alphaMatch = /^speaker_([a-z]+)$/i.exec(speakerKey);
  if (alphaMatch?.[1]) {
    return `Speaker ${alphaMatch[1].toUpperCase()}`;
  }
  return speakerKey;
}

function sendEvent(ws: WebSocket, event: WsServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(event));
  }
}

export function attachTranscribeGateway(
  server: http.Server,
  deps: TranscribeGatewayDeps = {},
): WebSocketServer {
  const tokenVerifier = deps.tokenVerifier ?? verifySupabaseJwt;
  const transcriptRepository = deps.transcriptRepository ?? new SupabaseTranscriptRepository();
  const highlightsRepository = deps.highlightsRepository ?? new SupabaseHighlightsRepository();
  const sttProviderFactory = deps.sttProviderFactory ?? (() => createSttProvider());
  const maxSessions = deps.maxConcurrentSessionsPerUser ?? env.WS_MAX_CONCURRENT_SESSIONS_PER_USER;
  const idleTimeoutMs = deps.idleTimeoutMs ?? env.WS_IDLE_TIMEOUT_MS;
  const authTimeoutMs = deps.authTimeoutMs ?? 5000;

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024,
  });

  const activeSessionsByUser = new Map<string, number>();

  server.on('upgrade', (request, socket, head) => {
    const requestPath = (request.url ?? '').split('?')[0];
    if (requestPath !== '/ws/transcribe') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    let authenticatedUserId: string | null = null;
    let accessToken: string | null = null;
    let meetingId: string | null = null;
    let sttSession: SttLiveSession | null = null;
    let paused = false;
    let stopped = false;
    let startedAtMs = Date.now();
    let sequenceNum = 0;
    let maxEndMs = 0;
    let persistQueue: Promise<void> = Promise.resolve();
    const participants = new Map<string, ParticipantCacheEntry>();
    const healthTracker = new MeetingHealthTracker();

    let idleTimer: NodeJS.Timeout | null = null;
    let healthInterval: NodeJS.Timeout | null = null;

    const emitHealthUpdate = (): void => {
      if (stopped || !authenticatedUserId) return;
      const snap = healthTracker.getSnapshot();
      sendEvent(ws, {
        type: 'health.update',
        totalSpeakingMs: snap.totalSpeakingMs,
        balanceScore: snap.balanceScore,
        speakers: snap.speakers,
        unansweredQuestionsCount: snap.unansweredQuestionsCount,
      });
    };

    const resetIdleTimer = (): void => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        logger.warn('Closing idle WebSocket transcription session', { meetingId });
        sendEvent(ws, {
          type: 'error',
          code: 'IDLE_TIMEOUT',
          message: 'Transcription stream closed due to audio inactivity.',
          recoverable: false,
        });
        void cleanupSession(false);
        ws.close(1000, 'Idle timeout');
      }, idleTimeoutMs);
    };

    const authTimer = setTimeout(() => {
      if (!authenticatedUserId) {
        sendEvent(ws, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Authentication timeout: send session.start within 5 seconds.',
          recoverable: false,
        });
        ws.close(1008, 'Authentication timeout');
      }
    }, authTimeoutMs);

    const cleanupSession = async (markCompleted: boolean): Promise<void> => {
      if (stopped) return;
      stopped = true;
      clearTimeout(authTimer);
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (healthInterval) {
        clearInterval(healthInterval);
        healthInterval = null;
      }

      if (authenticatedUserId) {
        const current = activeSessionsByUser.get(authenticatedUserId) ?? 0;
        if (current <= 1) {
          activeSessionsByUser.delete(authenticatedUserId);
        } else {
          activeSessionsByUser.set(authenticatedUserId, current - 1);
        }
      }

      if (sttSession) {
        const sessionToClose = sttSession;
        sttSession = null;
        try {
          await sessionToClose.close();
        } catch (err) {
          logger.warn('Failed to close STT session cleanly', {
            meetingId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      await persistQueue.catch(() => undefined);

      if (markCompleted && authenticatedUserId && accessToken && meetingId) {
        const elapsedSeconds = Math.max(
          Math.round((Date.now() - startedAtMs) / 1000),
          Math.round(maxEndMs / 1000),
        );
        try {
          await transcriptRepository.markMeetingCompleted(
            authenticatedUserId,
            accessToken,
            meetingId,
            elapsedSeconds,
          );
          sendEvent(ws, {
            type: 'session.stopped',
            meetingId,
            durationSeconds: elapsedSeconds,
          });
        } catch (err) {
          logger.error('Failed to mark meeting completed on stop', {
            meetingId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    };

    const handleTranscriptEvent = (event: SttTranscriptEvent): void => {
      if (stopped) return;
      maxEndMs = Math.max(maxEndMs, event.endMs);
      const cached = participants.get(event.speakerKey);
      const displayName = cached?.displayName ?? defaultDisplayName(event.speakerKey);

      if (event.type === 'interim') {
        sendEvent(ws, {
          type: 'transcript.interim',
          channelIndex: event.channelIndex,
          speakerKey: event.speakerKey,
          displayName,
          sourceChannel: event.sourceChannel,
          text: event.text,
          startMs: event.startMs,
          endMs: event.endMs,
        });
        return;
      }

      const nextSeq = ++sequenceNum;
      const currentMeetingId = meetingId;
      const currentToken = accessToken;
      if (!currentMeetingId || !currentToken) return;

      persistQueue = persistQueue.then(async () => {
        if (stopped) return;
        const segmentDuration = Math.max(0, event.endMs - event.startMs);
        const wordDelta = event.text.trim().split(/\s+/).filter(Boolean).length;
        const existing = participants.get(event.speakerKey);
        const resolvedDisplayName = existing?.displayName ?? displayName;

        const upsertedParticipant = await transcriptRepository.upsertParticipant(currentToken, {
          meetingId: currentMeetingId,
          speakerKey: event.speakerKey,
          displayName: resolvedDisplayName,
          sourceChannel: event.sourceChannel,
          speakingMs: (existing?.speakingMs ?? 0) + segmentDuration,
          wordCount: (existing?.wordCount ?? 0) + wordDelta,
        });

        participants.set(event.speakerKey, {
          id: upsertedParticipant.id,
          displayName: upsertedParticipant.displayName,
          speakingMs: upsertedParticipant.speakingMs,
          wordCount: upsertedParticipant.wordCount,
        });

        const segment = await transcriptRepository.insertSegment(currentToken, {
          meetingId: currentMeetingId,
          participantId: upsertedParticipant.id,
          speakerKey: event.speakerKey,
          sourceChannel: event.sourceChannel,
          sequenceNum: nextSeq,
          text: event.text,
          startMs: event.startMs,
          endMs: event.endMs,
          confidence: event.confidence,
          detectedLanguage: event.detectedLanguage ?? null,
        });

        sendEvent(ws, {
          type: 'transcript.final',
          segmentId: segment.id,
          sequenceNum: segment.sequenceNum,
          channelIndex: event.channelIndex,
          speakerKey: segment.speakerKey,
          displayName: upsertedParticipant.displayName,
          sourceChannel: segment.sourceChannel,
          text: segment.text,
          startMs: segment.startMs,
          endMs: segment.endMs,
          confidence: segment.confidence,
          detectedLanguage: segment.detectedLanguage,
        });

        // Update Live Health Monitor & question detection
        const healthOutcome = healthTracker.recordFinalSegment({
          speakerKey: segment.speakerKey,
          displayName: upsertedParticipant.displayName,
          durationMs: segmentDuration,
          sequenceNum: segment.sequenceNum,
          text: segment.text,
        });

        for (const answered of healthOutcome.answeredQuestions) {
          await highlightsRepository.markQuestionAnswered(currentToken, answered.id, segment.id);
          sendEvent(ws, {
            type: 'question.detected',
            questionId: answered.id,
            segmentId: answered.segmentId,
            askedBy: answered.askedBy,
            text: answered.text,
            status: 'answered',
          });
        }

        if (healthOutcome.newQuestionText) {
          const insertedQuestion = await highlightsRepository.insertQuestion(currentToken, {
            meetingId: currentMeetingId,
            transcriptSegmentId: segment.id,
            askedBy: upsertedParticipant.displayName,
            questionText: healthOutcome.newQuestionText,
          });
          healthTracker.registerQuestion({
            id: insertedQuestion.id,
            segmentId: segment.id,
            speakerKey: segment.speakerKey,
            askedBy: insertedQuestion.askedBy,
            text: insertedQuestion.questionText,
            sequenceNum: segment.sequenceNum,
            status: 'unanswered',
          });
          sendEvent(ws, {
            type: 'question.detected',
            questionId: insertedQuestion.id,
            segmentId: segment.id,
            askedBy: insertedQuestion.askedBy,
            text: insertedQuestion.questionText,
            status: 'unanswered',
          });
        }

        emitHealthUpdate();
      });

      persistQueue = persistQueue.catch((err: unknown) => {
        logger.error('Failed to persist transcript segment', {
          meetingId: currentMeetingId,
          error: err instanceof Error ? err.message : String(err),
        });
        sendEvent(ws, {
          type: 'error',
          code: 'PERSISTENCE_ERROR',
          message: 'Failed to save transcript segment.',
          recoverable: true,
        });
      });
    };

    const startSession = async (control: WsSessionStartControl): Promise<void> => {
      if (authenticatedUserId) {
        sendEvent(ws, {
          type: 'error',
          code: 'SESSION_ALREADY_STARTED',
          message: 'Transcription session has already started.',
          recoverable: true,
        });
        return;
      }

      const user = await tokenVerifier(control.accessToken);
      if (!user) {
        sendEvent(ws, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Invalid or expired access token.',
          recoverable: false,
        });
        ws.close(1008, 'Unauthorized');
        return;
      }

      const activeCount = activeSessionsByUser.get(user.id) ?? 0;
      if (activeCount >= maxSessions) {
        sendEvent(ws, {
          type: 'error',
          code: 'RATE_LIMITED',
          message: `Maximum concurrent transcription sessions (${maxSessions}) reached.`,
          recoverable: false,
        });
        ws.close(1008, 'Concurrent session limit exceeded');
        return;
      }

      const state = await transcriptRepository.getSessionState(
        user.id,
        control.accessToken,
        control.meetingId,
      );
      if (!state) {
        sendEvent(ws, {
          type: 'error',
          code: 'NOT_FOUND',
          message: 'Meeting not found or access denied.',
          recoverable: false,
        });
        ws.close(1008, 'Meeting not found');
        return;
      }

      authenticatedUserId = user.id;
      accessToken = control.accessToken;
      meetingId = control.meetingId;
      sequenceNum = state.maxSequenceNum;
      startedAtMs = Date.now();
      clearTimeout(authTimer);
      activeSessionsByUser.set(user.id, activeCount + 1);

      for (const p of state.participants) {
        participants.set(p.speakerKey, {
          id: p.id,
          displayName: p.displayName,
          speakingMs: p.speakingMs,
          wordCount: p.wordCount,
        });
      }
      healthTracker.seedParticipants(state.participants);

      const provider = sttProviderFactory();
      let reportedUpstreamError = false;
      sttSession = await provider.createLiveSession(
        {
          meetingId: control.meetingId,
          sampleRate: control.sampleRate,
          channels: control.channels,
          language: control.languageCode,
          enableDiarization: true,
        },
        {
          onTranscript: handleTranscriptEvent,
          onError: (err) => {
            reportedUpstreamError = true;
            logger.error('Upstream STT error', {
              meetingId,
              provider: provider.name,
              error: err.message,
            });
            sendEvent(ws, {
              type: 'error',
              code: 'STT_PROVIDER_ERROR',
              message: err.message,
              recoverable: false,
            });
          },
          onClose: (code, reason) => {
            if (!stopped && !reportedUpstreamError) {
              logger.warn('Upstream STT closed unexpectedly', { meetingId, code, reason });
              sendEvent(ws, {
                type: 'error',
                code: 'STT_STREAM_CLOSED',
                message: 'Speech-to-text upstream connection closed.',
                recoverable: false,
              });
            }
          },
        },
      );

      resetIdleTimer();
      healthInterval = setInterval(emitHealthUpdate, 5000);

      sendEvent(ws, {
        type: 'session.ready',
        meetingId: control.meetingId,
        sttProvider: provider.name,
      });
      emitHealthUpdate();
    };

    ws.on('message', (data, isBinary) => {
      if (stopped) return;

      if (isBinary) {
        if (!sttSession || paused) {
          return;
        }
        resetIdleTimer();
        const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        sttSession.sendAudio(chunk);
        return;
      }

      const rawText =
        typeof data === 'string' ? data : Buffer.from(data as Buffer).toString('utf8');
      let jsonBody: unknown;
      try {
        jsonBody = JSON.parse(rawText);
      } catch {
        sendEvent(ws, {
          type: 'error',
          code: 'VALIDATION_ERROR',
          message: 'Control message must be valid JSON.',
          recoverable: true,
        });
        return;
      }

      const parsed = WsClientControlSchema.safeParse(jsonBody);
      if (!parsed.success) {
        sendEvent(ws, {
          type: 'error',
          code: 'VALIDATION_ERROR',
          message: 'Invalid WebSocket control payload.',
          recoverable: true,
        });
        return;
      }

      const control = parsed.data;
      if (control.type === 'session.start') {
        void startSession(control).catch((err: unknown) => {
          const message =
            err instanceof AppError
              ? err.message
              : err instanceof Error
                ? err.message
                : 'Failed to start transcription session.';
          const code = err instanceof AppError ? err.code : 'INTERNAL_ERROR';
          sendEvent(ws, { type: 'error', code, message, recoverable: false });
          void cleanupSession(false);
          ws.close(1011, 'Failed to start session');
        });
        return;
      }

      if (!authenticatedUserId || !sttSession || !accessToken || !meetingId) {
        sendEvent(ws, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Session has not been started.',
          recoverable: true,
        });
        return;
      }

      if (control.type === 'session.pause') {
        paused = true;
        sttSession.keepAlive();
        resetIdleTimer();
      } else if (control.type === 'session.resume') {
        paused = false;
        resetIdleTimer();
      } else if (control.type === 'highlight.create') {
        const uid = authenticatedUserId;
        const tok = accessToken;
        const mid = meetingId;
        void highlightsRepository
          .createHighlight(uid, tok, mid, {
            timestampMs: control.timestampMs,
            label: control.label,
            note: control.note ?? null,
            transcriptSegmentId: control.transcriptSegmentId ?? null,
          })
          .then((saved) => {
            if (!saved) return;
            sendEvent(ws, {
              type: 'highlight.saved',
              highlightId: saved.id,
              transcriptSegmentId: saved.transcriptSegmentId,
              timestampMs: saved.timestampMs,
              label: saved.label,
              note: saved.note,
            });
          })
          .catch((err: unknown) => {
            logger.warn('Failed to save WS highlight', {
              meetingId: mid,
              error: err instanceof Error ? err.message : String(err),
            });
          });
      } else if (control.type === 'session.stop') {
        void cleanupSession(true).then(() => {
          ws.close(1000, 'Session stopped');
        });
      }
    });

    ws.on('close', () => {
      void cleanupSession(false);
    });

    ws.on('error', (err) => {
      logger.warn('WebSocket client error', {
        meetingId,
        error: err.message,
      });
      void cleanupSession(false);
    });
  });

  return wss;
}
