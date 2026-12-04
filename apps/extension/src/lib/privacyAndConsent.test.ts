import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRIVACY_SETTINGS,
  LocalPiiUnavailableError,
  type CatchUpSummary,
} from '@meetscribe/shared';
import { processSegmentsOnDevice, redactCatchUpSummaryForDisplay } from './privacy';
import {
  EMPTY_CONSENT_RECORD,
  loadExtensionConsent,
  loadExtensionPrivacySettings,
  saveExtensionConsent,
  saveExtensionPrivacySettings,
} from './storage';

describe('Extension privacy controls & consent storage', () => {
  it('persists privacy settings and consent state and supports revocation', async () => {
    const savedConsent = await saveExtensionConsent({
      granted: true,
      grantedAt: '2026-12-04T10:00:00.000Z',
      participantNoticeConfirmed: true,
      scope: 'mic_and_tab',
    });
    expect(savedConsent.granted).toBe(true);
    expect((await loadExtensionConsent()).participantNoticeConfirmed).toBe(true);

    await saveExtensionConsent(EMPTY_CONSENT_RECORD);
    expect((await loadExtensionConsent()).granted).toBe(false);

    await saveExtensionPrivacySettings({
      detectPiiLocally: true,
      redactBeforeExternalAi: false,
      redactInGeneratedSummaries: true,
    });
    const loadedPrivacy = await loadExtensionPrivacySettings();
    expect(loadedPrivacy.redactBeforeExternalAi).toBe(false);
  });

  it('scrubs PII locally before external AI and inside displayed summaries when enabled', () => {
    const rawSegments = [
      { id: '11111111-1111-4111-8111-111111111111', text: 'Send invoice to alice@example.com' },
    ];
    const processed = processSegmentsOnDevice(rawSegments, DEFAULT_PRIVACY_SETTINGS);

    expect(processed.piiRedactedOnDevice).toBe(true);
    expect(processed.totalMatches).toBe(1);
    expect(processed.redactedPayload[0]?.text).toBe('Send invoice to [EMAIL ADDRESS]');

    const unredactedSetting = processSegmentsOnDevice(rawSegments, {
      ...DEFAULT_PRIVACY_SETTINGS,
      redactBeforeExternalAi: false,
    });
    expect(unredactedSetting.piiRedactedOnDevice).toBe(false);
    expect(unredactedSetting.redactedPayload).toHaveLength(0);

    const summary: CatchUpSummary = {
      meetingOverview: 'Contact alice@example.com or +1 415-555-0199.',
      importantPoints: ['Reviewed budget'],
      decisionsMade: [],
      actionItems: [],
      currentDiscussion: 'Confirming vendor contact.',
      pendingQuestions: [],
    };
    const masked = redactCatchUpSummaryForDisplay(summary, DEFAULT_PRIVACY_SETTINGS);
    expect(masked.meetingOverview).toContain('[EMAIL ADDRESS]');
    expect(masked.meetingOverview).toContain('[PHONE NUMBER]');
    expect(masked.meetingOverview).not.toContain('alice@example.com');

    expect(() =>
      processSegmentsOnDevice(rawSegments, DEFAULT_PRIVACY_SETTINGS, { simulateUnavailable: true }),
    ).toThrow(LocalPiiUnavailableError);
  });
});
