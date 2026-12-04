import { RefreshCw, Sparkles } from 'lucide-react';
import type { CatchUpResponse, PrivacySettings } from '@meetscribe/shared';
import { redactCatchUpForWebDisplay } from '../lib/privacy';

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
  const displaySummary = catchUp ? redactCatchUpForWebDisplay(catchUp.summary, privacy) : null;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Catch Me Up</h2>
          <p className="text-xs text-slate-400">
            Get a structured briefing of everything important so far without interrupting live
            recording.
          </p>
        </div>
        <button
          type="button"
          disabled={loading || disabled}
          onClick={onCatchMeUp}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:opacity-50"
        >
          {loading ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {loading ? 'Generating Catch-Up...' : 'Catch Me Up'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {catchUp?.message && (
        <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-300">
          {catchUp.message}
        </p>
      )}

      {catchUp && !catchUp.isEmpty && displaySummary && (
        <div className="mt-4 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Analyzed {catchUp.segmentsAnalyzedCount} transcript lines{' '}
              {catchUp.incremental ? '(incremental update)' : '(full digest)'}
            </span>
            <span>Updated {new Date(catchUp.generatedAt).toLocaleTimeString()}</span>
          </div>

          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4">
            <h3 className="font-semibold text-indigo-200">5. Current Discussion</h3>
            <p className="mt-1 leading-relaxed text-slate-100">
              {displaySummary.currentDiscussion}
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <h3 className="font-semibold text-white">1. Meeting Overview</h3>
              <p className="mt-1.5 leading-relaxed text-slate-300">
                {displaySummary.meetingOverview}
              </p>

              <h3 className="mt-4 font-semibold text-white">2. Important Discussion Points</h3>
              {displaySummary.importantPoints.length === 0 ? (
                <p className="mt-1 text-slate-400">No major discussion points captured yet.</p>
              ) : (
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
                  {displaySummary.importantPoints.map((pt, idx) => (
                    <li key={idx}>{pt}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <h3 className="font-semibold text-white">3. Decisions Made</h3>
                {displaySummary.decisionsMade.length === 0 ? (
                  <p className="mt-1 text-slate-400">No finalized or tentative decisions yet.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {displaySummary.decisionsMade.map((dec, idx) => (
                      <li
                        key={idx}
                        className="flex items-start justify-between gap-2 text-slate-200"
                      >
                        <span>{dec.statement}</span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase ${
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

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <h3 className="font-semibold text-white">4. Action Items</h3>
                {displaySummary.actionItems.length === 0 ? (
                  <p className="mt-1 text-slate-400">No action items assigned yet.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5">
                    {displaySummary.actionItems.map((item, idx) => (
                      <li key={idx} className="text-slate-200">
                        <p>{item.task}</p>
                        <p className="text-[11px] text-slate-400">
                          Owner: {item.owner ?? 'Unassigned'}
                          {item.deadline ? ` · Due: ${item.deadline}` : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <h3 className="font-semibold text-white">6. Pending Questions</h3>
                {displaySummary.pendingQuestions.length === 0 ? (
                  <p className="mt-1 text-slate-400">No unresolved questions open.</p>
                ) : (
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
                    {displaySummary.pendingQuestions.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
