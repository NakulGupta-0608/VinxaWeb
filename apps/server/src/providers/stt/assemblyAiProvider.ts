import WebSocket from 'ws';
import type {
  SpeechToTextProvider,
  SttLiveSession,
  SttStreamConfig,
  SttTranscriptEvent,
} from './types.js';

interface AssemblyAiTurnMessage {
  type?: string;
  turn_order?: number;
  transcript?: string;
  end_of_turn?: boolean;
  turn_is_formatted?: boolean;
  speaker_label?: string;
  words?: Array<{
    text?: string;
    start?: number;
    end?: number;
    confidence?: number;
  }>;
}

export function buildAssemblyAiUrl(config: SttStreamConfig, model: string): string {
  const params = new URLSearchParams({
    speech_model: model,
    sample_rate: String(config.sampleRate),
    format_turns: 'true',
  });

  if (config.enableDiarization) {
    params.set('speaker_labels', 'true');
  }

  return `wss://streaming.assemblyai.com/v3/ws?${params.toString()}`;
}

export function deinterleaveStereoPcm16(stereoBuffer: Buffer): {
  left: Buffer;
  right: Buffer;
} {
  const sampleFrames = Math.floor(stereoBuffer.length / 4);
  const left = Buffer.allocUnsafe(sampleFrames * 2);
  const right = Buffer.allocUnsafe(sampleFrames * 2);

  for (let i = 0; i < sampleFrames; i++) {
    const srcOffset = i * 4;
    const dstOffset = i * 2;
    left[dstOffset] = stereoBuffer[srcOffset] ?? 0;
    left[dstOffset + 1] = stereoBuffer[srcOffset + 1] ?? 0;
    right[dstOffset] = stereoBuffer[srcOffset + 2] ?? 0;
    right[dstOffset + 1] = stereoBuffer[srcOffset + 3] ?? 0;
  }

  return { left, right };
}

export function parseAssemblyAiMessage(
  rawJson: string,
  channelIndex: number,
  seenFormattedTurns: Set<number>,
): SttTranscriptEvent | null {
  let msg: AssemblyAiTurnMessage;
  try {
    msg = JSON.parse(rawJson) as AssemblyAiTurnMessage;
  } catch {
    return null;
  }

  if (msg.type !== 'Turn') {
    return null;
  }

  const words = msg.words ?? [];
  const rawTranscript = (msg.transcript ?? '').trim();
  const wordsFallback = words
    .map((w) => (w.text ?? '').trim())
    .filter(Boolean)
    .join(' ');
  const text = rawTranscript || wordsFallback;
  if (!text) {
    return null;
  }

  const sourceChannel = channelIndex === 1 ? 'tab' : 'mic';
  const startMs = Math.max(0, Math.round(words[0]?.start ?? 0));
  const lastWord = words[words.length - 1];
  const endMs = Math.max(startMs, Math.round(lastWord?.end ?? startMs));

  const confidences = words
    .map((w) => w.confidence)
    .filter((c): c is number => typeof c === 'number');
  const confidence =
    confidences.length > 0 ? confidences.reduce((a, b) => a + b, 0) / confidences.length : null;

  const speakerKey =
    sourceChannel === 'mic'
      ? 'you'
      : msg.speaker_label
        ? `speaker_${msg.speaker_label.toLowerCase()}`
        : 'speaker_0';

  if (msg.end_of_turn) {
    if (msg.turn_order !== undefined) {
      if (seenFormattedTurns.has(msg.turn_order)) {
        return null;
      }
      if (msg.turn_is_formatted !== false) {
        seenFormattedTurns.add(msg.turn_order);
      } else {
        return {
          type: 'interim',
          channelIndex,
          sourceChannel,
          speakerKey,
          text,
          startMs,
          endMs,
          confidence,
          detectedLanguage: null,
        };
      }
    }

    return {
      type: 'final',
      channelIndex,
      sourceChannel,
      speakerKey,
      text,
      startMs,
      endMs,
      confidence,
      detectedLanguage: null,
    };
  }

  return {
    type: 'interim',
    channelIndex,
    sourceChannel,
    speakerKey,
    text,
    startMs,
    endMs,
    confidence,
    detectedLanguage: null,
  };
}

