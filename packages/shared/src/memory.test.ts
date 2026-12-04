import { describe, expect, it } from 'vitest';
import { MemoryQueryRequestSchema, MemoryQueryResponseSchema } from './memory.js';

describe('@meetscribe/shared memory RAG schemas', () => {
  it('validates memory query requests with default topK', () => {
    const parsed = MemoryQueryRequestSchema.parse({
      question: 'What did we decide about Deepgram?',
    });
    expect(parsed.topK).toBe(6);
  });

  it('rejects overly short questions and validates cited responses', () => {
    expect(MemoryQueryRequestSchema.safeParse({ question: 'hi' }).success).toBe(false);

    const res = MemoryQueryResponseSchema.parse({
      answer: 'You chose Deepgram Nova-3.',
      citations: [
        {
          meetingId: '11111111-1111-4111-8111-111111111111',
          meetingTitle: 'Architecture Sync',
          startedAt: '2026-12-04T10:00:00.000Z',
          startMs: 12000,
          endMs: 18000,
          quote: 'Let us use Deepgram Nova-3.',
          similarity: 0.89,
        },
      ],
      searchedChunksCount: 4,
    });
    expect(res.citations).toHaveLength(1);
  });
});
