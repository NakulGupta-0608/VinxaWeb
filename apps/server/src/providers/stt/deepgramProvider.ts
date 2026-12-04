import WebSocket from 'ws';
import type {
  SpeechToTextProvider,
  SttLiveSession,
  SttStreamConfig,
  SttTranscriptEvent,
} from './types.js';

interface DeepgramWord {
  word?: string;
  punctuated_word?: string;
  start?: number;
  end?: number;
  confidence?: number;
  speaker?: number;
}

interface DeepgramResultsPayload {
  type?: string;
  is_final?: boolean;
  channel_index?: number[];
  start?: number;
  duration?: number;
  channel?: {
    detected_language?: string;
    alternatives?: Array<{
      transcript?: string;
      confidence?: number;
      languages?: string[];
      words?: DeepgramWord[];
    }>;
  };
}

export function buildDeepgramUrl(config: SttStreamConfig, model: string): string {
  const params = new URLSearchParams({
    model,
    encoding: 'linear16',
    sample_rate: String(config.sampleRate),
    channels: String(config.channels),
    interim_results: 'true',
    smart_format: 'true',
    punctuate: 'true',
    vad_events: 'true',
    utterance_end_ms: '1000',
    language: config.language,
  });

  if (config.channels === 2) {
    params.set('multichannel', 'true');
  }
  if (config.enableDiarization) {
    params.set('diarize', 'true');
  }

  return `wss://api.deepgram.com/v1/listen?${params.toString()}`;
}

export function parseDeepgramResults(rawJson: string): SttTranscriptEvent[] {
  let payload: DeepgramResultsPayload;
  try {
    payload = JSON.parse(rawJson) as DeepgramResultsPayload;
  } catch {
    return [];
  }

  if (payload.type !== 'Results') {
    return [];
  }

  const channelIndex = payload.channel_index?.[0] ?? 0;
  const sourceChannel = channelIndex === 1 ? 'tab' : 'mic';
  const alt = payload.channel?.alternatives?.[0];
  if (!alt) {
    return [];
  }

  const fullText = (alt.transcript ?? '').trim();
  if (!fullText) {
    return [];
  }

  const startMs = Math.max(0, Math.round((payload.start ?? 0) * 1000));
  const endMs = Math.max(
    startMs,
    Math.round(((payload.start ?? 0) + (payload.duration ?? 0)) * 1000),
  );
  const detectedLanguage = payload.channel?.detected_language ?? alt.languages?.[0] ?? null;

  if (!payload.is_final) {
    const firstSpeaker = alt.words?.[0]?.speaker;
    const speakerKey =
      sourceChannel === 'mic'
        ? 'you'
        : firstSpeaker !== undefined
          ? `speaker_${firstSpeaker}`
          : 'speaker_0';

    return [
      {
        type: 'interim',
        channelIndex,
        sourceChannel,
        speakerKey,
        text: fullText,
        startMs,
        endMs,
        confidence: alt.confidence ?? null,
        detectedLanguage,
      },
    ];
  }

  // On finalized tab segments, split contiguous speaker turns if diarization reports multiple speakers
  const words = alt.words ?? [];
  if (sourceChannel === 'tab' && words.length > 0 && words.some((w) => w.speaker !== undefined)) {
    const groups: Array<{
      speaker: number;
      tokens: string[];
      startMs: number;
      endMs: number;
      confidences: number[];
    }> = [];

    for (const word of words) {
      const speaker = word.speaker ?? 0;
      const token = (word.punctuated_word ?? word.word ?? '').trim();
      if (!token) continue;
      const wStart = Math.max(0, Math.round((word.start ?? 0) * 1000));
      const wEnd = Math.max(wStart, Math.round((word.end ?? word.start ?? 0) * 1000));

      const current = groups[groups.length - 1];
      if (!current || current.speaker !== speaker) {
        groups.push({
          speaker,
          tokens: [token],
          startMs: wStart,
          endMs: wEnd,
          confidences: word.confidence !== undefined ? [word.confidence] : [],
        });
      } else {
        current.tokens.push(token);
        current.endMs = Math.max(current.endMs, wEnd);
        if (word.confidence !== undefined) {
          current.confidences.push(word.confidence);
        }
      }
    }

    if (groups.length > 0) {
      return groups.map((g) => ({
        type: 'final' as const,
        channelIndex,
        sourceChannel,
        speakerKey: `speaker_${g.speaker}`,
        text: g.tokens.join(' '),
        startMs: g.startMs,
        endMs: g.endMs,
        confidence:
          g.confidences.length > 0
            ? g.confidences.reduce((a, b) => a + b, 0) / g.confidences.length
            : (alt.confidence ?? null),
        detectedLanguage,
      }));
    }
  }

  const fallbackSpeakerKey =
    sourceChannel === 'mic'
      ? 'you'
      : words[0]?.speaker !== undefined
        ? `speaker_${words[0].speaker}`
        : 'speaker_0';

  return [
    {
      type: 'final',
      channelIndex,
      sourceChannel,
      speakerKey: fallbackSpeakerKey,
      text: fullText,
      startMs,
      endMs,
      confidence: alt.confidence ?? null,
      detectedLanguage,
    },
  ];
}