export class AssemblyAIStreamingProvider implements SpeechToTextProvider {
  public readonly name = 'assemblyai' as const;

  constructor(
    private readonly apiKey: string,
    private readonly model = 'universal-streaming-multilingual',
  ) {}

  private openChannelSocket(
    url: string,
    channelIndex: number,
    onTranscript: (event: SttTranscriptEvent) => void,
    onError: (err: Error) => void,
    onClose?: (code: number, reason: string) => void,
  ): Promise<WebSocket> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url, {
        headers: {
          Authorization: this.apiKey,
        },
      });
      const seenTurns = new Set<number>();
      let settled = false;

      socket.once('open', () => {
        settled = true;
        resolve(socket);
      });

      socket.on('message', (data) => {
        const raw = typeof data === 'string' ? data : Buffer.from(data as Buffer).toString('utf8');
        const parsed = parseAssemblyAiMessage(raw, channelIndex, seenTurns);
        if (parsed) {
          onTranscript(parsed);
        }
      });

      socket.on('unexpected-response', (_req, res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += String(chunk);
        });
        res.on('end', () => {
          let detail = `AssemblyAI rejected WebSocket handshake (HTTP ${res.statusCode ?? 500}).`;
          if (res.statusCode === 401 || res.statusCode === 403) {
            detail = `AssemblyAI authentication failed (HTTP ${res.statusCode}): check ASSEMBLYAI_API_KEY in .env.`;
          } else if (body.trim()) {
            detail = `${detail} ${body.trim().slice(0, 200)}`;
          }

          const err = new Error(detail);
          if (!settled) {
            settled = true;
            reject(err);
            return;
          }
          onError(err);
        });
      });

      socket.on('error', (err) => {
        if (!settled) {
          settled = true;
          reject(err);
          return;
        }
        onError(err);
      });

      socket.on('close', (code, reasonBuf) => {
        const reason = reasonBuf.toString('utf8');
        if (!settled) {
          settled = true;
          reject(new Error(`AssemblyAI WebSocket closed before opening (${code}: ${reason})`));
          return;
        }
        onClose?.(code, reason);
      });
    });
  }

  public async createLiveSession(
    config: SttStreamConfig,
    callbacks: {
      onReady?: () => void;
      onTranscript: (event: SttTranscriptEvent) => void;
      onError: (err: Error) => void;
      onClose?: (code: number, reason: string) => void;
    },
  ): Promise<SttLiveSession> {
    const url = buildAssemblyAiUrl(config, this.model);
    const sockets: WebSocket[] = [];

    const micSocket = await this.openChannelSocket(
      url,
      0,
      callbacks.onTranscript,
      callbacks.onError,
      callbacks.onClose,
    );
    sockets.push(micSocket);

    let tabSocket: WebSocket | null = null;
    if (config.channels === 2) {
      tabSocket = await this.openChannelSocket(
        url,
        1,
        callbacks.onTranscript,
        callbacks.onError,
        callbacks.onClose,
      );
      sockets.push(tabSocket);
    }

    callbacks.onReady?.();

    return {
      sendAudio(pcmChunk: Buffer) {
        if (config.channels === 1) {
          if (micSocket.readyState === WebSocket.OPEN) {
            micSocket.send(pcmChunk);
          }
          return;
        }
        const { left, right } = deinterleaveStereoPcm16(pcmChunk);
        if (micSocket.readyState === WebSocket.OPEN) {
          micSocket.send(left);
        }
        if (tabSocket && tabSocket.readyState === WebSocket.OPEN) {
          tabSocket.send(right);
        }
      },
      keepAlive() {
        // AssemblyAI v3 does not require JSON KeepAlive pings
      },
      async close() {
        await Promise.all(
          sockets.map(
            (sock) =>
              new Promise<void>((resolve) => {
                if (sock.readyState === WebSocket.CLOSED) {
                  resolve();
                  return;
                }
                sock.once('close', () => resolve());
                if (sock.readyState === WebSocket.OPEN) {
                  sock.send(JSON.stringify({ type: 'Terminate' }));
                }
                setTimeout(() => {
                  if (sock.readyState !== WebSocket.CLOSED) {
                    sock.terminate();
                  }
                  resolve();
                }, 1500);
              }),
          ),
        );
      },
    };
  }
}
