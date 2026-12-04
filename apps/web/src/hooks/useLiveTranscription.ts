import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  WsServerEventSchema,
  type CaptureMode,
  type HighlightDto,
  type MeetingQuestionDto,
  type WsClientControl,
  type WsHealthUpdateEvent,
} from '@meetscribe/shared';
import { renameParticipant } from '../api/meetings';
import {
  AudioCaptureError,
  startDualAudioCapture,
  type AudioCaptureController,
} from '../audio/capture';
import { buildWsTranscribeUrl } from '../audio/pcmUtils';
import type { HealthQuestionItem } from '../components/HealthMonitorPanel';
import type { HighlightItem } from '../components/HighlightsPanel';
import type { InterimTranscriptLine, TranscriptLineItem } from '../components/TranscriptList';

export type LiveSessionPhase =
  'idle' | 'connecting' | 'recording' | 'paused' | 'stopping' | 'stopped';

export function useLiveTranscription(options: {
  meetingId: string;
  accessToken: string | null;
  languageCode: string;
  captureMode: CaptureMode;
  initialSegments?: TranscriptLineItem[];
  initialHighlights?: HighlightDto[];
  initialQuestions?: MeetingQuestionDto[];
}) {
  const {
    meetingId,
    accessToken,
    languageCode,
    captureMode,
    initialSegments,
    initialHighlights,
    initialQuestions,
  } = options;

  const [phase, setPhase] = useState<LiveSessionPhase>('idle');
  const [sttProvider, setSttProvider] = useState<string | null>(null);
  const [liveSegments, setLiveSegments] = useState<TranscriptLineItem[]>([]);
  const [liveHighlights, setLiveHighlights] = useState<HighlightItem[]>([]);
  const [liveQuestions, setLiveQuestions] = useState<HealthQuestionItem[]>([]);
  const [health, setHealth] = useState<Omit<WsHealthUpdateEvent, 'type'> | null>(null);
  const [renamedSpeakers, setRenamedSpeakers] = useState<Record<string, string>>({});
  const [interim, setInterim] = useState<InterimTranscriptLine | null>(null);
  const [levels, setLevels] = useState<{ mic: number; tab: number }>({ mic: 0, tab: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [recordingBlobUrl, setRecordingBlobUrl] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const captureRef = useRef<AudioCaptureController | null>(null);
  const timerRef = useRef<number | null>(null);
  const phaseRef = useRef<LiveSessionPhase>('idle');
  const elapsedRef = useRef<number>(0);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    elapsedRef.current = elapsedSeconds;
  }, [elapsedSeconds]);

  const segments = useMemo<TranscriptLineItem[]>(() => {
    const merged = new Map<string, TranscriptLineItem>();
    for (const seg of initialSegments ?? []) {
      merged.set(seg.id, {
        ...seg,
        displayName: renamedSpeakers[seg.speakerKey] ?? seg.displayName,
      });
    }
    for (const seg of liveSegments) {
      merged.set(seg.id, {
        ...seg,
        displayName: renamedSpeakers[seg.speakerKey] ?? seg.displayName,
      });
    }
    return Array.from(merged.values());
  }, [initialSegments, liveSegments, renamedSpeakers]);

  const highlights = useMemo<HighlightItem[]>(() => {
    const merged = new Map<string, HighlightItem>();
    for (const h of initialHighlights ?? []) {
      merged.set(h.id, {
        id: h.id,
        transcriptSegmentId: h.transcriptSegmentId,
        label: h.label,
        note: h.note,
        timestampMs: h.timestampMs,
      });
    }
    for (const h of liveHighlights) {
      merged.set(h.id, h);
    }
    return Array.from(merged.values()).sort((a, b) => a.timestampMs - b.timestampMs);
  }, [initialHighlights, liveHighlights]);

  const questions = useMemo<HealthQuestionItem[]>(() => {
    const merged = new Map<string, HealthQuestionItem>();
    for (const q of initialQuestions ?? []) {
      merged.set(q.id, {
        id: q.id,
        segmentId: q.transcriptSegmentId,
        askedBy: q.askedBy,
        text: q.questionText,
        status: q.status,
      });
    }
    for (const q of liveQuestions) {
      merged.set(q.id, q);
    }
    return Array.from(merged.values());
  }, [initialQuestions, liveQuestions]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopAllResources = useCallback(async () => {
    stopTimer();
    const capture = captureRef.current;
    captureRef.current = null;
    if (capture) {
      const blob = await capture.stop();
      if (blob) {
        setRecordingBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      }
    }
    setLevels({ mic: 0, tab: 0 });
  }, [stopTimer]);

  const stop = useCallback(async () => {
    if (
      phaseRef.current === 'idle' ||
      phaseRef.current === 'stopped' ||
      phaseRef.current === 'stopping'
    ) {
      return;
    }
    setPhase('stopping');
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      const msg: WsClientControl = { type: 'session.stop' };
      ws.send(JSON.stringify(msg));
    }
    await stopAllResources();
    setInterim(null);
    setPhase('stopped');
  }, [stopAllResources]);

  const start = useCallback(async () => {
    if (!accessToken) {
      setError('You must be signed in to start recording.');
      return;
    }

    setError(null);
    setPhase('connecting');

    let capture: AudioCaptureController;
    try {
      capture = await startDualAudioCapture({
        mode: captureMode,
        onPcmFrame: (pcmBuffer) => {
          const ws = wsRef.current;
          if (ws && ws.readyState === WebSocket.OPEN && phaseRef.current === 'recording') {
            ws.send(pcmBuffer);
          }
        },
        onLevels: (nextLevels) => setLevels(nextLevels),
        onTabEnded: () => {
          setError('Shared meeting tab was closed or sharing stopped.');
          void stop();
        },
      });
    } catch (err) {
      setPhase('idle');
      if (err instanceof AudioCaptureError) {
        setError(err.message);
      } else {
        setError('Failed to access microphone or meeting tab audio.');
      }
      return;
    }

    captureRef.current = capture;

    const ws = new WebSocket(buildWsTranscribeUrl());
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      const startControl: WsClientControl = {
        type: 'session.start',
        accessToken,
        meetingId,
        sampleRate: 16000,
        channels: capture.channels,
        languageCode,
      };
      ws.send(JSON.stringify(startControl));
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let raw: unknown;
      try {
        raw = JSON.parse(event.data);
      } catch {
        return;
      }
      const parsed = WsServerEventSchema.safeParse(raw);
      if (!parsed.success) return;

      const msg = parsed.data;
      if (msg.type === 'session.ready') {
        setSttProvider(msg.sttProvider);
        setPhase('recording');
        stopTimer();
        timerRef.current = window.setInterval(() => {
          if (phaseRef.current === 'recording') {
            setElapsedSeconds((prev) => prev + 1);
          }
        }, 1000);
      } else if (msg.type === 'transcript.interim') {
        setInterim({
          speakerKey: msg.speakerKey,
          displayName: msg.displayName,
          sourceChannel: msg.sourceChannel,
          text: msg.text,
          startMs: msg.startMs,
        });
      } else if (msg.type === 'transcript.final') {
        setInterim(null);
        setLiveSegments((prev) => [
          ...prev,
          {
            id: msg.segmentId,
            speakerKey: msg.speakerKey,
            displayName: msg.displayName,
            sourceChannel: msg.sourceChannel,
            text: msg.text,
            startMs: msg.startMs,
            endMs: msg.endMs,
            detectedLanguage: msg.detectedLanguage,
          },
        ]);
      } else if (msg.type === 'health.update') {
        setHealth({
          totalSpeakingMs: msg.totalSpeakingMs,
          balanceScore: msg.balanceScore,
          speakers: msg.speakers,
          unansweredQuestionsCount: msg.unansweredQuestionsCount,
        });
      } else if (msg.type === 'question.detected') {
        setLiveQuestions((prev) => {
          const existingIdx = prev.findIndex((q) => q.id === msg.questionId);
          const item: HealthQuestionItem = {
            id: msg.questionId,
            segmentId: msg.segmentId,
            askedBy: msg.askedBy,
            text: msg.text,
            status: msg.status,
          };
          if (existingIdx >= 0) {
            const copy = [...prev];
            copy[existingIdx] = item;
            return copy;
          }
          return [...prev, item];
        });
      } else if (msg.type === 'highlight.saved') {
        setLiveHighlights((prev) => [
          ...prev,
          {
            id: msg.highlightId,
            transcriptSegmentId: msg.transcriptSegmentId ?? null,
            label: msg.label,
            note: msg.note ?? null,
            timestampMs: msg.timestampMs,
          },
        ]);
      } else if (msg.type === 'session.stopped') {
        setElapsedSeconds(msg.durationSeconds);
        setPhase('stopped');
      } else if (msg.type === 'error') {
        setError(msg.message);
        if (!msg.recoverable) {
          void stopAllResources();
          setPhase('stopped');
        }
      }
    };

    ws.onerror = () => {
      setError('WebSocket connection error during live transcription.');
    };

    ws.onclose = () => {
      if (phaseRef.current === 'recording' || phaseRef.current === 'connecting') {
        void stopAllResources();
        setPhase('stopped');
      }
    };
  }, [accessToken, captureMode, languageCode, meetingId, stop, stopAllResources, stopTimer]);

  const pause = useCallback(() => {
    if (phaseRef.current !== 'recording') return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'session.pause' } satisfies WsClientControl));
    }
    setPhase('paused');
  }, []);

  const resume = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'session.resume' } satisfies WsClientControl));
    }
    setPhase('recording');
  }, []);

  const createHighlight = useCallback(
    (label: string, note?: string) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const latestSeg = segments[segments.length - 1];
      const timestampMs = latestSeg ? latestSeg.endMs : elapsedRef.current * 1000;
      const control: WsClientControl = {
        type: 'highlight.create',
        timestampMs,
        label: label.trim() || 'Important',
        note: note?.trim() || null,
        transcriptSegmentId: latestSeg?.id ?? null,
      };
      ws.send(JSON.stringify(control));
    },
    [segments],
  );

  const handleRenameSpeaker = useCallback(
    async (speakerKey: string, displayName: string) => {
      if (!accessToken) return;
      const updated = await renameParticipant(accessToken, meetingId, speakerKey, displayName);
      setRenamedSpeakers((prev) => ({
        ...prev,
        [speakerKey]: updated.displayName,
      }));
      setInterim((prev) =>
        prev && prev.speakerKey === speakerKey
          ? { ...prev, displayName: updated.displayName }
          : prev,
      );
    },
    [accessToken, meetingId],
  );

  useEffect(() => {
    return () => {
      stopTimer();
      wsRef.current?.close();
      void captureRef.current?.stop();
    };
  }, [stopTimer]);

  useEffect(() => {
    return () => {
      if (recordingBlobUrl) {
        URL.revokeObjectURL(recordingBlobUrl);
      }
    };
  }, [recordingBlobUrl]);

  return {
    phase,
    sttProvider,
    segments,
    highlights,
    questions,
    health,
    interim,
    levels,
    elapsedSeconds,
    error,
    recordingBlobUrl,
    start,
    pause,
    resume,
    stop,
    createHighlight,
    renameSpeaker: handleRenameSpeaker,
  };
}
