import { describe, expect, it } from 'vitest';
import {
  LocalPiiUnavailableError,
  detectAndRedactPii,
  mapSessionPhaseToRecordingState,
  redactSegmentsLocally,
} from './index.js';

describe('Recording state machine & on-device PII engine', () => {
  it('maps session lifecycle phases into canonical recording states cleanly', () => {
    expect(
      mapSessionPhaseToRecordingState({ phase: 'idle', consentPending: false, hasError: false }),
    ).toBe('IDLE');
    expect(
      mapSessionPhaseToRecordingState({ phase: 'idle', consentPending: true, hasError: false }),
    ).toBe('CONSENT_PENDING');
    expect(
      mapSessionPhaseToRecordingState({
        phase: 'recording',
        consentPending: false,
        hasError: false,
      }),
    ).toBe('RECORDING');
    expect(
      mapSessionPhaseToRecordingState({ phase: 'paused', consentPending: false, hasError: false }),
    ).toBe('PAUSED');
    expect(
      mapSessionPhaseToRecordingState({ phase: 'stopped', consentPending: false, hasError: false }),
    ).toBe('STOPPED');
    expect(
      mapSessionPhaseToRecordingState({ phase: 'stopped', consentPending: false, hasError: true }),
    ).toBe('ERROR');
  });

  it('detects phone, email, address, personal ID, and financial PII locally with placeholders', () => {
    const sample =
      'Call +1 (415) 555-0192 or email priya.nair@acme.com. Ship to 450 Market St, San Francisco, CA 94105. SSN 123-45-6789, IBAN DE89370400440532013000.';
    const res = detectAndRedactPii(sample, { redact: true });

    expect(res.totalMatches).toBe(5);
    expect(res.counts.phone).toBe(1);
    expect(res.counts.email).toBe(1);
    expect(res.counts.address).toBe(1);
    expect(res.counts.personal_id).toBe(1);
    expect(res.counts.financial).toBe(1);

    expect(res.redactedText).toContain('[PHONE NUMBER]');
    expect(res.redactedText).toContain('[EMAIL ADDRESS]');
    expect(res.redactedText).toContain('[PERSONAL ADDRESS]');
    expect(res.redactedText).toContain('[PERSONAL ID]');
    expect(res.redactedText).toContain('[FINANCIAL ACCOUNT]');

    expect(res.redactedText).not.toContain('priya.nair@acme.com');
    expect(res.redactedText).not.toContain('123-45-6789');
  });

  it('preserves ordinary meeting conversation without false-positive redactions', () => {
    const normal =
      'Speaker 2 noted that Q4 2026 sprint v1.2.3 latency dropped by 35% before 14:30. Call +1 415-555-0199.';
    const res = detectAndRedactPii(normal, { redact: true });

    expect(res.totalMatches).toBe(1);
    expect(res.counts.phone).toBe(1);
    expect(res.redactedText).toContain(
      'Q4 2026 sprint v1.2.3 latency dropped by 35% before 14:30.',
    );
    expect(res.redactedText).toContain('[PHONE NUMBER].');
  });

  it('fails closed cleanly when local PII processing is unavailable', () => {
    expect(() =>
      redactSegmentsLocally([{ id: 's1', text: 'Email a@b.com' }], {
        redact: true,
        simulateUnavailable: true,
      }),
    ).toThrow(LocalPiiUnavailableError);
  });
});
