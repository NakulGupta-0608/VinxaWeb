import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, Check, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import type { HandoverContextResponse } from '@meetscribe/shared';
import { StatusBadge } from './StatusBadge';

interface HandoverDrawerProps {
  context: HandoverContextResponse | null;
  loading: boolean;
  onFulfillPromise?: (promiseId: string) => Promise<void>;
  defaultExpanded?: boolean;
}

export function HandoverDrawer({
  context,
  loading,
  onFulfillPromise,
  defaultExpanded = false,
}: HandoverDrawerProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [busyPromiseId, setBusyPromiseId] = useState<string | null>(null);

  if (loading) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-400">
        Loading Smart Meeting Handover context...
      </section>
    );
  }

  if (!context) return null;

  const totalCarryover =
    context.openPromises.length +
    context.openActionItems.length +
    context.unresolvedQuestions.length;

  if (!context.previousMeeting && totalCarryover === 0) {
    return null;
  }

  async function handleFulfill(promiseId: string) {
    if (!onFulfillPromise) return;
    setBusyPromiseId(promiseId);
    try {
      await onFulfillPromise(promiseId);
    } finally {
      setBusyPromiseId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-indigo-500/30 bg-slate-900/80 p-5 shadow-lg">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <ArrowRightLeft className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-white">
            Smart Meeting Handover
            {context.seriesName ? ` · ${context.seriesName}` : ''}
          </h2>
          <StatusBadge
            label={`${totalCarryover} carryover item${totalCarryover === 1 ? '' : 's'}`}
            variant={totalCarryover > 0 ? 'warn' : 'ok'}
          />
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-400" />
        )}
      </button>

      {expanded && (
        <div className="mt-4 space-y-4 border-t border-slate-800 pt-4">
          {context.handoverBrief && (
            <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/10 p-3.5 text-xs leading-relaxed text-indigo-100">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" />
                AI Handover Brief
              </div>
              {context.handoverBrief}
            </div>
          )}

          {context.previousMeeting && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-slate-300">
                  Last Meeting:{' '}
                  <Link
                    to={`/meetings/${context.previousMeeting.id}`}
                    className="text-indigo-300 hover:underline"
                  >
                    {context.previousMeeting.title}
                  </Link>
                </span>
                <span className="text-slate-500">
                  {new Date(context.previousMeeting.startedAt).toLocaleDateString()}
                </span>
              </div>
              {context.previousMeeting.summaryOverview && (
                <p className="mt-1.5 text-slate-400">{context.previousMeeting.summaryOverview}</p>
              )}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <h3 className="text-xs font-semibold text-amber-300 uppercase">
                Open Promises ({context.openPromises.length})
              </h3>
              {context.openPromises.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">None open.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {context.openPromises.map((p) => (
                    <li
                      key={p.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs"
                    >
                      <p className="text-slate-200">{p.commitmentText}</p>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span>
                          {p.promisor}
                          {p.dueDate ? ` · Due ${p.dueDate}` : ''}
                        </span>
                        {onFulfillPromise && (
                          <button
                            type="button"
                            disabled={busyPromiseId === p.id}
                            onClick={() => void handleFulfill(p.id)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600/20 px-1.5 py-0.5 text-[11px] text-emerald-300 hover:bg-emerald-600/30"
                          >
                            <Check className="h-3 w-3" />
                            Fulfill
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <h3 className="text-xs font-semibold text-indigo-300 uppercase">
                Open Action Items ({context.openActionItems.length})
              </h3>
              {context.openActionItems.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">None open.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {context.openActionItems.map((item) => (
                    <li
                      key={item.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs"
                    >
                      <p className="text-slate-200">{item.description}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {item.assigneeName ?? 'Unassigned'} · {item.meetingTitle}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <h3 className="text-xs font-semibold text-rose-300 uppercase">
                Unanswered Questions ({context.unresolvedQuestions.length})
              </h3>
              {context.unresolvedQuestions.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">None open.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {context.unresolvedQuestions.map((q) => (
                    <li
                      key={q.id}
                      className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-xs"
                    >
                      <p className="text-slate-200">{q.questionText}</p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Asked by {q.askedBy} · {q.meetingTitle}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
