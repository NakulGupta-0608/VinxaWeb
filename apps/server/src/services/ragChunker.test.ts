import { describe, expect, it } from 'vitest';
import type { TranscriptSegmentDto } from '@meetscribe/shared';
import { chunkTranscriptSegments } from './ragChunker.js';

function makeSeg(
  seq: number,
  speakerKey: string,
  text: string,
  startMs: number,
): TranscriptSegmentDto {
  return {
    id: `00000000-0000-4000-8000-00000000000${seq}`,
    meetingId: '11111111-1111-4111-8111-111111111111',
    participantId: null,
    speakerKey,
    sourceChannel: speakerKey === 'you' ? 'mic' : 'tab',
    sequenceNum: seq,
    text,
    startMs,
    endMs: startMs + 2000,
    confidence: 0.95,
    detectedLanguage: 'en',
    createdAt: '2026-12-04T10:00:00.000Z',
  };
}

describe('ragChunker', () => {
  it('groups segments with speaker attribution and preserves overlap across chunks', () => {
    const segs = [
      makeSeg(1, 'you', 'A'.repeat(60), 0),
      makeSeg(2, 'speaker_0', 'B'.repeat(60), 2500),
      makeSeg(3, 'you', 'C'.repeat(60), 5000),
    ];

    const chunks = chunkTranscriptSegments(
      segs,
      [
        { speakerKey: 'you', displayName: 'You' },
        { speakerKey: 'speaker_0', displayName: 'Priya' },
      ],
      { maxChars: 145, overlapSegments: 1 },
    );

    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0]?.content).toContain('[You]:');
    expect(chunks[0]?.content).toContain('[Priya]:');
    expect(chunks[0]?.startMs).toBe(0);
    // Overlap means segment 2 appears in chunk 1 as well
    expect(chunks[1]?.content).toContain('[Priya]:');
  });

  it('returns empty array for empty transcripts', () => {
    expect(chunkTranscriptSegments([], [])).toEqual([]);
  });
});
