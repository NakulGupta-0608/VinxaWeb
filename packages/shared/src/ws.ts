import { z } from 'zod';
import { UuidSchema } from './contracts.js';
import { SourceChannelSchema } from './meetings.js';

export const WsSessionStartControlSchema = z.object({
  type: z.literal('session.start'),
  accessToken: z.string().min(1),
  meetingId: UuidSchema,
  sampleRate: z.literal(16000),
  channels: z.union([z.literal(1), z.literal(2)]),
  languageCode: z.string().min(2).max(20).default('multi'),
});

export const WsSessionPauseControlSchema = z.object({
  type: z.literal('session.pause'),
});

export const WsSessionResumeControlSchema = z.object({
  type: z.literal('session.resume'),
});

export const WsHighlightCreateControlSchema = z.object({
  type: z.literal('highlight.create'),
  timestampMs: z.number().int().nonnegative(),
  label: z.string().trim().min(1).max(60).default('Important'),
  note: z.string().trim().max(500).nullable().optional(),
  transcriptSegmentId: UuidSchema.nullable().optional(),
});

export const WsSessionStopControlSchema = z.object({
  type: z.literal('session.stop'),
});

export const WsClientControlSchema = z.discriminatedUnion('type', [
  WsSessionStartControlSchema,
  WsSessionPauseControlSchema,
  WsSessionResumeControlSchema,
  WsHighlightCreateControlSchema,
  WsSessionStopControlSchema,
]);

export type WsClientControl = z.infer<typeof WsClientControlSchema>;
export type WsSessionStartControl = z.infer<typeof WsSessionStartControlSchema>;

export const WsSpeakerHealthSchema = z.object({
  speakerKey: z.string(),
  displayName: z.string(),
  speakingMs: z.number().int().nonnegative(),
  sharePercent: z.number().min(0).max(100),
});

export const WsHealthUpdateEventSchema = z.object({
  type: z.literal('health.update'),
  totalSpeakingMs: z.number().int().nonnegative(),
  balanceScore: z.number().min(0).max(100),
  speakers: z.array(WsSpeakerHealthSchema),
  unansweredQuestionsCount: z.number().int().nonnegative(),
});

export const WsQuestionDetectedEventSchema = z.object({
  type: z.literal('question.detected'),
  questionId: UuidSchema,
  segmentId: UuidSchema,
  askedBy: z.string(),
  text: z.string(),
  status: z.enum(['unanswered', 'answered', 'deferred']),
});

export const WsHighlightSavedEventSchema = z.object({
  type: z.literal('highlight.saved'),
  highlightId: UuidSchema,
  transcriptSegmentId: UuidSchema.nullable().optional(),
  timestampMs: z.number().int().nonnegative(),
  label: z.string(),
  note: z.string().nullable().optional(),
});

export const WsSessionReadyEventSchema = z.object({
  type: z.literal('session.ready'),
  meetingId: UuidSchema,
  sttProvider: z.string(),
});

export const WsTranscriptInterimEventSchema = z.object({
  type: z.literal('transcript.interim'),
  channelIndex: z.number().int().min(0).max(1),
  speakerKey: z.string().min(1),
  displayName: z.string().min(1),
  sourceChannel: SourceChannelSchema,
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});

export const WsTranscriptFinalEventSchema = z.object({
  type: z.literal('transcript.final'),
  segmentId: UuidSchema,
  sequenceNum: z.number().int().nonnegative(),
  channelIndex: z.number().int().min(0).max(1),
  speakerKey: z.string().min(1),
  displayName: z.string().min(1),
  sourceChannel: SourceChannelSchema,
  text: z.string(),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
  confidence: z.number().min(0).max(1).nullable(),
  detectedLanguage: z.string().nullable().optional(),
});

export const WsSessionStoppedEventSchema = z.object({
  type: z.literal('session.stopped'),
  meetingId: UuidSchema,
  durationSeconds: z.number().int().nonnegative(),
});

export const WsErrorEventSchema = z.object({
  type: z.literal('error'),
  code: z.string(),
  message: z.string(),
  recoverable: z.boolean(),
});

export const WsServerEventSchema = z.discriminatedUnion('type', [
  WsSessionReadyEventSchema,
  WsTranscriptInterimEventSchema,
  WsTranscriptFinalEventSchema,
  WsHealthUpdateEventSchema,
  WsQuestionDetectedEventSchema,
  WsHighlightSavedEventSchema,
  WsSessionStoppedEventSchema,
  WsErrorEventSchema,
]);

export type WsServerEvent = z.infer<typeof WsServerEventSchema>;
export type WsHealthUpdateEvent = z.infer<typeof WsHealthUpdateEventSchema>;
export type WsQuestionDetectedEvent = z.infer<typeof WsQuestionDetectedEventSchema>;
export type WsHighlightSavedEvent = z.infer<typeof WsHighlightSavedEventSchema>;
export type WsTranscriptInterimEvent = z.infer<typeof WsTranscriptInterimEventSchema>;
export type WsTranscriptFinalEvent = z.infer<typeof WsTranscriptFinalEventSchema>;
