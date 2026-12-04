import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Brain, Calendar, Quote, Search, Sparkles } from 'lucide-react';
import type { MemoryQueryResponse } from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import { queryMeetingMemory } from '../api/memory';
import { formatTimestampMs } from '../audio/pcmUtils';
import { LayoutShell } from '../components/LayoutShell';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../hooks/useAuth';

interface MemoryTurn {
  id: string;
  question: string;
  result: MemoryQueryResponse;
}

export function MemoryPage() {
  const { accessToken } = useAuth();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<MemoryTurn[]>([]);

  async function handleAsk(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || question.trim().length < 3) return;
    const asked = question.trim();
    setLoading(true);
    setError(null);

    try {
      const result = await queryMeetingMemory(accessToken, { question: asked, topK: 6 });
      setHistory((prev) => [{ id: crypto.randomUUID(), question: asked, result }, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to query meeting memory.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <LayoutShell>
      <div className="space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
              <Brain className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">Smart Meeting Memory (RAG)</h1>
              <p className="text-xs text-slate-400">
                Ask questions across your indexed meetings using Supabase pgvector &amp; Gemini
                embeddings
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleAsk(e)} className="mt-5 flex flex-wrap gap-3">
            <div className="relative min-w-64 flex-1">
              <Search className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                required
                minLength={3}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask across past meetings (e.g., What did we decide about pricing?)"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pr-4 pl-10 text-sm text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || question.trim().length < 3}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {loading ? 'Searching...' : 'Ask Memory'}
            </button>
          </form>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}
        </section>

        {history.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 p-10 text-center">
            <p className="text-sm text-slate-300">Ask a question above to search your meetings.</p>
            <p className="mt-1 text-xs text-slate-500">
              Meetings are indexed automatically when summarized, or manually via &ldquo;Index in
              Memory&rdquo; on any meeting detail page.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {history.map((turn) => (
              <article
                key={turn.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-indigo-300">{turn.question}</h2>
                  <StatusBadge
                    label={`${turn.result.searchedChunksCount} chunk${turn.result.searchedChunksCount === 1 ? '' : 's'} retrieved`}
                    variant="ok"
                  />
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-100">{turn.result.answer}</p>

                {turn.result.citations.length > 0 && (
                  <div className="mt-4 space-y-2 border-t border-slate-800 pt-4">
                    <p className="text-[11px] font-medium tracking-wide text-slate-400 uppercase">
                      Grounded Citations
                    </p>
                    <div className="grid gap-2.5 md:grid-cols-2">
                      {turn.result.citations.map((cit, idx) => (
                        <Link
                          key={`${cit.meetingId}-${cit.startMs}-${idx}`}
                          to={`/meetings/${cit.meetingId}`}
                          className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs transition hover:border-indigo-500/50"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-indigo-300">
                              {cit.meetingTitle}
                            </span>
                            <span className="font-mono text-[11px] text-amber-300">
                              [{formatTimestampMs(cit.startMs)}]
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              {new Date(cit.startedAt).toLocaleDateString()}
                            </span>
                            <span>{Math.round(cit.similarity * 100)}% match</span>
                          </div>
                          <p className="mt-2 line-clamp-3 flex items-start gap-1.5 text-slate-300">
                            <Quote className="mt-0.5 h-3 w-3 shrink-0 text-slate-500" />
                            <span>{cit.quote}</span>
                          </p>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </LayoutShell>
  );
}
