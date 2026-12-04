import { z } from 'zod';
import {
  CaptureModeSchema,
  MeetingStatusSchema,
  PaginationQuerySchema,
  SttProviderNameSchema,
  UuidSchema,
} from './contracts.js';

export const SourceChannelSchema = z.enum(['mic', 'tab']);
export type SourceChannel = z.infer<typeof SourceChannelSchema>;

export const MeetingProviderSchema = z.enum([
  'google_meet',
  'zoom',
  'microsoft_teams',
  'webex',
  'custom',
]);
export type MeetingProvider = z.infer<typeof MeetingProviderSchema>;

export const MeetingUrlSchema = z
  .string()
  .trim()
  .max(500, 'Meeting URL must be at most 500 characters.')
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'Meeting URL must be a valid http:// or https:// link.' },
  );

export function detectMeetingProvider(rawUrl: string | null | undefined): MeetingProvider {
  if (!rawUrl) return 'custom';
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    if (host === 'meet.google.com') return 'google_meet';
    if (host === 'zoom.us' || host.endsWith('.zoom.us') || host.endsWith('.zoom.com')) {
      return 'zoom';
    }
    if (
      host === 'teams.microsoft.com' ||
      host === 'teams.live.com' ||
      host.endsWith('.teams.microsoft.com')
    ) {
      return 'microsoft_teams';
    }
    if (host.endsWith('.webex.com') || host === 'webex.com') {
      return 'webex';
    }
    return 'custom';
  } catch {
    return 'custom';
  }
}

export function formatMeetingProviderLabel(provider: MeetingProvider): string {
  switch (provider) {
    case 'google_meet':
      return 'Google Meet';
    case 'zoom':
      return 'Zoom';
    case 'microsoft_teams':
      return 'Microsoft Teams';
    case 'webex':
      return 'Webex';
    default:
      return 'Meeting Link';
  }
}

export const MeetingSeriesDtoSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  name: z.string().min(1),
  description: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MeetingSeriesDto = z.infer<typeof MeetingSeriesDtoSchema>;

export const CreateMeetingSeriesRequestSchema = z.object({
  name: z.string().trim().min(1, 'Series name is required.').max(120),
  description: z.string().trim().max(500).optional(),
});
export type CreateMeetingSeriesRequest = z.infer<typeof CreateMeetingSeriesRequestSchema>;

export const ListMeetingSeriesResponseSchema = z.object({
  series: z.array(MeetingSeriesDtoSchema),
});
export type ListMeetingSeriesResponse = z.infer<typeof ListMeetingSeriesResponseSchema>;

export const MeetingDtoSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  seriesId: UuidSchema.nullable(),
  title: z.string().min(1),
  status: MeetingStatusSchema,
  languageCode: z.string().min(1),
  sttProvider: SttProviderNameSchema,
  aiProvider: z.string().nullable(),
  captureMode: CaptureModeSchema,
  meetingUrl: z.string().nullable().default(null),
  meetingProvider: MeetingProviderSchema.default('custom'),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  durationSeconds: z.number().int().nonnegative().nullable(),
  shareEnabled: z.boolean(),
  shareExpiresAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MeetingDto = z.infer<typeof MeetingDtoSchema>;

export const CreateMeetingRequestSchema = z.object({
  title: z.string().trim().min(1, 'Meeting title is required.').max(200),
  seriesId: UuidSchema.nullable().optional(),
  languageCode: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[a-zA-Z]{2,8}(-[a-zA-Z0-9]{2,8})*$/, 'Invalid language code.')
    .default('multi'),
  captureMode: CaptureModeSchema.default('mic_and_tab'),
  meetingUrl: MeetingUrlSchema.nullable().optional(),
  meetingProvider: MeetingProviderSchema.optional(),
});
export type CreateMeetingRequest = z.infer<typeof CreateMeetingRequestSchema>;

export const UpdateMeetingRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    seriesId: UuidSchema.nullable().optional(),
    meetingUrl: MeetingUrlSchema.nullable().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined || value.seriesId !== undefined || value.meetingUrl !== undefined,
    {
      message: 'At least one field (title, seriesId, or meetingUrl) must be provided.',
    },
  );
export type UpdateMeetingRequest = z.infer<typeof UpdateMeetingRequestSchema>;

export const RenameParticipantRequestSchema = z.object({
  displayName: z.string().trim().min(1, 'Speaker name cannot be empty.').max(80),
});
export type RenameParticipantRequest = z.infer<typeof RenameParticipantRequestSchema>;

export const CreateHighlightRequestSchema = z.object({
  timestampMs: z.number().int().nonnegative(),
  label: z.string().trim().min(1).max(60).default('Important'),
  note: z.string().trim().max(500).nullable().optional(),
  transcriptSegmentId: UuidSchema.nullable().optional(),
});
export type CreateHighlightRequest = z.infer<typeof CreateHighlightRequestSchema>;

