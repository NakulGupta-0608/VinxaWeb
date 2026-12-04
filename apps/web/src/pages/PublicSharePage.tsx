import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Mic, Quote, Sparkles } from 'lucide-react';
import type { PublicMeetingNotesDto } from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import { fetchPublicMeetingNotes } from '../api/meetings';
import { formatTimestampMs } from '../audio/pcmUtils';
import { HighlightsPanel, type HighlightItem } from '../components/HighlightsPanel';
import { StatusBadge } from '../components/StatusBadge';
import { TranscriptList } from '../components/TranscriptList';

export function PublicSharePage() {
  const { token } = useParams<{ token: string }>();
  const [notes, setNotes] = useState<PublicMeetingNotesDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;

    fetchPublicMeetingNotes(token)
      .then((res) => {
        if (cancelled) return;
        setNotes(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : 'Shared meeting notes could not be loaded.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Mic className="h-4 w-4" />
            </div>
            <span className="text-base font-bold text-white">MeetScribe AI</span>
          </div>
          <StatusBadge label="Read-Only Shared Notes" variant="ok" />
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {loading && <p className="text-sm text-slate-400">Loading shared meeting notes...</p>}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        {notes && (
          <>
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
              <h1 className="text-xl font-semibold text-white">{notes.title}</h1>
              <p className="mt-1 text-xs text-slate-400">
                {new Date(notes.startedAt).toLocaleString()} · Language: {notes.languageCode}
                {notes.durationSeconds !== null &&
                  ` · Duration: ${formatTimestampMs(notes.durationSeconds * 1000)}`}
              </p>
            </section>

            {notes.summary && (
              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-base font-semibold text-white">Summary</h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-200">
                  {notes.summary.overview}
                </p>
                {notes.summary.keyTopics.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {notes.summary.keyTopics.map((topic) => (
                      <span
                        key={topic}
                        className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-300"
                      >
                        {topic}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            )}

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <h2 className="text-base font-semibold text-white">
                  Decisions ({notes.decisions.length})
                </h2>
                {notes.decisions.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No decisions recorded.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {notes.decisions.map((decision) => (
                      <div
                        key={decision.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                      >
                        <h3 className="text-sm font-semibold text-white">{decision.title}</h3>
                        <p className="mt-1 text-xs text-slate-300">{decision.description}</p>
                        {decision.evidence.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setHighlightedSegmentId(ev.transcriptSegmentId)}
                            className="mt-2 flex w-full items-start gap-2 rounded-lg border border-slate-800 bg-slate-900 p-2 text-left text-xs text-indigo-200 hover:border-amber-400/50"
                          >
                            <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                            <span>
                              [{formatTimestampMs(ev.startMs)}] &ldquo;{ev.quoteText}&rdquo;
                            </span>
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <h2 className="text-base font-semibold text-white">
                  Action Items ({notes.actionItems.length})
                </h2>
                {notes.actionItems.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No action items recorded.</p>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {notes.actionItems.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5"
                      >
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            item.status === 'done' ? 'text-emerald-400' : 'text-slate-500'
                          }`}
                        />
                        <div>
                          <p className="text-sm text-slate-100">{item.description}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {item.assigneeName ? `Owner: ${item.assigneeName} · ` : ''}
                            Status: {item.status} · Priority: {item.priority}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            {notes.highlights.length > 0 && (
              <HighlightsPanel
                highlights={notes.highlights}
                onJumpToHighlight={(item: HighlightItem) => {
                  if (item.transcriptSegmentId) {
                    setHighlightedSegmentId(item.transcriptSegmentId);
                    return;
                  }
                  const nearest =
                    notes.segments.find((s) => s.endMs >= item.timestampMs) ?? notes.segments[0];
                  if (nearest) setHighlightedSegmentId(nearest.id);
                }}
              />
            )}

            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
              <h2 className="mb-4 text-base font-semibold text-white">
                Transcript ({notes.segments.length})
              </h2>
              <TranscriptList
                segments={notes.segments}
                highlightedSegmentId={highlightedSegmentId}
              />
            </section>
          </>
        )}
      </main>
    </div>
  );
}
