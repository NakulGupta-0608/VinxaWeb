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
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-dialog-title"
      className="space-y-3 rounded-xl border border-indigo-500/40 bg-slate-900 p-3.5 shadow-xl"
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div>
          <h2 id="consent-dialog-title" className="text-xs font-semibold text-white">
            Recording Consent Required
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
            MeetScribe AI is about to capture{' '}
            <strong>
              {captureMode === 'mic_and_tab'
                ? 'your microphone and meeting tab audio'
                : 'your microphone audio'}
            </strong>{' '}
            for &ldquo;{meetingTitle}&rdquo; to generate live transcripts, Catch Me Up briefings,
            and summaries.
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-[11px] text-slate-300">
        <p className="font-medium text-slate-200">How Data Is Handled</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-400">
          <li>Audio is streamed to your configured STT provider for live transcription.</li>
          <li>
            On-device PII detection is{' '}
            <strong>{privacy.detectPiiLocally ? 'Enabled' : 'Disabled'}</strong>; redaction before
            Gemini AI is <strong>{privacy.redactBeforeExternalAi ? 'Enabled' : 'Disabled'}</strong>.
          </li>
          <li>Chrome/Edge permission prompts will appear next and are never bypassed.</li>
        </ul>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
        <p className="font-semibold text-amber-200">Participant Consent Notice</p>
        <p className="mt-1 text-amber-100/90">
          Accepting here applies only to you—it does <strong>not</strong> grant consent on behalf of
          other participants. Notify participants in chat or verbally before recording.
        </p>
        <button
          type="button"
          onClick={() => void handleCopyScript()}
          className="mt-2 inline-flex items-center gap-1 rounded border border-amber-400/40 bg-slate-950/70 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-slate-900"
        >
          {copiedScript ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copiedScript ? 'Copied Participant Notice' : 'Copy Chat Disclosure Message'}
        </button>
      </div>

      <label className="flex cursor-pointer items-start gap-2 text-[11px] text-slate-200">
        <input
          type="checkbox"
          checked={participantConfirmed}
          onChange={(e) => setParticipantConfirmed(e.target.checked)}
          className="mt-0.5 rounded border-slate-600"
        />
        <span>
          I confirm I consent to audio capture and will notify or obtain consent from meeting
          participants as required.
        </span>
      </label>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={onDecline}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
        >
          Decline
        </button>
        <button
          type="button"
          disabled={!participantConfirmed}
          onClick={() => onAccept(participantConfirmed)}
          className="flex-1 rounded-lg bg-indigo-600 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-45"
        >
          Accept &amp; Start Recording
        </button>
      </div>
    </div>
  );
}
