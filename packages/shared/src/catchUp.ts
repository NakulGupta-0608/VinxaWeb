import { z } from 'zod';
import { UuidSchema } from './contracts.js';

export const ClientRedactedSegmentSchema = z.object({
  id: UuidSchema,
  text: z.string(),
});
export type ClientRedactedSegment = z.infer<typeof ClientRedactedSegmentSchema>;

export const StopOrAnalyzeMeetingRequestSchema = z.object({
  redactedSegments: z.array(ClientRedactedSegmentSchema).optional(),
  piiRedactedOnDevice: z.boolean().optional(),
});
export type StopOrAnalyzeMeetingRequest = z.infer<typeof StopOrAnalyzeMeetingRequestSchema>;

export const CatchUpDecisionSchema = z.object({
  statement: z.string().min(1),
  status: z.enum(['confirmed', 'tentative']).default('confirmed'),
});
export type CatchUpDecision = z.infer<typeof CatchUpDecisionSchema>;

export const CatchUpActionItemSchema = z.object({
  task: z.string().min(1),
  owner: z.string().nullable().default(null),
  deadline: z.string().nullable().default(null),
});
export type CatchUpActionItem = z.infer<typeof CatchUpActionItemSchema>;

export const CatchUpSummarySchema = z.object({
  meetingOverview: z.string().min(1),
  importantPoints: z.array(z.string()).default([]),
  decisionsMade: z.array(CatchUpDecisionSchema).default([]),
  actionItems: z.array(CatchUpActionItemSchema).default([]),
  currentDiscussion: z.string().min(1),
  pendingQuestions: z.array(z.string()).default([]),
});
export type CatchUpSummary = z.infer<typeof CatchUpSummarySchema>;

export const CatchUpRequestSchema = z.object({
  previousCatchUp: CatchUpSummarySchema.optional(),
  sinceSequenceNum: z.number().int().nonnegative().optional(),
  redactedSegments: z.array(ClientRedactedSegmentSchema).optional(),
  piiRedactedOnDevice: z.boolean().optional(),
});
export type CatchUpRequest = z.infer<typeof CatchUpRequestSchema>;

export const CatchUpResponseSchema = z.object({
  meetingId: UuidSchema,
  generatedAt: z.string(),
  segmentsAnalyzedCount: z.number().int().nonnegative(),
  lastSequenceNum: z.number().int().nonnegative(),
  incremental: z.boolean(),
  isEmpty: z.boolean(),
  message: z.string().nullable(),
  summary: CatchUpSummarySchema,
});
export type CatchUpResponse = z.infer<typeof CatchUpResponseSchema>;
