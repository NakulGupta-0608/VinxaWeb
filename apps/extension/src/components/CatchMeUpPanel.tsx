import { RefreshCw, Sparkles } from 'lucide-react';
import type { CatchUpResponse, PrivacySettings } from '@meetscribe/shared';
import { redactCatchUpSummaryForDisplay } from '../lib/privacy';

interface CatchMeUpPanelProps {
  catchUp: CatchUpResponse | null;
  loading: boolean;
  error: string | null;
  disabled?: boolean;
  privacy: PrivacySettings;
  onCatchMeUp: () => void;
}

export function CatchMeUpPanel({
  catchUp,
  loading,
  error,
  disabled,
  privacy,
  onCatchMeUp,
}: CatchMeUpPanelProps) {
  const displaySummary = catchUp ? redactCatchUpSummaryForDisplay(catchUp.summary, privacy) : null;

  return (
    <section className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/80 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold text-white">Catch Me Up Briefing</h2>
          <p className="text-[10px] text-slate-400">
            Summarizes what happened so far without stopping live recording
          </p>
        </div>
        <button
          type="button"
          disabled={loading || disabled}
          onClick={onCatchMeUp}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
          {loading ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {loading ? 'Catching Up...' : 'Catch Me Up'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-200">
          {error}
        </div>
      )}

      {catchUp?.message && (
        <p className="rounded-lg border border-slate-800 bg-slate-950/70 p-2 text-[11px] text-slate-300">
          {catchUp.message}
        </p>
      )}

      {catchUp && !catchUp.isEmpty && displaySummary && (
        <div className="space-y-2.5 text-[11px]">
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span>
              {catchUp.segmentsAnalyzedCount} lines covered{' '}
              {catchUp.incremental ? '(incremental)' : '(full)'}
            </span>
            <span>{new Date(catchUp.generatedAt).toLocaleTimeString()}</span>
          </div>

          <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 p-2">
            <p className="font-semibold text-indigo-200">5. Current Discussion</p>
            <p className="mt-0.5 text-slate-200">{displaySummary.currentDiscussion}</p>
          </div>

          <div>
            <p className="font-semibold text-white">1. Meeting Overview</p>
            <p className="mt-0.5 text-slate-300">{displaySummary.meetingOverview}</p>
          </div>

          {displaySummary.importantPoints.length > 0 && (
            <div>
              <p className="font-semibold text-white">2. Important Discussion Points</p>
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-slate-300">
                {displaySummary.importantPoints.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <p className="font-semibold text-white">3. Decisions Made</p>
            {displaySummary.decisionsMade.length === 0 ? (
              <p className="mt-0.5 text-slate-400">No finalized or tentative decisions yet.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {displaySummary.decisionsMade.map((dec, idx) => (
                  <li key={idx} className="flex items-start justify-between gap-2 text-slate-200">
                    <span>{dec.statement}</span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] uppercase ${
                        dec.status === 'confirmed'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {dec.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="font-semibold text-white">4. Action Items</p>
            {displaySummary.actionItems.length === 0 ? (
              <p className="mt-0.5 text-slate-400">No action items assigned yet.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {displaySummary.actionItems.map((item, idx) => (
                  <li key={idx} className="rounded bg-slate-950/60 p-1.5 text-slate-200">
                    <p>{item.task}</p>
                    <p className="text-[10px] text-slate-400">
                      Owner: {item.owner ?? 'Unassigned'}
                      {item.deadline ? ` · Due: ${item.deadline}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="font-semibold text-white">6. Pending Questions</p>
            {displaySummary.pendingQuestions.length === 0 ? (
              <p className="mt-0.5 text-slate-400">No open questions detected.</p>
            ) : (
              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-slate-300">
                {displaySummary.pendingQuestions.map((q, idx) => (
                  <li key={idx}>{q}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
