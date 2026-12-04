import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Brain,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Link2Off,
  Quote,
  Radio,
  RefreshCw,
  Save,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  LocalPiiUnavailableError,
  formatMeetingProviderLabel,
  type ActionItemDto,
  type CatchUpResponse,
  type IntegrationDto,
  type MeetingDetailDto,
  type MeetingQuestionDto,
  type PromiseStatus,
  type WsHealthUpdateEvent,
} from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import { exportActionItem, listIntegrations } from '../api/integrations';
import {
  createShareLink,
  deleteHighlight,
  generateMeetingCatchUp,
  getMeetingDetail,
  regenerateMeetingSummary,
  renameParticipant,
  revokeShareLink,
  updateActionItem,
  updateMeeting,
  updateQuestionStatus,
} from '../api/meetings';
import { indexMeetingMemory } from '../api/memory';
import { updatePromise } from '../api/promises';
import { formatTimestampMs } from '../audio/pcmUtils';
import { CatchMeUpPanel } from '../components/CatchMeUpPanel';
import { HealthMonitorPanel } from '../components/HealthMonitorPanel';
import { HighlightsPanel, type HighlightItem } from '../components/HighlightsPanel';
import { LayoutShell } from '../components/LayoutShell';
import { StatusBadge } from '../components/StatusBadge';
import { TranscriptList, type TranscriptLineItem } from '../components/TranscriptList';
import { useAuth } from '../hooks/useAuth';
import {
  processWebSegmentsOnDevice,
  redactTextForWebDisplay,
  useWebPrivacySettings,
} from '../lib/privacy';