export class DeepgramStreamingProvider implements SpeechToTextProvider {
  public readonly name = 'deepgram' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model = 'nova-3',
  ) {}

  public createLiveSession(
    config: SttStreamConfig,
    callbacks: {
      onReady?: () => void;
      onTranscript: (event: SttTranscriptEvent) => void;
      onError: (err: Error) => void;
      onClose?: (code: number, reason: string) => void;
    },
  ): Promise<SttLiveSession> {
    const url = buildDeepgramUrl(config, this.model);

    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url, {
        headers: {
          Authorization: `Token ${this.apiKey}`,
        },
      });

      let settled = false;
      let closed = false;

      const keepAliveTimer = setInterval(() => {
        if (!closed && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'KeepAlive' }));
        }
      }, 8000);

      socket.once('open', () => {
        settled = true;
        callbacks.onReady?.();
        resolve({
          sendAudio(pcmChunk: Buffer) {
            if (!closed && socket.readyState === WebSocket.OPEN) {
              socket.send(pcmChunk);
            }
          },
          keepAlive() {
            if (!closed && socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: 'KeepAlive' }));
            }
          },
          close() {
            return new Promise<void>((resolveClose) => {
              clearInterval(keepAliveTimer);
              if (closed || socket.readyState === WebSocket.CLOSED) {
                closed = true;
                resolveClose();
                return;
              }
              closed = true;
              socket.once('close', () => resolveClose());
              if (socket.readyState === WebSocket.OPEN) {
                socket.send(JSON.stringify({ type: 'CloseStream' }));
              }
              setTimeout(() => {
                if (socket.readyState !== WebSocket.CLOSED) {
                  socket.terminate();
                }
                resolveClose();
              }, 1500);
            });
          },
        });
      });

      socket.on('message', (data) => {
        const text = typeof data === 'string' ? data : Buffer.from(data as Buffer).toString('utf8');
        const events = parseDeepgramResults(text);
        for (const event of events) {
          callbacks.onTranscript(event);
        }
      });

      socket.on('unexpected-response', (_req, res) => {
        clearInterval(keepAliveTimer);
        closed = true;
        let body = '';
        res.on('data', (chunk) => {
          body += String(chunk);
        });
        res.on('end', () => {
          let detail = `Deepgram rejected WebSocket handshake (HTTP ${res.statusCode ?? 500}).`;
          if (res.statusCode === 401 || res.statusCode === 403) {
            detail = `Deepgram authentication failed (HTTP ${res.statusCode}): check DEEPGRAM_API_KEY in .env.`;
          } else if (body.trim()) {
            detail = `${detail} ${body.trim().slice(0, 200)}`;
          }

          const err = new Error(detail);
          if (!settled) {
            settled = true;
            reject(err);
            return;
          }
          callbacks.onError(err);
        });
      });

      socket.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearInterval(keepAliveTimer);
          reject(err);
          return;
        }
        callbacks.onError(err);
      });

      socket.on('close', (code, reasonBuf) => {
        clearInterval(keepAliveTimer);
        closed = true;
        const reason = reasonBuf.toString('utf8');
        if (!settled) {
          settled = true;
          reject(new Error(`Deepgram WebSocket closed before opening (${code}: ${reason})`));
          return;
        }
        callbacks.onClose?.(code, reason);
      });
    });
  }
}
