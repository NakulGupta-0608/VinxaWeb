import { z } from 'zod';

export const UuidSchema = z.string().uuid();
export const IsoTimestampSchema = z.string().datetime({ offset: true });

export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const MeetingStatusSchema = z.enum(['recording', 'processing', 'completed', 'failed']);
export type MeetingStatus = z.infer<typeof MeetingStatusSchema>;

export const CaptureModeSchema = z.enum(['mic_only', 'mic_and_tab']);
export type CaptureMode = z.infer<typeof CaptureModeSchema>;

export const SttProviderNameSchema = z.enum(['deepgram', 'assemblyai']);
export type SttProviderName = z.infer<typeof SttProviderNameSchema>;

export const AiProviderNameSchema = z.literal('gemini');
export type AiProviderName = z.infer<typeof AiProviderNameSchema>;

export const ErrorCodeSchema = z.enum([
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'PROVIDER_UNCONFIGURED',
  'UPSTREAM_ERROR',
  'INTERNAL_ERROR',
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorDetailSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export const ApiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.array(ApiErrorDetailSchema).optional(),
    requestId: z.string(),
  }),
});

export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export const ProviderStatusSchema = z.enum(['configured', 'unconfigured']);
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('meetscribe-server'),
  environment: z.enum(['development', 'test', 'production']),
  timestamp: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  providers: z.object({
    stt: z.object({
      selected: SttProviderNameSchema,
      status: ProviderStatusSchema,
    }),
    ai: z.object({
      selected: AiProviderNameSchema,
      status: ProviderStatusSchema,
    }),
    db: z.object({
      selected: z.literal('supabase'),
      status: ProviderStatusSchema,
    }),
  }),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const SUPPORTED_LANGUAGES = [
  { code: 'multi', label: 'Multilingual Auto (Nova-3 · 55 Languages)' },
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'hi', label: 'Hindi' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'nl', label: 'Dutch' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese (Mandarin)' },
  { code: 'ar', label: 'Arabic' },
  { code: 'ru', label: 'Russian' },
] as const;
