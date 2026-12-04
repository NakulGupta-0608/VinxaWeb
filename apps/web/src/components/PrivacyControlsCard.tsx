import { ShieldCheck } from 'lucide-react';
import type { PrivacySettings } from '@meetscribe/shared';

interface PrivacyControlsCardProps {
  privacy: PrivacySettings;
  onChange: (next: PrivacySettings) => void;
}

export function PrivacyControlsCard({ privacy, onChange }: PrivacyControlsCardProps) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-emerald-400" />
        <h2 className="text-base font-semibold text-white">
          On-Device Privacy &amp; Personal Information Controls
        </h2>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-slate-300">
        Phone numbers, emails, physical addresses, personal IDs, and financial account numbers are
        scanned <strong>locally on your device</strong> before external AI processing—never sent to
        a cloud PII scanner. Local pattern matching minimizes leakage, though automated detection
        cannot guarantee 100% recall on every spoken phrasing.
      </p>

      <div className="mt-4 space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs">
        <label className="flex cursor-pointer items-start justify-between gap-4">
          <div>
            <span className="font-semibold text-slate-100">
              Enable local on-device personal information detection
            </span>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Scans transcript lines locally inside your browser without network calls.
            </p>
          </div>
          <input
            type="checkbox"
            checked={privacy.detectPiiLocally}
            onChange={(e) => onChange({ ...privacy, detectPiiLocally: e.target.checked })}
            className="mt-1 rounded border-slate-600"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-slate-800/80 pt-3">
          <div>
            <span className="font-semibold text-slate-100">
              Redact detected PII before external AI processing
            </span>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Substitutes [PHONE NUMBER], [EMAIL ADDRESS], [PERSONAL ADDRESS], [PERSONAL ID], and
              [FINANCIAL ACCOUNT] before calling Gemini AI.
            </p>
          </div>
          <input
            type="checkbox"
            disabled={!privacy.detectPiiLocally}
            checked={privacy.detectPiiLocally && privacy.redactBeforeExternalAi}
            onChange={(e) => onChange({ ...privacy, redactBeforeExternalAi: e.target.checked })}
            className="mt-1 rounded border-slate-600 disabled:opacity-40"
          />
        </label>

        <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-slate-800/80 pt-3">
          <div>
            <span className="font-semibold text-slate-100">
              Redact detected PII inside generated summaries &amp; Catch Me Up cards
            </span>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Applies local PII masking to rendered summaries, decisions, and Catch Me Up panels.
            </p>
          </div>
          <input
            type="checkbox"
            disabled={!privacy.detectPiiLocally}
            checked={privacy.detectPiiLocally && privacy.redactInGeneratedSummaries}
            onChange={(e) => onChange({ ...privacy, redactInGeneratedSummaries: e.target.checked })}
            className="mt-1 rounded border-slate-600 disabled:opacity-40"
          />
        </label>
      </div>

      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 text-xs text-slate-400">
        <p className="font-semibold text-slate-200">Local vs. External Processing Disclosure</p>
        <p className="mt-1">
          <strong>On-device:</strong> PII scanning, placeholder replacement, recording consent, and
          LED status management. <strong>External APIs:</strong> Live audio is streamed to your
          configured STT provider (AssemblyAI/Deepgram) during active capture, and transcript text
          (locally redacted when enabled) is processed by Gemini AI for summaries and Catch Me Up.
        </p>
      </div>
    </section>
  );
}
