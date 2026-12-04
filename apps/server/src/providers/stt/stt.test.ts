import { describe, expect, it } from 'vitest';
import {
  buildAssemblyAiUrl,
  deinterleaveStereoPcm16,
  parseAssemblyAiMessage,
} from './assemblyAiProvider.js';
import { buildDeepgramUrl, parseDeepgramResults } from './deepgramProvider.js';

describe('STT provider protocol helpers', () => {
  it('builds Deepgram Nova-3 multichannel diarized URLs cleanly', () => {
    const url = buildDeepgramUrl(
      {
        meetingId: '11111111-1111-4111-8111-111111111111',
        sampleRate: 16000,
        channels: 2,
        language: 'multi',
        enableDiarization: true,
      },
      'nova-3',
    );

    expect(url).toContain('model=nova-3');
    expect(url).toContain('channels=2');
    expect(url).toContain('multichannel=true');
    expect(url).toContain('diarize=true');
    expect(url).toContain('language=multi');
  });

  it('attributes mic channel 0 to you and splits diarized tab speakers', () => {
    const micResult = JSON.stringify({
      type: 'Results',
      is_final: true,
      channel_index: [0, 2],
      start: 1.5,
      duration: 2.0,
      channel: {
        alternatives: [{ transcript: 'Hello everyone', confidence: 0.98 }],
      },
    });

    const micEvents = parseDeepgramResults(micResult);
    expect(micEvents).toHaveLength(1);
    expect(micEvents[0]?.speakerKey).toBe('you');
    expect(micEvents[0]?.sourceChannel).toBe('mic');
    expect(micEvents[0]?.startMs).toBe(1500);
    expect(micEvents[0]?.endMs).toBe(3500);

    const tabResult = JSON.stringify({
      type: 'Results',
      is_final: true,
      channel_index: [1, 2],
      start: 4.0,
      duration: 3.0,
      channel: {
        detected_language: 'en',
        alternatives: [
          {
            transcript: 'Sounds good. Yes agreed.',
            confidence: 0.94,
            words: [
              { punctuated_word: 'Sounds', start: 4.0, end: 4.3, speaker: 0, confidence: 0.95 },
              { punctuated_word: 'good.', start: 4.3, end: 4.8, speaker: 0, confidence: 0.96 },
              { punctuated_word: 'Yes', start: 5.2, end: 5.5, speaker: 1, confidence: 0.92 },
              { punctuated_word: 'agreed.', start: 5.5, end: 6.1, speaker: 1, confidence: 0.93 },
            ],
          },
        ],
      },
    });

    const tabEvents = parseDeepgramResults(tabResult);
    expect(tabEvents).toHaveLength(2);
    expect(tabEvents[0]).toMatchObject({
      speakerKey: 'speaker_0',
      sourceChannel: 'tab',
      text: 'Sounds good.',
    });
    expect(tabEvents[1]).toMatchObject({
      speakerKey: 'speaker_1',
      sourceChannel: 'tab',
      text: 'Yes agreed.',
    });
  });

  it('deinterleaves stereo linear16 PCM frames into mic and tab mono buffers', () => {
    const stereo = Buffer.alloc(8);
    stereo.writeInt16LE(100, 0);
    stereo.writeInt16LE(-200, 2);
    stereo.writeInt16LE(300, 4);
    stereo.writeInt16LE(-400, 6);

    const { left, right } = deinterleaveStereoPcm16(stereo);
    expect(left.readInt16LE(0)).toBe(100);
    expect(left.readInt16LE(2)).toBe(300);
    expect(right.readInt16LE(0)).toBe(-200);
    expect(right.readInt16LE(2)).toBe(-400);
  });

  it('builds AssemblyAI v3 URL and parses formatted turns without duplicates', () => {
    const url = buildAssemblyAiUrl(
      {
        meetingId: '11111111-1111-4111-8111-111111111111',
        sampleRate: 16000,
        channels: 2,
        language: 'en-US',
        enableDiarization: true,
      },
      'assemblyai-stt-3-7-realtime',
    );
    expect(url).toContain('speech_model=assemblyai-stt-3-7-realtime');
    expect(url).toContain('format_turns=true');
    expect(url).toContain('speaker_labels=true');

    const seen = new Set<number>();
    const rawTurn = JSON.stringify({
      type: 'Turn',
      turn_order: 3,
      transcript: 'Deploy on Monday.',
      end_of_turn: true,
      turn_is_formatted: true,
      speaker_label: 'B',
      words: [{ text: 'Deploy', start: 500, end: 900, confidence: 0.91 }],
    });

    const first = parseAssemblyAiMessage(rawTurn, 1, seen);
    const duplicate = parseAssemblyAiMessage(rawTurn, 1, seen);
    expect(first?.type).toBe('final');
    expect(first?.speakerKey).toBe('speaker_b');
    expect(duplicate).toBeNull();
  });
});
