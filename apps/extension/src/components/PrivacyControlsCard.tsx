import { ShieldCheck } from 'lucide-react';
import type { PrivacySettings } from '@meetscribe/shared';

interface PrivacyControlsCardProps {
  privacy: PrivacySettings;
  onChange: (next: PrivacySettings) => void;
  compact?: boolean;
}

export function PrivacyControlsCard({
  privacy,
  onChange,
  compact = false,
}: PrivacyControlsCardProps) {
  return (
    <div
      className={`space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 ${
        compact ? 'p-3.5' : 'p-6 shadow-lg'
      }`}
    >
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-emerald-400" />
        <h2
          className={
            compact ? 'text-xs font-semibold text-white' : 'text-base font-semibold text-white'
          }
        >
          On-Device Privacy &amp; PII Redaction
        </h2>
      </div>

      <p
        className={
          compact ? 'text-[11px] text-slate-300' : 'text-xs leading-relaxed text-slate-300'
        }
      >
        Personal details (phone numbers, email addresses, physical addresses, government/personal
        IDs, and financial card/bank accounts) are scanned{' '}
        <strong>100% locally on your device</strong> without sending raw PII to any external PII
        detection API. Local pattern/heuristic scanning reduces accidental exposure, though no
        automated detector is 100% exhaustive.
      </p>

      <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
        <label className="flex cursor-pointer items-start justify-between gap-3">
          <div>
            <span className="font-medium text-slate-100">
              Enable local personal-information detection
            </span>
            <p className="text-[11px] text-slate-400">
              Runs locally inside your browser/extension memory.
            </p>
          </div>
          <input
            type="checkbox"
            checked={privacy.detectPiiLocally}
            onChange={(e) =>
              onChange({
                ...privacy,
                detectPiiLocally: e.target.checked,
              })
            }
            className="mt-1 rounded border-slate-600"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-slate-800/80 pt-2">
          <div>
            <span className="font-medium text-slate-100">
              Redact detected PII before external AI processing
            </span>
            <p className="text-[11px] text-slate-400">
              Replaces PII with placeholders like [PHONE NUMBER] and [EMAIL ADDRESS] before sending
              text to Gemini AI.
            </p>
          </div>
          <input
            type="checkbox"
            disabled={!privacy.detectPiiLocally}
            checked={privacy.detectPiiLocally && privacy.redactBeforeExternalAi}
            onChange={(e) =>
              onChange({
                ...privacy,
                redactBeforeExternalAi: e.target.checked,
              })
            }
            className="mt-1 rounded border-slate-600 disabled:opacity-40"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-slate-800/80 pt-2">
          <div>
            <span className="font-medium text-slate-100">
              Redact detected PII inside generated summaries &amp; transcripts
            </span>
            <p className="text-[11px] text-slate-400">
              Masks sensitive entities in displayed Catch Me Up cards and summary views on-device.
            </p>
          </div>
          <input
            type="checkbox"
            disabled={!privacy.detectPiiLocally}
            checked={privacy.detectPiiLocally && privacy.redactInGeneratedSummaries}
            onChange={(e) =>
              onChange({
                ...privacy,
                redactInGeneratedSummaries: e.target.checked,
              })
            }
            className="mt-1 rounded border-slate-600 disabled:opacity-40"
          />
        </label>
      </div>

      <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-2.5 text-[11px] text-slate-400">
        <p className="font-semibold text-slate-300">What stays local vs. external:</p>
        <p className="mt-0.5">
          <strong>Local on-device:</strong> Personal information detection, placeholder redaction,
          and consent state. <strong>External APIs:</strong> Live audio is streamed to your
          configured STT provider (AssemblyAI/Deepgram), and (redacted when enabled) transcript text
          is analyzed by Gemini AI for summaries and Catch Me Up.
        </p>
      </div>
    </div>
  );
}
