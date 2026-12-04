import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Calendar, ExternalLink, Link2, Plus, Radio, Search, Trash2 } from 'lucide-react';
import {
  SUPPORTED_LANGUAGES,
  detectMeetingProvider,
  formatMeetingProviderLabel,
  type CaptureMode,
  type HandoverContextResponse,
  type MeetingDto,
  type MeetingSeriesDto,
} from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import {
  createMeeting,
  createMeetingSeries,
  deleteMeeting,
  listMeetings,
  listMeetingSeries,
} from '../api/meetings';
import { fetchHandoverContext, updatePromise } from '../api/promises';
import { BackendHealthCard } from '../components/BackendHealthCard';
import { HandoverDrawer } from '../components/HandoverDrawer';
import { LayoutShell } from '../components/LayoutShell';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../hooks/useAuth';

export function DashboardPage() {
  const navigate = useNavigate();
  const { accessToken } = useAuth();
  const [meetings, setMeetings] = useState<MeetingDto[]>([]);
  const [series, setSeries] = useState<MeetingSeriesDto[]>([]);
  const [total, setTotal] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [meetingUrl, setMeetingUrl] = useState('');
  const [languageCode, setLanguageCode] = useState('multi');
  const [captureMode, setCaptureMode] = useState<CaptureMode>('mic_and_tab');
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [newSeriesName, setNewSeriesName] = useState('');
  const [creating, setCreating] = useState(false);
  const [handover, setHandover] = useState<HandoverContextResponse | null>(null);
  const [handoverLoading, setHandoverLoading] = useState(false);

  const loadWorkspace = useCallback(
    async (queryText: string) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const [meetingsRes, seriesRes] = await Promise.all([
          listMeetings(accessToken, { q: queryText.trim() || undefined, limit: 25 }),
          listMeetingSeries(accessToken),
        ]);
        setMeetings(meetingsRes.meetings);
        setTotal(meetingsRes.total);
        setSeries(seriesRes.series);
      } catch (err) {
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load meetings from backend.',
        );
      } finally {
        setLoading(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    Promise.all([listMeetings(accessToken, { limit: 25 }), listMeetingSeries(accessToken)])
      .then(([meetingsRes, seriesRes]) => {
        if (cancelled) return;
        setMeetings(meetingsRes.meetings);
        setTotal(meetingsRes.total);
        setSeries(seriesRes.series);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiClientError ? err.message : 'Unable to load meetings from backend.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    fetchHandoverContext(accessToken, selectedSeriesId || null)
      .then((res) => {
        if (!cancelled) setHandover(res);
      })
      .catch(() => {
        if (!cancelled) setHandover(null);
      })
      .finally(() => {
        if (!cancelled) setHandoverLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, selectedSeriesId]);

  async function handleFulfillHandoverPromise(promiseId: string) {
    if (!accessToken) return;
    await updatePromise(accessToken, promiseId, { status: 'fulfilled' });
    setHandover((prev) =>
      prev ? { ...prev, openPromises: prev.openPromises.filter((p) => p.id !== promiseId) } : null,
    );
  }

  async function handleCreateMeeting(
    event: FormEvent<HTMLFormElement>,
    options: { openExternalTab?: boolean } = {},
  ) {
    event.preventDefault();
    if (!accessToken || !title.trim()) return;
    setCreating(true);
    setError(null);

    const normalizedUrl = meetingUrl.trim() || null;

    try {
      const created = await createMeeting(accessToken, {
        title: title.trim(),
        languageCode,
        captureMode,
        seriesId: selectedSeriesId || null,
        ...(normalizedUrl ? { meetingUrl: normalizedUrl } : {}),
      });
      setMeetings((prev) => [created, ...prev]);
      setTotal((prev) => prev + 1);
      setTitle('');
      setMeetingUrl('');
      if (options.openExternalTab && created.meetingUrl) {
        window.open(created.meetingUrl, '_blank', 'noopener,noreferrer');
      }
      void navigate(`/meetings/${created.id}/live`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create meeting.');
    } finally {
      setCreating(false);
    }
  }

  async function handleCreateSeries() {
    if (!accessToken || !newSeriesName.trim()) return;
    setError(null);
    try {
      const created = await createMeetingSeries(accessToken, { name: newSeriesName.trim() });
      setSeries((prev) => [created, ...prev]);
      setSelectedSeriesId(created.id);
      setNewSeriesName('');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create series.');
    }
  }

  async function handleDeleteMeeting(meetingId: string) {
    if (!accessToken) return;
    setError(null);
    try {
      await deleteMeeting(accessToken, meetingId);
      setMeetings((prev) => prev.filter((m) => m.id !== meetingId));
      setTotal((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete meeting.');
    }
  }

  return (
    <LayoutShell>
      <div className="space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-white">
                Attach Note-Taker &amp; Summarizer to a Meeting
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                MeetScribe listens alongside your external meeting app (Google Meet, Zoom, Teams,
                Webex) to capture notes, AI summaries, action to-dos, and commitments.
              </p>
            </div>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-medium text-indigo-300">
              Works with Chrome/Edge Side-Panel Extension &amp; PiP
            </span>
          </div>

          <form
            onSubmit={(e) => void handleCreateMeeting(e)}
            className="mt-5 grid gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="meeting-title" className="block text-xs font-medium text-slate-300">
                Meeting Title
              </label>
              <input
                id="meeting-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Weekly Product & Architecture Sync"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="meeting-url" className="block text-xs font-medium text-slate-300">
                  Meeting App Link (Optional)
                </label>
                {meetingUrl.trim() && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-300">
                    <Link2 className="h-3 w-3" />
                    {formatMeetingProviderLabel(detectMeetingProvider(meetingUrl))}
                  </span>
                )}
              </div>
              <input
                id="meeting-url"
                type="url"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                placeholder="https://meet.google.com/... or https://zoom.us/j/..."
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="language-code" className="block text-xs font-medium text-slate-300">
                Transcription Language
              </label>
              <select
                id="language-code"
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="capture-mode" className="block text-xs font-medium text-slate-300">
                Capture Mode
              </label>
              <select
                id="capture-mode"
                value={captureMode}
                onChange={(e) => setCaptureMode(e.target.value as CaptureMode)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              >
                <option value="mic_and_tab">Microphone + Shared Meeting Tab</option>
                <option value="mic_only">Microphone Only</option>
              </select>
            </div>

            <div>
              <label htmlFor="series-select" className="block text-xs font-medium text-slate-300">
                Meeting Series (Optional)
              </label>
              <select
                id="series-select"
                value={selectedSeriesId}
                onChange={(e) => setSelectedSeriesId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
              >
                <option value="">No series</option>
                {series.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="new-series" className="block text-xs font-medium text-slate-300">
                Quick-Add Series
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="new-series"
                  type="text"
                  value={newSeriesName}
                  onChange={(e) => setNewSeriesName(e.target.value)}
                  placeholder="New series name"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateSeries()}
                  className="shrink-0 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  Add
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {creating ? 'Starting Note-Taker...' : 'Open Note-Taker Studio'}
              </button>

              {meetingUrl.trim() && (
                <button
                  type="button"
                  disabled={creating || !title.trim()}
                  onClick={(e) => {
                    const form = e.currentTarget.form;
                    if (form && form.reportValidity()) {
                      void handleCreateMeeting(
                        { preventDefault: () => undefined } as FormEvent<HTMLFormElement>,
                        { openExternalTab: true },
                      );
                    }
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  <ExternalLink className="h-4 w-4" />
                  Launch Meeting &amp; Attach Note-Taker
                </button>
              )}
            </div>
          </form>
        </section>

        <HandoverDrawer
          context={handover}
          loading={handoverLoading}
          onFulfillPromise={handleFulfillHandoverPromise}
        />

        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">Your Meetings ({total})</h2>
              <p className="text-xs text-slate-400">Protected by Supabase Auth + PostgreSQL RLS</p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadWorkspace(searchQuery);
              }}
              className="flex items-center gap-2"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title..."
                  className="rounded-lg border border-slate-700 bg-slate-950 py-1.5 pr-3 pl-8 text-xs text-slate-100 outline-none focus:border-indigo-500"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                Search
              </button>
            </form>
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
            <p className="mt-6 text-sm text-slate-400">Loading meetings...</p>
          ) : meetings.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-800 p-8 text-center">
              <p className="text-sm text-slate-300">No meetings yet.</p>
              <p className="mt-1 text-xs text-slate-500">
                Create your first meeting above to verify database persistence.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-slate-800/80">
              {meetings.map((meeting) => (
                <li key={meeting.id} className="flex items-center justify-between gap-4 py-3.5">
                  <div className="min-w-0">
                    <Link
                      to={`/meetings/${meeting.id}`}
                      className="block truncate text-sm font-medium text-indigo-300 hover:text-indigo-200"
                    >
                      {meeting.title}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {new Date(meeting.startedAt).toLocaleString()}
                      </span>
                      <span>Language: {meeting.languageCode}</span>
                      <span>Mode: {meeting.captureMode}</span>
                      {meeting.meetingUrl && (
                        <a
                          href={meeting.meetingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[11px] text-indigo-300 hover:border-indigo-500/50"
                        >
                          <ExternalLink className="h-3 w-3" />
                          {formatMeetingProviderLabel(meeting.meetingProvider)}
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    <Link
                      to={`/meetings/${meeting.id}/live`}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20"
                    >
                      <Radio className="h-3 w-3" />
                      Studio
                    </Link>
                    <StatusBadge
                      label={meeting.status}
                      variant={
                        meeting.status === 'completed'
                          ? 'ok'
                          : meeting.status === 'failed'
                            ? 'error'
                            : 'warn'
                      }
                    />
                    <button
                      type="button"
                      aria-label={`Delete ${meeting.title}`}
                      onClick={() => void handleDeleteMeeting(meeting.id)}
                      className="rounded-lg border border-slate-800 p-1.5 text-slate-400 transition hover:border-rose-500/40 hover:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <BackendHealthCard />
      </div>
    </LayoutShell>
  );
}