export function MeetingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { accessToken } = useAuth();
  const [detail, setDetail] = useState<MeetingDetailDto | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [indexingMemory, setIndexingMemory] = useState(false);
  const [memoryNotice, setMemoryNotice] = useState<string | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationDto[]>([]);
  const [selectedIntegrationId, setSelectedIntegrationId] = useState<string>('');
  const [exportingItemId, setExportingItemId] = useState<string | null>(null);
  const [catchUp, setCatchUp] = useState<CatchUpResponse | null>(null);
  const [catchUpLoading, setCatchUpLoading] = useState(false);
  const [catchUpError, setCatchUpError] = useState<string | null>(null);
  const { privacy } = useWebPrivacySettings();
  const [error, setError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!accessToken || !id) return;
    const res = await getMeetingDetail(accessToken, id);
    setDetail(res);
    setTitleInput(res.meeting.title);
  }, [accessToken, id]);

  useEffect(() => {
    if (!accessToken || !id) return;
    let cancelled = false;

    Promise.all([
      getMeetingDetail(accessToken, id),
      listIntegrations(accessToken).catch(() => ({ integrations: [] as IntegrationDto[] })),
    ])
      .then(([res, intRes]) => {
        if (cancelled) return;
        setDetail(res);
        setTitleInput(res.meeting.title);
        const active = intRes.integrations.filter((item) => item.isActive);
        setIntegrations(active);
        if (active[0]) {
          setSelectedIntegrationId((prev) => prev || active[0]!.id);
        }
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : 'Unable to load meeting.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, id]);

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || !id || !titleInput.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await updateMeeting(accessToken, id, { title: titleInput.trim() });
      setDetail((prev) => (prev ? { ...prev, meeting: updated } : null));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update meeting title.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerate() {
    if (!accessToken || !id) return;
    setRegenerating(true);
    setError(null);
    try {
      const rawSegs = (detail?.segments ?? []).map((s) => ({ id: s.id, text: s.text }));
      const localPii = processWebSegmentsOnDevice(rawSegs, privacy);
      await regenerateMeetingSummary(
        accessToken,
        id,
        localPii.piiRedactedOnDevice
          ? {
              redactedSegments: localPii.redactedPayload,
              piiRedactedOnDevice: true,
            }
          : undefined,
      );
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to regenerate summary.');
    } finally {
      setRegenerating(false);
    }
  }

  async function handleCatchMeUp() {
    if (!accessToken || !id) return;
    setCatchUpLoading(true);
    setCatchUpError(null);
    try {
      const rawSegs = (detail?.segments ?? []).map((s) => ({ id: s.id, text: s.text }));
      let localPii;
      try {
        localPii = processWebSegmentsOnDevice(rawSegs, privacy);
      } catch (piiErr) {
        if (piiErr instanceof LocalPiiUnavailableError) {
          setCatchUpError(piiErr.message);
          return;
        }
        throw piiErr;
      }
      const res = await generateMeetingCatchUp(accessToken, id, {
        ...(catchUp && !catchUp.isEmpty
          ? { previousCatchUp: catchUp.summary, sinceSequenceNum: catchUp.lastSequenceNum }
          : {}),
        ...(localPii.piiRedactedOnDevice
          ? {
              redactedSegments: localPii.redactedPayload,
              piiRedactedOnDevice: true,
            }
          : {}),
      });
      setCatchUp(res);
    } catch (err) {
      setCatchUpError(
        err instanceof ApiClientError ? err.message : 'Failed to generate Catch Me Up.',
      );
    } finally {
      setCatchUpLoading(false);
    }
  }

  async function handleIndexMemory() {
    if (!accessToken || !id) return;
    setIndexingMemory(true);
    setError(null);
    setMemoryNotice(null);
    try {
      const res = await indexMeetingMemory(accessToken, id);
      setMemoryNotice(`Indexed ${res.indexedChunksCount} transcript chunk(s) into Memory.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to index meeting memory.');
    } finally {
      setIndexingMemory(false);
    }
  }

  async function handleExportActionItem(actionItemId: string) {
    if (!accessToken || !selectedIntegrationId) return;
    setExportingItemId(actionItemId);
    setError(null);
    try {
      const res = await exportActionItem(accessToken, actionItemId, selectedIntegrationId);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              actionItems: prev.actionItems.map((item) =>
                item.id === actionItemId ? res.actionItem : item,
              ),
            }
          : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to export action item.');
    } finally {
      setExportingItemId(null);
    }
  }

  async function handleEnableShare() {
    if (!accessToken || !id) return;
    setSharingBusy(true);
    setError(null);
    try {
      const res = await createShareLink(accessToken, id);
      setShareUrl(res.shareUrl);
      setCopied(false);
      setDetail((prev) =>
        prev ? { ...prev, meeting: { ...prev.meeting, shareEnabled: res.shareEnabled } } : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate share link.');
    } finally {
      setSharingBusy(false);
    }
  }

  async function handleRevokeShare() {
    if (!accessToken || !id) return;
    setSharingBusy(true);
    setError(null);
    try {
      const res = await revokeShareLink(accessToken, id);
      setShareUrl(null);
      setCopied(false);
      setDetail((prev) =>
        prev ? { ...prev, meeting: { ...prev.meeting, shareEnabled: res.shareEnabled } } : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to revoke share link.');
    } finally {
      setSharingBusy(false);
    }
  }

  async function handleCopyShareUrl() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
  }

  async function handleActionStatusChange(actionItemId: string, status: ActionItemDto['status']) {
    if (!accessToken) return;
    setError(null);
    try {
      const updated = await updateActionItem(accessToken, actionItemId, { status });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              actionItems: prev.actionItems.map((item) =>
                item.id === actionItemId ? updated : item,
              ),
            }
          : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update action item.');
    }
  }

  async function handleDeleteHighlight(highlightId: string) {
    if (!accessToken || !id) return;
    setError(null);
    try {
      await deleteHighlight(accessToken, id, highlightId);
      setDetail((prev) =>
        prev ? { ...prev, highlights: prev.highlights.filter((h) => h.id !== highlightId) } : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete highlight.');
    }
  }

  async function handleQuestionStatusChange(
    questionId: string,
    status: MeetingQuestionDto['status'],
  ) {
    if (!accessToken || !id) return;
    setError(null);
    try {
      const updated = await updateQuestionStatus(accessToken, id, questionId, { status });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              questions: prev.questions.map((q) => (q.id === questionId ? updated : q)),
            }
          : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update question status.');
    }
  }

  async function handlePromiseStatusChange(promiseId: string, status: PromiseStatus) {
    if (!accessToken) return;
    setError(null);
    try {
      const updated = await updatePromise(accessToken, promiseId, { status });
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              promises: prev.promises.map((p) => (p.id === promiseId ? updated : p)),
            }
          : null,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update promise.');
    }
  }

  const handleRenameSpeaker = useCallback(
    async (speakerKey: string, displayName: string) => {
      if (!accessToken || !id) return;
      const updated = await renameParticipant(accessToken, id, speakerKey, displayName);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.speakerKey === speakerKey ? updated : p,
              ),
            }
          : null,
      );
    },
    [accessToken, id],
  );

  const transcriptItems = useMemo<TranscriptLineItem[]>(() => {
    if (!detail) return [];
    const nameMap = new Map(detail.participants.map((p) => [p.speakerKey, p.displayName]));
    return detail.segments.map((seg) => ({
      id: seg.id,
      speakerKey: seg.speakerKey,
      displayName: nameMap.get(seg.speakerKey) ?? seg.speakerKey,
      sourceChannel: seg.sourceChannel,
      text: seg.text,
      startMs: seg.startMs,
      endMs: seg.endMs,
      detectedLanguage: seg.detectedLanguage,
    }));
  }, [detail]);

  const healthSnapshot = useMemo<Omit<WsHealthUpdateEvent, 'type'> | null>(() => {
    if (!detail) return null;
    const totalSpeakingMs = detail.participants.reduce((s, p) => s + p.speakingMs, 0);
    const speakers = [...detail.participants]
      .sort((a, b) => b.speakingMs - a.speakingMs)
      .map((p) => ({
        speakerKey: p.speakerKey,
        displayName: p.displayName,
        speakingMs: p.speakingMs,
        sharePercent: totalSpeakingMs > 0 ? Math.round((p.speakingMs / totalSpeakingMs) * 100) : 0,
      }));
    const rawSnap = detail.summary?.healthSnapshot as { balanceScore?: number } | undefined;
    const positive = speakers.filter((s) => s.speakingMs > 0);
    let computedBalance = 100;
    if (positive.length === 1) {
      computedBalance = 0;
    } else if (positive.length > 1 && totalSpeakingMs > 0) {
      const entropy = positive.reduce((acc, s) => {
        const p = s.speakingMs / totalSpeakingMs;
        return acc - p * Math.log(p);
      }, 0);
      computedBalance = Math.round((entropy / Math.log(positive.length)) * 100);
    }

    return {
      totalSpeakingMs,
      balanceScore:
        typeof rawSnap?.balanceScore === 'number' ? rawSnap.balanceScore : computedBalance,
      speakers,
      unansweredQuestionsCount: detail.questions.filter((q) => q.status === 'unanswered').length,
    };
  }, [detail]);

  function handleJumpToHighlight(item: HighlightItem) {
    if (item.transcriptSegmentId) {
      setHighlightedSegmentId(item.transcriptSegmentId);
      return;
    }
    const nearest = transcriptItems.find((s) => s.endMs >= item.timestampMs) ?? transcriptItems[0];
    if (nearest) {
      setHighlightedSegmentId(nearest.id);
    }
  }

  return (
    <LayoutShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {detail && detail.segments.length > 0 && (
              <button
                type="button"
                disabled={indexingMemory}
                onClick={() => void handleIndexMemory()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-60"
              >
                <Brain className="h-3.5 w-3.5 text-indigo-400" />
                {indexingMemory ? 'Indexing...' : 'Index in Memory'}
              </button>
            )}
            {id && (
              <Link
                to={`/meetings/${id}/live`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20"
              >
                <Radio className="h-3.5 w-3.5" />
                Open Live Studio
              </Link>
            )}
          </div>
        </div>

        {loading && <p className="text-sm text-slate-400">Loading meeting details...</p>}

        {memoryNotice && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
            <span>{memoryNotice}</span>
            <Link to="/memory" className="font-medium underline">
              Query Memory →
            </Link>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        {detail && (
          <>
            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-semibold text-white">{detail.meeting.title}</h1>
                    {detail.meeting.meetingUrl && (
                      <a
                        href={detail.meeting.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20"
                      >
                        <ExternalLink className="h-3 w-3" />
                        {formatMeetingProviderLabel(detail.meeting.meetingProvider)}
                      </a>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Started {new Date(detail.meeting.startedAt).toLocaleString()} · Language:{' '}
                    {detail.meeting.languageCode} · Capture: {detail.meeting.captureMode}
                    {detail.meeting.durationSeconds !== null &&
                      ` · Duration: ${formatTimestampMs(detail.meeting.durationSeconds * 1000)}`}
                  </p>
                </div>
                <StatusBadge
                  label={detail.meeting.status}
                  variant={
                    detail.meeting.status === 'completed'
                      ? 'ok'
                      : detail.meeting.status === 'failed'
                        ? 'error'
                        : 'warn'
                  }
                />
              </div>

              <form onSubmit={(e) => void handleRename(e)} className="mt-5 flex flex-wrap gap-3">
                <input
                  type="text"
                  required
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  aria-label="Meeting title"
                  className="min-w-64 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Rename Meeting'}
                </button>
              </form>

              <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-200">
                      Shareable Read-Only Notes Link
                    </p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {detail.meeting.shareEnabled
                        ? 'Public read-only access is active (token stored as SHA-256 hash).'
                        : 'External sharing is currently disabled.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={sharingBusy}
                      onClick={() => void handleEnableShare()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-60"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      {detail.meeting.shareEnabled ? 'Rotate Share Link' : 'Generate Share Link'}
                    </button>

                    {detail.meeting.shareEnabled && (
                      <button
                        type="button"
                        disabled={sharingBusy}
                        onClick={() => void handleRevokeShare()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-60"
                      >
                        <Link2Off className="h-3.5 w-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>

                {shareUrl && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      className="min-w-48 flex-1 bg-transparent font-mono text-xs text-emerald-200 outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyShareUrl()}
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                    >
                      <Copy className="h-3 w-3" />
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-base font-semibold text-white">Meeting Summary</h2>
                </div>

                {detail.segments.length > 0 && (
                  <button
                    type="button"
                    disabled={regenerating}
                    onClick={() => void handleRegenerate()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                    {regenerating
                      ? 'Analyzing...'
                      : detail.summary
                        ? 'Regenerate'
                        : 'Generate AI Summary'}
                  </button>
                )}
              </div>

              {detail.summary ? (
                <div className="mt-4 space-y-4">
                  <p className="text-sm leading-relaxed text-slate-200">
                    {redactTextForWebDisplay(detail.summary.overview, privacy)}
                  </p>
                  {detail.summary.keyTopics.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {detail.summary.keyTopics.map((topic) => (
                        <span
                          key={topic}
                          className="rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-300"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-3 text-xs text-slate-400">
                  {detail.segments.length === 0
                    ? 'Record transcript audio in Live Studio first to generate an AI summary.'
                    : 'Click "Generate AI Summary" above to extract summary, decisions, and action items.'}
                </p>
              )}
            </section>

            <CatchMeUpPanel
              catchUp={catchUp}
              loading={catchUpLoading}
              error={catchUpError}
              disabled={!accessToken}
              privacy={privacy}
              onCatchMeUp={() => void handleCatchMeUp()}
            />

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
                <h2 className="text-base font-semibold text-white">
                  Decisions ({detail.decisions.length})
                </h2>

                {detail.decisions.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No decisions extracted yet.</p>
                ) : (
                  <div className="mt-4 space-y-4">
                    {detail.decisions.map((decision) => (
                      <div
                        key={decision.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-white">{decision.title}</h3>
                          <StatusBadge label={decision.status} variant="ok" />
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                          {decision.description}
                        </p>
                        {decision.rationale && (
                          <p className="mt-1.5 text-xs text-slate-400">
                            Rationale: {decision.rationale}
                          </p>
                        )}

                        {decision.evidence.length > 0 && (
                          <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-2.5">
                            <p className="text-[11px] font-medium text-slate-400 uppercase">
                              Transcript Evidence
                            </p>
                            {decision.evidence.map((ev) => (
                              <button
                                key={ev.id}
                                type="button"
                                onClick={() => setHighlightedSegmentId(ev.transcriptSegmentId)}
                                className="flex w-full items-start gap-2 rounded-lg border border-slate-800/80 bg-slate-900/70 p-2 text-left text-xs text-indigo-200 transition hover:border-amber-400/50 hover:bg-slate-900"
                              >
                                <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                                <span>
                                  <span className="font-mono text-[11px] text-amber-300">
                                    [{formatTimestampMs(ev.startMs)}]
                                  </span>{' '}
                                  &ldquo;{ev.quoteText}&rdquo;
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-white">
                    Action Items ({detail.actionItems.length})
                  </h2>
                  {integrations.length > 0 ? (
                    <select
                      aria-label="Export target integration"
                      value={selectedIntegrationId}
                      onChange={(e) => setSelectedIntegrationId(e.target.value)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200 outline-none focus:border-indigo-500"
                    >
                      {integrations.map((integration) => (
                        <option key={integration.id} value={integration.id}>
                          {integration.name} ({integration.provider === 'jira' ? 'Jira' : 'ADO'})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Link
                      to="/settings"
                      className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
                    >
                      Configure Jira / Azure DevOps →
                    </Link>
                  )}
                </div>

                {detail.actionItems.length === 0 ? (
                  <p className="mt-3 text-xs text-slate-400">No action items extracted yet.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {detail.actionItems.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-800 bg-slate-950/60 p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <CheckCircle2
                              className={`mt-0.5 h-4 w-4 shrink-0 ${
                                item.status === 'done' ? 'text-emerald-400' : 'text-slate-500'
                              }`}
                            />
                            <div>
                              <p
                                className={`text-sm ${
                                  item.status === 'done'
                                    ? 'text-slate-400 line-through'
                                    : 'text-slate-100'
                                }`}
                              >
                                {item.description}
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-2 text-xs text-slate-400">
                                {item.assigneeName && <span>Owner: {item.assigneeName}</span>}
                                {item.dueDate && <span>Due: {item.dueDate}</span>}
                                <span className="uppercase">Priority: {item.priority}</span>
                              </div>
                            </div>
                          </div>

                          <select
                            aria-label={`Status for ${item.description}`}
                            value={item.status}
                            onChange={(e) =>
                              void handleActionStatusChange(
                                item.id,
                                e.target.value as ActionItemDto['status'],
                              )
                            }
                            className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 outline-none focus:border-indigo-500"
                          >
                            <option value="open">Open</option>
                            <option value="in_progress">In Progress</option>
                            <option value="done">Done</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                          {item.sourceSegmentId ? (
                            <button
                              type="button"
                              onClick={() => setHighlightedSegmentId(item.sourceSegmentId)}
                              className="text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
                            >
                              Jump to transcript source →
                            </button>
                          ) : (
                            <span />
                          )}

                          {item.externalIssueKey && item.externalIssueUrl ? (
                            <a
                              href={item.externalIssueUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <ExternalLink className="h-3 w-3" />
                              {item.externalProvider === 'jira' ? 'Jira' : 'ADO'}:{' '}
                              {item.externalIssueKey}
                            </a>
                          ) : (
                            integrations.length > 0 && (
                              <button
                                type="button"
                                onClick={() => void handleExportActionItem(item.id)}
                                disabled={exportingItemId === item.id || !selectedIntegrationId}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                              >
                                <Send className="h-3 w-3" />
                                {exportingItemId === item.id ? 'Exporting...' : 'Export Issue'}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <HealthMonitorPanel
                health={healthSnapshot}
                questions={detail.questions.map((q) => ({
                  id: q.id,
                  segmentId: q.transcriptSegmentId,
                  askedBy: q.askedBy,
                  text: q.questionText,
                  status: q.status,
                }))}
                onJumpToSegment={setHighlightedSegmentId}
                onUpdateQuestionStatus={(qId, status) =>
                  void handleQuestionStatusChange(qId, status)
                }
              />

              <HighlightsPanel
                highlights={detail.highlights}
                onJumpToHighlight={handleJumpToHighlight}
                onDeleteHighlight={(hId) => void handleDeleteHighlight(hId)}
              />
            </div>

            {detail.promises.length > 0 && (
              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-white">
                    Commitments &amp; Promises ({detail.promises.length})
                  </h2>
                  <Link to="/promises" className="text-xs text-indigo-400 hover:underline">
                    Open Promise Tracker →
                  </Link>
                </div>
                <ul className="mt-4 space-y-2.5">
                  {detail.promises.map((p) => (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs"
                    >
                      <div>
                        <p className="text-sm text-slate-100">{p.commitmentText}</p>
                        <p className="mt-1 text-slate-400">
                          {p.promisor}
                          {p.promisee ? ` → ${p.promisee}` : ''}
                          {p.dueDate ? ` · Due ${p.dueDate}` : ''}
                        </p>
                      </div>
                      <select
                        aria-label={`Promise status for ${p.commitmentText}`}
                        value={p.status}
                        onChange={(e) =>
                          void handlePromiseStatusChange(p.id, e.target.value as PromiseStatus)
                        }
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 outline-none"
                      >
                        <option value="open">open</option>
                        <option value="overdue">overdue</option>
                        <option value="fulfilled">fulfilled</option>
                        <option value="cancelled">cancelled</option>
                      </select>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg">
              <h2 className="mb-4 text-base font-semibold text-white">
                Transcript ({transcriptItems.length})
              </h2>
              <TranscriptList
                segments={transcriptItems}
                highlightedSegmentId={highlightedSegmentId}
                onRenameSpeaker={handleRenameSpeaker}
              />
            </section>
          </>
        )}
      </div>
    </LayoutShell>
  );
}
