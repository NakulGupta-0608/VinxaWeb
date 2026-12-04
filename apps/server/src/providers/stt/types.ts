import type { SourceChannel } from '@meetscribe/shared';

export interface SttStreamConfig {
  meetingId: string;
  sampleRate: 16000;
  channels: 1 | 2;
  language: string;
  enableDiarization: boolean;
}

export interface SttTranscriptEvent {
  type: 'interim' | 'final';
  channelIndex: number;
  sourceChannel: SourceChannel;
  speakerKey: string;
  text: string;
  startMs: number;
  endMs: number;
  confidence: number | null;
  detectedLanguage?: string | null;
}

export interface SttLiveSession {
  sendAudio(pcmChunk: Buffer): void;
  keepAlive(): void;
  close(): Promise<void>;
}

export interface SpeechToTextProvider {
  readonly name: 'deepgram' | 'assemblyai';
  createLiveSession(
    config: SttStreamConfig,
    callbacks: {
      onReady?: () => void;
      onTranscript: (event: SttTranscriptEvent) => void;
      onError: (err: Error) => void;
      onClose?: (code: number, reason: string) => void;
    },
  ): Promise<SttLiveSession>;
}

/**
 * Optional offline batch transcription contract (e.g., local Whisper).
 * Intentionally separate from SpeechToTextProvider because batch/chunked
 * Whisper is not a native sub-2s streaming substitute.
 */
export interface BatchTranscriptionProvider {
  readonly name: string;
  transcribeFile(
    audioBuffer: Buffer,
    mimeType: string,
    language?: string,
  ): Promise<SttTranscriptEvent[]>;
}
