import { z } from 'zod';
import { MeetingStatusSchema, UuidSchema } from './contracts.js';
import {
  ActionItemDtoSchema,
  DecisionDtoSchema,
  HighlightDtoSchema,
  SourceChannelSchema,
} from './meetings.js';

export const AiDecisionEvidenceSchema = z.object({
  segmentId: z.string().min(1),
  quoteText: z.string().min(1),
});

export const AiDecisionSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  rationale: z.string().nullable().optional(),
  status: z.enum(['confirmed', 'tentative', 'revisited']).default('confirmed'),
  evidence: z.array(AiDecisionEvidenceSchema).default([]),
});

export const AiActionItemSchema = z.object({
  description: z.string().min(1),
  assigneeName: z.string().nullable().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  sourceSegmentId: z.string().nullable().optional(),
});

export const AiPromiseSchema = z.object({
  promisor: z.string().min(1),
  promisee: z.string().nullable().optional(),
  commitmentText: z.string().min(1),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  sourceSegmentId: z.string().nullable().optional(),
});

export const AiMeetingAnalysisSchema = z.object({
  overview: z.string().min(1),
  keyTopics: z.array(z.string()).default([]),
  decisions: z.array(AiDecisionSchema).default([]),
  actionItems: z.array(AiActionItemSchema).default([]),
  promises: z.array(AiPromiseSchema).default([]),
});

export type AiMeetingAnalysis = z.infer<typeof AiMeetingAnalysisSchema>;

export const StopMeetingResponseSchema = z.object({
  meetingId: UuidSchema,
  status: MeetingStatusSchema,
  durationSeconds: z.number().int().nonnegative().nullable(),
  summary: z.object({
    overview: z.string(),
    keyTopics: z.array(z.string()),
  }),
  decisionsCount: z.number().int().nonnegative(),
  actionItemsCount: z.number().int().nonnegative(),
  promisesCount: z.number().int().nonnegative(),
});

export type StopMeetingResponse = z.infer<typeof StopMeetingResponseSchema>;

export const UpdateActionItemRequestSchema = z
  .object({
    status: z.enum(['open', 'in_progress', 'done', 'cancelled']).optional(),
    assigneeName: z.string().trim().max(120).nullable().optional(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    priority: z.enum(['low', 'medium', 'high']).optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.assigneeName !== undefined ||
      v.dueDate !== undefined ||
      v.priority !== undefined,
    { message: 'At least one field must be provided to update an action item.' },
  );

export type UpdateActionItemRequest = z.infer<typeof UpdateActionItemRequestSchema>;

export const ShareLinkResponseSchema = z.object({
  shareEnabled: z.boolean(),
  shareUrl: z.string().url().nullable(),
  shareExpiresAt: z.string().nullable(),
});

export type ShareLinkResponse = z.infer<typeof ShareLinkResponseSchema>;

export const PublicParticipantDtoSchema = z.object({
  speakerKey: z.string(),
  displayName: z.string(),
  sourceChannel: SourceChannelSchema,
  speakingMs: z.number().int().nonnegative(),
});

export const PublicSegmentDtoSchema = z.object({
  id: UuidSchema,
  speakerKey: z.string(),
  displayName: z.string(),
  sourceChannel: SourceChannelSchema,
  sequenceNum: z.number().int().nonnegative(),
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});

export const PublicMeetingNotesDtoSchema = z.object({
  id: UuidSchema,
  title: z.string(),
  status: MeetingStatusSchema,
  languageCode: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  durationSeconds: z.number().int().nonnegative().nullable(),
  participants: z.array(PublicParticipantDtoSchema),
  segments: z.array(PublicSegmentDtoSchema),
  summary: z
    .object({
      overview: z.string(),
      keyTopics: z.array(z.string()),
      modelName: z.string(),
    })
    .nullable(),
  decisions: z.array(DecisionDtoSchema),
  actionItems: z.array(ActionItemDtoSchema),
  highlights: z.array(HighlightDtoSchema),
});

export type PublicMeetingNotesDto = z.infer<typeof PublicMeetingNotesDtoSchema>;