export const UpdateQuestionStatusRequestSchema = z.object({
  status: z.enum(['unanswered', 'answered', 'deferred']),
  answeredSegmentId: UuidSchema.nullable().optional(),
});
export type UpdateQuestionStatusRequest = z.infer<typeof UpdateQuestionStatusRequestSchema>;

export const ListMeetingsQuerySchema = PaginationQuerySchema.extend({
  seriesId: UuidSchema.optional(),
  q: z.string().trim().max(120).optional(),
});
export type ListMeetingsQuery = z.infer<typeof ListMeetingsQuerySchema>;

export const ListMeetingsResponseSchema = z.object({
  meetings: z.array(MeetingDtoSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type ListMeetingsResponse = z.infer<typeof ListMeetingsResponseSchema>;

export const MeetingParticipantDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  speakerKey: z.string(),
  displayName: z.string(),
  sourceChannel: SourceChannelSchema,
  speakingMs: z.number().int().nonnegative(),
  wordCount: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type MeetingParticipantDto = z.infer<typeof MeetingParticipantDtoSchema>;

export const TranscriptSegmentDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  participantId: UuidSchema.nullable(),
  speakerKey: z.string(),
  sourceChannel: SourceChannelSchema,
  sequenceNum: z.number().int().nonnegative(),
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  confidence: z.number().nullable(),
  detectedLanguage: z.string().nullable(),
  createdAt: z.string(),
});
export type TranscriptSegmentDto = z.infer<typeof TranscriptSegmentDtoSchema>;

export const MeetingSummaryDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  overview: z.string(),
  keyTopics: z.array(z.string()),
  healthSnapshot: z.record(z.string(), z.unknown()),
  handoverSummary: z.string().nullable(),
  modelName: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MeetingSummaryDto = z.infer<typeof MeetingSummaryDtoSchema>;

export const DecisionEvidenceDtoSchema = z.object({
  id: UuidSchema,
  decisionId: UuidSchema,
  transcriptSegmentId: UuidSchema,
  quoteText: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});
export type DecisionEvidenceDto = z.infer<typeof DecisionEvidenceDtoSchema>;

export const DecisionDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  title: z.string(),
  description: z.string(),
  rationale: z.string().nullable(),
  status: z.enum(['confirmed', 'tentative', 'revisited']),
  evidence: z.array(DecisionEvidenceDtoSchema),
  createdAt: z.string(),
});
export type DecisionDto = z.infer<typeof DecisionDtoSchema>;

export const ActionItemDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  sourceSegmentId: UuidSchema.nullable(),
  assigneeName: z.string().nullable(),
  description: z.string(),
  dueDate: z.string().nullable(),
  priority: z.enum(['low', 'medium', 'high']),
  status: z.enum(['open', 'in_progress', 'done', 'cancelled']),
  externalProvider: z.enum(['jira', 'azure_devops']).nullable(),
  externalIssueKey: z.string().nullable(),
  externalIssueUrl: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ActionItemDto = z.infer<typeof ActionItemDtoSchema>;

export const HighlightDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  transcriptSegmentId: UuidSchema.nullable(),
  label: z.string(),
  note: z.string().nullable(),
  timestampMs: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type HighlightDto = z.infer<typeof HighlightDtoSchema>;

export const MeetingQuestionDtoSchema = z.object({
  id: UuidSchema,
  meetingId: UuidSchema,
  transcriptSegmentId: UuidSchema.nullable(),
  answeredSegmentId: UuidSchema.nullable(),
  askedBy: z.string(),
  questionText: z.string(),
  status: z.enum(['unanswered', 'answered', 'deferred']),
  createdAt: z.string(),
});
export type MeetingQuestionDto = z.infer<typeof MeetingQuestionDtoSchema>;

export const MeetingDetailDtoSchema = z.object({
  meeting: MeetingDtoSchema,
  participants: z.array(MeetingParticipantDtoSchema),
  segments: z.array(TranscriptSegmentDtoSchema),
  summary: MeetingSummaryDtoSchema.nullable(),
  decisions: z.array(DecisionDtoSchema),
  actionItems: z.array(ActionItemDtoSchema),
  highlights: z.array(HighlightDtoSchema),
  questions: z.array(MeetingQuestionDtoSchema),
  promises: z
    .array(
      z.object({
        id: UuidSchema,
        userId: UuidSchema,
        originMeetingId: UuidSchema,
        fulfilledMeetingId: UuidSchema.nullable(),
        sourceSegmentId: UuidSchema.nullable(),
        promisor: z.string(),
        promisee: z.string().nullable(),
        commitmentText: z.string(),
        dueDate: z.string().nullable(),
        status: z.enum(['open', 'fulfilled', 'overdue', 'cancelled']),
        createdAt: z.string(),
        updatedAt: z.string(),
      }),
    )
    .default([]),
});
export type MeetingDetailDto = z.infer<typeof MeetingDetailDtoSchema>;
