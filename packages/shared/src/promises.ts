import { z } from 'zod';
import { PaginationQuerySchema, UuidSchema } from './contracts.js';
import { ActionItemDtoSchema, MeetingQuestionDtoSchema } from './meetings.js';

export const PromiseStatusSchema = z.enum(['open', 'fulfilled', 'overdue', 'cancelled']);
export type PromiseStatus = z.infer<typeof PromiseStatusSchema>;

export const PromiseDtoSchema = z.object({
  id: UuidSchema,
  userId: UuidSchema,
  originMeetingId: UuidSchema,
  originMeetingTitle: z.string().nullable().optional(),
  fulfilledMeetingId: UuidSchema.nullable(),
  sourceSegmentId: UuidSchema.nullable(),
  promisor: z.string(),
  promisee: z.string().nullable(),
  commitmentText: z.string(),
  dueDate: z.string().nullable(),
  status: PromiseStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PromiseDto = z.infer<typeof PromiseDtoSchema>;

export const ListPromisesQuerySchema = PaginationQuerySchema.extend({
  status: PromiseStatusSchema.optional(),
  originMeetingId: UuidSchema.optional(),
});
export type ListPromisesQuery = z.infer<typeof ListPromisesQuerySchema>;

export const ListPromisesResponseSchema = z.object({
  promises: z.array(PromiseDtoSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type ListPromisesResponse = z.infer<typeof ListPromisesResponseSchema>;

export const UpdatePromiseRequestSchema = z
  .object({
    status: PromiseStatusSchema.optional(),
    fulfilledMeetingId: UuidSchema.nullable().optional(),
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
  })
  .refine(
    (v) => v.status !== undefined || v.fulfilledMeetingId !== undefined || v.dueDate !== undefined,
    { message: 'At least one field must be provided to update a promise.' },
  );
export type UpdatePromiseRequest = z.infer<typeof UpdatePromiseRequestSchema>;

export const HandoverContextQuerySchema = z.object({
  seriesId: UuidSchema.optional(),
});
export type HandoverContextQuery = z.infer<typeof HandoverContextQuerySchema>;

export const HandoverActionItemSchema = ActionItemDtoSchema.extend({
  meetingTitle: z.string(),
});

export const HandoverQuestionSchema = MeetingQuestionDtoSchema.extend({
  meetingTitle: z.string(),
});

export const HandoverContextResponseSchema = z.object({
  seriesId: UuidSchema.nullable(),
  seriesName: z.string().nullable(),
  previousMeeting: z
    .object({
      id: UuidSchema,
      title: z.string(),
      startedAt: z.string(),
      summaryOverview: z.string().nullable(),
    })
    .nullable(),
  openPromises: z.array(PromiseDtoSchema),
  openActionItems: z.array(HandoverActionItemSchema),
  unresolvedQuestions: z.array(HandoverQuestionSchema),
  handoverBrief: z.string().nullable(),
});
export type HandoverContextResponse = z.infer<typeof HandoverContextResponseSchema>;
