import { useEffect, useState } from 'react';
import {
  DEFAULT_PRIVACY_SETTINGS,
  PrivacySettingsSchema,
  RecordingConsentRecordSchema,
  detectAndRedactPii,
  isLocalPiiEngineAvailable,
  redactSegmentsLocally,
  type CatchUpSummary,
  type ClientRedactedSegment,
  type PiiCategory,
  type PrivacySettings,
  type RecordingConsentRecord,
} from '@meetscribe/shared';

const PRIVACY_KEY = 'meetscribe_web_privacy_settings_v1';
const CONSENT_KEY = 'meetscribe_web_recording_consent_v1';

export function loadWebPrivacySettings(): PrivacySettings {
  try {
    const raw = localStorage.getItem(PRIVACY_KEY);
    if (!raw) return DEFAULT_PRIVACY_SETTINGS;
    const parsed = PrivacySettingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_PRIVACY_SETTINGS;
  } catch {
    return DEFAULT_PRIVACY_SETTINGS;
  }
}

export function saveWebPrivacySettings(settings: PrivacySettings): PrivacySettings {
  const validated = PrivacySettingsSchema.parse(settings);
  localStorage.setItem(PRIVACY_KEY, JSON.stringify(validated));
  return validated;
}

export function loadWebConsentRecord(): RecordingConsentRecord {
  try {
    const raw = sessionStorage.getItem(CONSENT_KEY);
    if (!raw) {
      return {
        granted: false,
        grantedAt: null,
        participantNoticeConfirmed: false,
        scope: null,
      };
    }
    const parsed = RecordingConsentRecordSchema.safeParse(JSON.parse(raw));
    return parsed.success
      ? parsed.data
      : { granted: false, grantedAt: null, participantNoticeConfirmed: false, scope: null };
  } catch {
    return { granted: false, grantedAt: null, participantNoticeConfirmed: false, scope: null };
  }
}

export function saveWebConsentRecord(record: RecordingConsentRecord): void {
  sessionStorage.setItem(CONSENT_KEY, JSON.stringify(record));
}

export function useWebPrivacySettings() {
  const [privacy, setPrivacy] = useState<PrivacySettings>(() => loadWebPrivacySettings());

  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === PRIVACY_KEY) {
        setPrivacy(loadWebPrivacySettings());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const updatePrivacy = (next: PrivacySettings) => {
    const saved = saveWebPrivacySettings(next);
    setPrivacy(saved);
  };

  return { privacy, updatePrivacy };
}

export function processWebSegmentsOnDevice<T extends { id: string; text: string }>(
  segments: T[],
  privacy: PrivacySettings,
  options: { simulateUnavailable?: boolean } = {},
): {
  redactedPayload: ClientRedactedSegment[];
  piiRedactedOnDevice: boolean;
  counts: Record<PiiCategory, number>;
  totalMatches: number;
  engineAvailable: boolean;
} {
  if (!privacy.detectPiiLocally) {
    return {
      redactedPayload: [],
      piiRedactedOnDevice: false,
      counts: { phone: 0, email: 0, address: 0, personal_id: 0, financial: 0 },
      totalMatches: 0,
      engineAvailable: isLocalPiiEngineAvailable(options.simulateUnavailable),
    };
  }

  const shouldRedact = privacy.redactBeforeExternalAi;
  const res = redactSegmentsLocally(segments, {
    redact: shouldRedact,
    simulateUnavailable: options.simulateUnavailable,
  });

  return {
    redactedPayload: shouldRedact ? res.segments.map((s) => ({ id: s.id, text: s.text })) : [],
    piiRedactedOnDevice: shouldRedact,
    counts: res.counts,
    totalMatches: res.totalMatches,
    engineAvailable: true,
  };
}

export function redactTextForWebDisplay(text: string, privacy: PrivacySettings): string {
  if (!privacy.detectPiiLocally || !privacy.redactInGeneratedSummaries) {
    return text;
  }
  return detectAndRedactPii(text, { redact: true }).redactedText;
}

export function redactCatchUpForWebDisplay(
  summary: CatchUpSummary,
  privacy: PrivacySettings,
): CatchUpSummary {
  if (!privacy.detectPiiLocally || !privacy.redactInGeneratedSummaries) {
    return summary;
  }
  const clean = (val: string) => redactTextForWebDisplay(val, privacy);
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
