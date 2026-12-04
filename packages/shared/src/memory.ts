import { z } from 'zod';
import { UuidSchema } from './contracts.js';

export const MemoryQueryRequestSchema = z.object({
  question: z.string().trim().min(3, 'Question must be at least 3 characters.').max(1000),
  topK: z.coerce.number().int().min(1).max(20).default(6),
  meetingId: UuidSchema.optional(),
});
export type MemoryQueryRequest = z.infer<typeof MemoryQueryRequestSchema>;

export const MemoryCitationSchema = z.object({
  meetingId: UuidSchema,
  meetingTitle: z.string(),
  startedAt: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  quote: z.string(),
  similarity: z.number().min(0).max(1),
});
export type MemoryCitation = z.infer<typeof MemoryCitationSchema>;

export const MemoryQueryResponseSchema = z.object({
  answer: z.string(),
  citations: z.array(MemoryCitationSchema),
  searchedChunksCount: z.number().int().nonnegative(),
});
export type MemoryQueryResponse = z.infer<typeof MemoryQueryResponseSchema>;

export const IndexMeetingMemoryResponseSchema = z.object({
  meetingId: UuidSchema,
  indexedChunksCount: z.number().int().nonnegative(),
});
export type IndexMeetingMemoryResponse = z.infer<typeof IndexMeetingMemoryResponseSchema>;
