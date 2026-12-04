import type { MeetingParticipantDto, TranscriptSegmentDto } from '@meetscribe/shared';

export interface TranscriptChunk {
  chunkIndex: number;
  startMs: number;
  endMs: number;
  speakerSummary: string;
  content: string;
}

export function chunkTranscriptSegments(
  segments: TranscriptSegmentDto[],
  participants: Pick<MeetingParticipantDto, 'speakerKey' | 'displayName'>[],
  options?: { maxChars?: number; overlapSegments?: number },
): TranscriptChunk[] {
  if (segments.length === 0) return [];

  const maxChars = options?.maxChars ?? 1400;
  const overlapSegments = Math.max(0, options?.overlapSegments ?? 1);
  const nameMap = new Map(participants.map((p) => [p.speakerKey, p.displayName]));

  const lines = segments.map((seg) => {
    const speaker = nameMap.get(seg.speakerKey) ?? seg.speakerKey;
    return {
      speaker,
      startMs: seg.startMs,
      endMs: seg.endMs,
      formatted: `[${speaker}]: ${seg.text.trim()}`,
    };
  });

  const chunks: TranscriptChunk[] = [];
  let i = 0;

  while (i < lines.length) {
    const bucket: typeof lines = [];
    let charCount = 0;
    let cursor = i;

    while (cursor < lines.length) {
      const line = lines[cursor]!;
      if (bucket.length > 0 && charCount + line.formatted.length + 1 > maxChars) {
        break;
      }
      bucket.push(line);
      charCount += line.formatted.length + 1;
      cursor += 1;
    }

    const first = bucket[0]!;
    const last = bucket[bucket.length - 1]!;
    const uniqueSpeakers = Array.from(new Set(bucket.map((b) => b.speaker)));

    chunks.push({
      chunkIndex: chunks.length,
      startMs: first.startMs,
      endMs: last.endMs,
      speakerSummary: uniqueSpeakers.join(', '),
      content: bucket.map((b) => b.formatted).join('\n'),
    });

    if (cursor >= lines.length) {
      break;
    }

    const stepBack = Math.min(overlapSegments, Math.max(0, bucket.length - 1));
    i = cursor - stepBack;
  }

  return chunks;
}
