import { z } from 'zod';

export const RecordingLifecycleStateSchema = z.enum([
  'IDLE',
  'CONSENT_PENDING',
  'RECORDING',
  'PAUSED',
  'STOPPED',
  'ERROR',
]);
export type RecordingLifecycleState = z.infer<typeof RecordingLifecycleStateSchema>;

export const RecordingConsentRecordSchema = z.object({
  granted: z.boolean(),
  grantedAt: z.string().nullable(),
  participantNoticeConfirmed: z.boolean(),
  scope: z.enum(['mic_only', 'mic_and_tab']).nullable(),
});
export type RecordingConsentRecord = z.infer<typeof RecordingConsentRecordSchema>;

export const PrivacySettingsSchema = z.object({
  detectPiiLocally: z.boolean().default(true),
  redactBeforeExternalAi: z.boolean().default(true),
  redactInGeneratedSummaries: z.boolean().default(true),
});
export type PrivacySettings = z.infer<typeof PrivacySettingsSchema>;

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = {
  detectPiiLocally: true,
  redactBeforeExternalAi: true,
  redactInGeneratedSummaries: true,
};

export const PARTICIPANT_CONSENT_SCRIPT =
  'Hi everyone — I am turning on MeetScribe AI to take meeting notes and action items. Please let me know if anyone prefers not to be recorded.';

export function mapSessionPhaseToRecordingState(params: {
  phase: 'idle' | 'connecting' | 'recording' | 'paused' | 'stopping' | 'stopped';
  consentPending: boolean;
  hasError: boolean;
}): RecordingLifecycleState {
  if (params.consentPending) return 'CONSENT_PENDING';
  if (params.phase === 'recording' || params.phase === 'connecting') return 'RECORDING';
  if (params.phase === 'paused') return 'PAUSED';
  if (params.hasError && (params.phase === 'idle' || params.phase === 'stopped')) return 'ERROR';
  if (params.phase === 'stopped' || params.phase === 'stopping') return 'STOPPED';
  return 'IDLE';
}
