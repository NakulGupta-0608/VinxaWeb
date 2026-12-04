import { useCallback, useEffect, useRef, useState } from 'react';
import {
  WsServerEventSchema,
  type CaptureMode,
  type SourceChannel,
  type WsHealthUpdateEvent,
} from '@meetscribe/shared';
import { startSidePanelAudioCapture, type SidePanelAudioController } from '../audio/capture';

export type SidePanelPhase = 'idle' | 'connecting' | 'recording' | 'paused' | 'stopped';

export interface LiveTranscriptItem {
  id: string;
  sequenceNum: number;
  speakerKey: string;
  displayName: string;
  sourceChannel: SourceChannel;
  text: string;
  startMs: number;
  endMs: number;
}

export interface LiveHighlightItem {
  id: string;
  timestampMs: number;
  label: string;
}

function buildWsTranscribeUrl(serverUrl: string, meetingId: string): string {
  const parsed = new URL(serverUrl);
  const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${parsed.host}/ws/transcribe?meetingId=${encodeURIComponent(meetingId)}`;
}

export function formatElapsedMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function useSidePanelSession(params: { serverUrl: string; accessToken: string | null }) {
  const { serverUrl, accessToken } = params;
  const [phase, setPhase] = useState<SidePanelPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [segments, setSegments] = useState<LiveTranscriptItem[]>([]);
  const [interimText, setInterimText] = useState<string>('');
  const [highlights, setHighlights] = useState<LiveHighlightItem[]>([]);
  const [health, setHealth] = useState<WsHealthUpdateEvent | null>(null);
  const [levels, setLevels] = useState({ mic: 0, tab: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const captureRef = useRef<SidePanelAudioController | null>(null);
  const timerRef = useRef<number | null>(null);
  const isPausedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stop = useCallback(async () => {
    clearTimer();
    isPausedRef.current = false;
    setLevels({ mic: 0, tab: 0 });
    setInterimText('');

    const capture = captureRef.current;
    captureRef.current = null;
    if (capture) {
      await capture.stop();
    }

    const ws = wsRef.current;
    wsRef.current = null;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'session.stop' }));
      ws.close();
    } else if (ws && ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }

    setPhase('stopped');
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      clearTimer();
      void captureRef.current?.stop();
      wsRef.current?.close();
    };
  }, [clearTimer]);

  const start = useCallback(
    async (options: {
      meetingId: string;
      languageCode: string;
      captureMode: CaptureMode;
    }): Promise<boolean> => {
      if (!accessToken) {
        setError('Please sign in first.');
        return false;
      }

      setError(null);
      setSegments([]);
      setHighlights([]);
      setHealth(null);
      setInterimText('');
      setElapsedSeconds(0);
      setPhase('connecting');

      let capture: SidePanelAudioController;
      try {
        capture = await startSidePanelAudioCapture({
          mode: options.captureMode,
          onPcmFrame: (buf) => {
            const ws = wsRef.current;
            if (!isPausedRef.current && ws && ws.readyState === WebSocket.OPEN) {
              ws.send(buf);
            }
          },
          onLevels: (lvl) => {
            setLevels(lvl);
          },
          onTabEnded: () => {
            setError('Shared meeting tab stopped sending audio.');
            void stop();
          },
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to start audio capture.');
        setPhase('idle');
        return false;
      }

      captureRef.current = capture;
      const ws = new WebSocket(buildWsTranscribeUrl(serverUrl, options.meetingId));
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      return new Promise<boolean>((resolve) => {
        let settled = false;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'session.start',
              accessToken,
              meetingId: options.meetingId,
              sampleRate: 16000,
              channels: capture.channels,
              languageCode: options.languageCode,
            }),
          );
        };

        ws.onmessage = (ev) => {
          if (typeof ev.data !== 'string') return;
          let parsedJson: unknown;
          try {
            parsedJson = JSON.parse(ev.data);
          } catch {
            return;
          }

          const parsed = WsServerEventSchema.safeParse(parsedJson);
          if (!parsed.success) return;
          const msg = parsed.data;

          switch (msg.type) {
            case 'session.ready':
              setPhase('recording');
              isPausedRef.current = false;
              clearTimer();
              timerRef.current = window.setInterval(() => {
                if (!isPausedRef.current) {
                  setElapsedSeconds((prev) => prev + 1);
                }
              }, 1000);
              if (!settled) {
                settled = true;
                resolve(true);
              }
              break;
            case 'transcript.interim':
              setInterimText(msg.text);
              break;
            case 'transcript.final':
              setInterimText('');
              setSegments((prev) => [
                ...prev,
                {
                  id: msg.segmentId,
                  sequenceNum: msg.sequenceNum,
                  speakerKey: msg.speakerKey,
                  displayName: msg.displayName,
                  sourceChannel: msg.sourceChannel,
                  text: msg.text,
                  startMs: msg.startMs,
                  endMs: msg.endMs,
                },
              ]);
              break;
            case 'health.update':
              setHealth(msg);
              break;
            case 'highlight.saved':
              setHighlights((prev) => [
                ...prev,
                { id: msg.highlightId, timestampMs: msg.timestampMs, label: msg.label },
              ]);
              break;
            case 'error':
              setError(msg.message);
              if (!msg.recoverable) {
                void stop();
                if (!settled) {
                  settled = true;
                  resolve(false);
                }
              }
              break;
            default:
              break;
          }
        };

        ws.onerror = () => {
          setError('WebSocket connection to MeetScribe server failed.');
          void stop();
          if (!settled) {
            settled = true;
            resolve(false);
          }
        };
      });
    },
    [accessToken, clearTimer, serverUrl, stop],
  );

  const pause = useCallback(() => {
    isPausedRef.current = true;
    wsRef.current?.send(JSON.stringify({ type: 'session.pause' }));
    setPhase('paused');
  }, []);

  const resume = useCallback(() => {
    isPausedRef.current = false;
    wsRef.current?.send(JSON.stringify({ type: 'session.resume' }));
    setPhase('recording');
  }, []);

  const createHighlight = useCallback(
    (label: string, note?: string | null) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          type: 'highlight.create',
          timestampMs: elapsedSeconds * 1000,
          label: label.trim() || 'Important',
          ...(note?.trim() ? { note: note.trim() } : {}),
        }),
      );
    },
    [elapsedSeconds],
  );

  return {
    phase,
    error,
    segments,
    interimText,
    highlights,
    health,
    levels,
    elapsedSeconds,
    start,
    pause,
    resume,
    stop,
    createHighlight,
    resetToIdle: () => setPhase('idle'),
  };
}
