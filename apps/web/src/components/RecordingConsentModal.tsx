import { useState } from 'react';
import { Check, Copy, ShieldAlert } from 'lucide-react';
import {
  PARTICIPANT_CONSENT_SCRIPT,
  type CaptureMode,
  type PrivacySettings,
} from '@meetscribe/shared';

interface RecordingConsentModalProps {
  meetingTitle: string;
  captureMode: CaptureMode;
  privacy: PrivacySettings;
  onAccept: (participantNoticeConfirmed: boolean) => void;
  onDecline: () => void;
}

export function RecordingConsentModal({
  meetingTitle,
  captureMode,
  privacy,
  onAccept,
  onDecline,
}: RecordingConsentModalProps) {
  const [participantConfirmed, setParticipantConfirmed] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(PARTICIPANT_CONSENT_SCRIPT);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // Clipboard may be unavailable
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="web-consent-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-lg space-y-4 rounded-2xl border border-indigo-500/40 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <div>
            <h2 id="web-consent-title" className="text-base font-semibold text-white">
              Recording Consent Required
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              MeetScribe AI will capture{' '}
              <strong>
                {captureMode === 'mic_and_tab'
                  ? 'your microphone and shared meeting tab audio'
                  : 'your microphone audio'}
              </strong>{' '}
              for &ldquo;{meetingTitle}&rdquo; to produce live transcripts, Catch Me Up updates, and
              summaries.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs text-slate-300">
          <p className="font-semibold text-slate-200">Data &amp; Privacy Disclosure</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-400">
            <li>Live audio is transmitted to the configured STT provider for transcription.</li>
            <li>
              On-device PII detection is{' '}
              <strong>{privacy.detectPiiLocally ? 'Enabled' : 'Disabled'}</strong>; redaction before
              Gemini AI is{' '}
              <strong>{privacy.redactBeforeExternalAi ? 'Enabled' : 'Disabled'}</strong>.
            </li>
            <li>
              Chrome/Edge hardware &amp; tab permission prompts will follow and are never bypassed.
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-100">
          <p className="font-semibold text-amber-200">Participant Consent Notice</p>
          <p className="mt-1 leading-relaxed text-amber-100/90">
            Your consent applies only to you and does <strong>not</strong> represent consent from
            every participant in the meeting. Please announce recording verbally or in meeting chat.
          </p>
          <button
            type="button"
            onClick={() => void handleCopyScript()}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-slate-950/70 px-3 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-slate-900"
          >
            {copiedScript ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedScript ? 'Copied Disclosure Script' : 'Copy Participant Disclosure Message'}
          </button>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-200">
          <input
            type="checkbox"
            checked={participantConfirmed}
            onChange={(e) => setParticipantConfirmed(e.target.checked)}
            className="mt-0.5 rounded border-slate-600"
          />
          <span>
            I consent to recording and confirm I will obtain or notify participants of recording
            consent as required.
          </span>
        </label>

        <div className="flex justify-end gap-3 pt-1">
          <button
            type="button"
            onClick={onDecline}
            className="rounded-lg border border-slate-700 bg-slate-950 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Decline
          </button>
          <button
            type="button"
            disabled={!participantConfirmed}
            onClick={() => onAccept(participantConfirmed)}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Accept &amp; Start Recording
          </button>
        </div>
      </div>
    </div>
  );
}
