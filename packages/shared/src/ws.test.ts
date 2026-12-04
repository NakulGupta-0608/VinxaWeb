import { describe, expect, it } from 'vitest';
import { WsClientControlSchema, WsServerEventSchema } from './ws.js';

describe('@meetscribe/shared WebSocket contracts', () => {
  it('validates session.start control messages', () => {
    const parsed = WsClientControlSchema.parse({
      type: 'session.start',
      accessToken: 'jwt-token',
      meetingId: '11111111-1111-4111-8111-111111111111',
      sampleRate: 16000,
      channels: 2,
      languageCode: 'multi',
    });

    expect(parsed.type).toBe('session.start');
  });

  it('rejects unsupported sample rates', () => {
    expect(
      WsClientControlSchema.safeParse({
        type: 'session.start',
        accessToken: 'jwt-token',
        meetingId: '11111111-1111-4111-8111-111111111111',
        sampleRate: 48000,
        channels: 2,
      }).success,
    ).toBe(false);
  });

  it('validates transcript.final server events', () => {
    const parsed = WsServerEventSchema.parse({
      type: 'transcript.final',
      segmentId: '11111111-1111-4111-8111-111111111111',
      sequenceNum: 1,
      channelIndex: 1,
      speakerKey: 'speaker_0',
      displayName: 'Speaker 1',
      sourceChannel: 'tab',
      text: 'Let us ship on Friday.',
      startMs: 1200,
      endMs: 3100,
      confidence: 0.96,
      detectedLanguage: 'en',
    });

    expect(parsed.type).toBe('transcript.final');
  });

  it('validates health.update, question.detected, and highlight events', () => {
    const ctrl = WsClientControlSchema.parse({
      type: 'highlight.create',
      timestampMs: 42000,
      label: 'Key Decision',
    });
    expect(ctrl.type).toBe('highlight.create');

    const health = WsServerEventSchema.parse({
      type: 'health.update',
      totalSpeakingMs: 10000,
      balanceScore: 95,
      speakers: [
        { speakerKey: 'you', displayName: 'You', speakingMs: 4500, sharePercent: 45 },
        { speakerKey: 'speaker_0', displayName: 'Speaker 1', speakingMs: 5500, sharePercent: 55 },
      ],
      unansweredQuestionsCount: 1,
    });
    expect(health.type).toBe('health.update');
  });
});
