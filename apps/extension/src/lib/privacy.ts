import {
  DEFAULT_PRIVACY_SETTINGS,
  detectAndRedactPii,
  isLocalPiiEngineAvailable,
  redactSegmentsLocally,
  type CatchUpSummary,
  type ClientRedactedSegment,
  type PiiCategory,
  type PrivacySettings,
} from '@meetscribe/shared';

export interface LocalPrivacyProcessResult<T extends { id: string; text: string }> {
  segments: T[];
  redactedPayload: ClientRedactedSegment[];
  piiRedactedOnDevice: boolean;
  counts: Record<PiiCategory, number>;
  totalMatches: number;
  engineAvailable: boolean;
}

export function processSegmentsOnDevice<T extends { id: string; text: string }>(
  segments: T[],
  privacy: PrivacySettings = DEFAULT_PRIVACY_SETTINGS,
  options: { simulateUnavailable?: boolean } = {},
): LocalPrivacyProcessResult<T> {
  if (!privacy.detectPiiLocally) {
    return {
      segments,
      redactedPayload: [],
      piiRedactedOnDevice: false,
      counts: { phone: 0, email: 0, address: 0, personal_id: 0, financial: 0 },
      totalMatches: 0,
      engineAvailable: isLocalPiiEngineAvailable(options.simulateUnavailable),
    };
  }

  const shouldRedact = privacy.redactBeforeExternalAi;
  const result = redactSegmentsLocally(segments, {
    redact: shouldRedact,
    simulateUnavailable: options.simulateUnavailable,
  });

  return {
    segments: result.segments,
    redactedPayload: shouldRedact ? result.segments.map((s) => ({ id: s.id, text: s.text })) : [],
    piiRedactedOnDevice: shouldRedact,
    counts: result.counts,
    totalMatches: result.totalMatches,
    engineAvailable: true,
  };
}

export function redactTextForDisplay(
  text: string,
  privacy: PrivacySettings,
  options: { simulateUnavailable?: boolean } = {},
): string {
  if (!privacy.detectPiiLocally || !privacy.redactInGeneratedSummaries) {
    return text;
  }
  return detectAndRedactPii(text, {
    redact: true,
    simulateUnavailable: options.simulateUnavailable,
  }).redactedText;
}

export function redactCatchUpSummaryForDisplay(
  summary: CatchUpSummary,
  privacy: PrivacySettings,
  options: { simulateUnavailable?: boolean } = {},
): CatchUpSummary {
  if (!privacy.detectPiiLocally || !privacy.redactInGeneratedSummaries) {
    return summary;
  }
  const clean = (val: string) => redactTextForDisplay(val, privacy, options);
  return {
    meetingOverview: clean(summary.meetingOverview),
    importantPoints: summary.importantPoints.map(clean),
    decisionsMade: summary.decisionsMade.map((d) => ({ ...d, statement: clean(d.statement) })),
    actionItems: summary.actionItems.map((a) => ({
      ...a,
      task: clean(a.task),
      owner: a.owner ? clean(a.owner) : null,
    })),
    currentDiscussion: clean(summary.currentDiscussion),
    pendingQuestions: summary.pendingQuestions.map(clean),
  };
}
