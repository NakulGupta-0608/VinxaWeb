import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Handshake } from 'lucide-react';
import type { PromiseDto, PromiseStatus } from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import { listPromises, updatePromise } from '../api/promises';
import { LayoutShell } from '../components/LayoutShell';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../hooks/useAuth';

const FILTER_OPTIONS: Array<{ label: string; value: PromiseStatus | 'all' }> = [
  { label: 'All', value: 'all' },
  { label: 'Open', value: 'open' },
  { label: 'Overdue', value: 'overdue' },
  { label: 'Fulfilled', value: 'fulfilled' },
  { label: 'Cancelled', value: 'cancelled' },
];

export function PromisesPage() {
  const { accessToken } = useAuth();
  const [filter, setFilter] = useState<PromiseStatus | 'all'>('all');
  const [promises, setPromises] = useState<PromiseDto[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    listPromises(accessToken, {
      status: filter === 'all' ? undefined : filter,
      limit: 50,
    })
      .then((res) => {
        if (cancelled) return;
        setPromises(res.promises);
        setTotal(res.total);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : 'Unable to load promises.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, filter]);

  async function handleStatusChange(promiseId: string, status: PromiseStatus) {
    if (!accessToken) return;
    setError(null);
    try {
      const updated = await updatePromise(accessToken, promiseId, { status });
      setPromises((prev) => prev.map((p) => (p.id === promiseId ? { ...p, ...updated } : p)));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update promise.');
    }
  }

  return (
    <LayoutShell>
      <div className="space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
                <Handshake className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-white">Promise Tracker ({total})</h1>
                <p className="text-xs text-slate-400">
                  Commitments extracted across meetings and carried into upcoming handovers
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setFilter(opt.value);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    filter === opt.value
                      ? 'bg-indigo-600 text-white'
                      : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {loading ? (
            <p className="mt-6 text-sm text-slate-400">Loading promises...</p>
          ) : promises.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-800 p-8 text-center">
              <p className="text-sm text-slate-300">No commitments matching this filter.</p>
              <p className="mt-1 text-xs text-slate-500">
                Promises made during recorded meetings are extracted automatically when you
                summarize a meeting.
              </p>
            </div>
          ) : (
            <ul className="mt-5 space-y-3">
              {promises.map((promise) => (
                <li
                  key={promise.id}
                  className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-xs font-semibold text-indigo-300">
                        {promise.promisor}
                      </span>
                      {promise.promisee && (
                        <span className="text-xs text-slate-400">→ {promise.promisee}</span>
                      )}
                      <StatusBadge
                        label={promise.status}
                        variant={
                          promise.status === 'fulfilled'
                            ? 'ok'
                            : promise.status === 'overdue'
                              ? 'error'
                              : 'warn'
                        }
                      />
                    </div>

                    <p className="text-sm text-slate-100">{promise.commitmentText}</p>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                      <Link
                        to={`/meetings/${promise.originMeetingId}`}
                        className="text-indigo-400 hover:underline"
                      >
                        Origin: {promise.originMeetingTitle ?? 'View Meeting'}
                      </Link>
                      {promise.dueDate && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          Due {promise.dueDate}
                        </span>
                      )}
                    </div>
                  </div>

                  <select
                    aria-label={`Promise status for ${promise.commitmentText}`}
                    value={promise.status}
                    onChange={(e) =>
                      void handleStatusChange(promise.id, e.target.value as PromiseStatus)
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 outline-none focus:border-indigo-500"
                  >
                    <option value="open">Open</option>
                    <option value="overdue">Overdue</option>
                    <option value="fulfilled">Fulfilled</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </LayoutShell>
  );
}
