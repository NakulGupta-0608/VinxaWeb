import { useCallback, useEffect, useState } from 'react';
import { Activity, RefreshCw, Server } from 'lucide-react';
import type { HealthResponse } from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import { fetchBackendHealth } from '../api/health';
import { StatusBadge } from './StatusBadge';

export function BackendHealthCard() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const checkHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    const startedAt = performance.now();

    try {
      const result = await fetchBackendHealth();
      setHealth(result);
      setLatencyMs(Math.round(performance.now() - startedAt));
    } catch (err) {
      setHealth(null);
      setLatencyMs(null);
      if (err instanceof ApiClientError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError('Unexpected error while checking backend health.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const startedAt = performance.now();

    fetchBackendHealth()
      .then((result) => {
        if (cancelled) return;
        setHealth(result);
        setError(null);
        setLatencyMs(Math.round(performance.now() - startedAt));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setHealth(null);
        setLatencyMs(null);
        if (err instanceof ApiClientError) {
          setError(`${err.code}: ${err.message}`);
        } else {
          setError('Unexpected error while checking backend health.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
            <Server className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">Backend API Connectivity</h2>
            <p className="text-xs text-slate-400">Live check against GET /api/v1/health</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void checkHealth()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Checking...' : 'Refresh Health'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
        >
          <p className="font-medium">Backend unreachable or returned an error</p>
          <p className="mt-1 text-xs text-rose-300/90">{error}</p>
        </div>
      )}

      {health && (
        <div className="mt-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <p className="text-xs text-slate-400">API Status</p>
              <div className="mt-1.5 flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-slate-100 uppercase">
                  {health.status}
                </span>
                {latencyMs !== null && (
                  <span className="text-xs text-slate-400">({latencyMs} ms)</span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <p className="text-xs text-slate-400">Environment</p>
              <p className="mt-1.5 text-sm font-semibold text-slate-100">{health.environment}</p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <p className="text-xs text-slate-400">Server Uptime</p>
              <p className="mt-1.5 text-sm font-semibold text-slate-100">
                {health.uptimeSeconds.toFixed(1)}s
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
            <p className="text-xs font-medium tracking-wide text-slate-400 uppercase">
              External Provider Configuration Status
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                <span className="text-xs text-slate-300">
                  STT ({health.providers.stt.selected})
                </span>
                <StatusBadge
                  label={health.providers.stt.status}
                  variant={health.providers.stt.status === 'configured' ? 'ok' : 'warn'}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                <span className="text-xs text-slate-300">AI ({health.providers.ai.selected})</span>
                <StatusBadge
                  label={health.providers.ai.status}
                  variant={health.providers.ai.status === 'configured' ? 'ok' : 'warn'}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                <span className="text-xs text-slate-300">DB ({health.providers.db.selected})</span>
                <StatusBadge
                  label={health.providers.db.status}
                  variant={health.providers.db.status === 'configured' ? 'ok' : 'warn'}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
