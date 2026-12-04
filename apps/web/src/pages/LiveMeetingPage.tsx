import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  Download,
  ExternalLink,
  Mic,
  MonitorSpeaker,
  Pause,
  Play,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  formatMeetingProviderLabel,
  type HandoverContextResponse,
  type MeetingDetailDto,
} from '@meetscribe/shared';
import { ApiClientError } from '../api/client';
import { getMeetingDetail, stopAndAnalyzeMeeting } from '../api/meetings';
import { fetchHandoverContext, updatePromise } from '../api/promises';
import { formatTimestampMs } from '../audio/pcmUtils';
import { FloatingCompanionButton } from '../components/FloatingCompanionButton';
import { HandoverDrawer } from '../components/HandoverDrawer';
import { HealthMonitorPanel } from '../components/HealthMonitorPanel';
import { HighlightsPanel, type HighlightItem } from '../components/HighlightsPanel';
import { LayoutShell } from '../components/LayoutShell';
import { StatusBadge } from '../components/StatusBadge';
import { TranscriptList, type TranscriptLineItem } from '../components/TranscriptList';
import { useAuth } from '../hooks/useAuth';
import { useLiveTranscription } from '../hooks/useLiveTranscription';

function VuMeter({ label, level, active }: { label: string; level: number; active: boolean }) {
  const pct = Math.min(100, Math.round(level * 100));
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="flex items-center justify-between text-xs text-slate-300">
        <span>{label}</span>
        <span className="font-mono text-[11px] text-slate-400">
          {active ? `${pct}%` : 'Inactive'}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-800">
        <div
          className="h-full rounded-full bg-indigo-500 transition-all duration-75"
          style={{ width: `${active ? pct : 0}%` }}
        />
      </div>
    </div>
  );
}

export function LiveMeetingPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { accessToken } = useAuth();
  const [detail, setDetail] = useState<MeetingDetailDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [highlightNote, setHighlightNote] = useState('');
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<string | null>(null);
  const [handover, setHandover] = useState<HandoverContextResponse | null>(null);
  const [handoverLoading, setHandoverLoading] = useState(false);

  useEffect(() => {
    if (!accessToken || !id) return;
    let cancelled = false;

    getMeetingDetail(accessToken, id)
      .then((res) => {
        if (cancelled) return;
        setDetail(res);
        setLoadError(null);
        void fetchHandoverContext(accessToken, res.meeting.seriesId)
          .then((ctx) => {
            if (!cancelled) setHandover(ctx);
          })
          .catch(() => undefined)
          .finally(() => {
            if (!cancelled) setHandoverLoading(false);
          });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof ApiClientError ? err.message : 'Unable to load meeting.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, id]);

  const initialSegments = useMemo<TranscriptLineItem[]>(() => {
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

  const live = useLiveTranscription({
    meetingId: id ?? '',
    accessToken,
    languageCode: detail?.meeting.languageCode ?? 'multi',
    captureMode: detail?.meeting.captureMode ?? 'mic_and_tab',
    initialSegments,
    initialHighlights: detail?.highlights,
    initialQuestions: detail?.questions,
  });

  async function handleStopAndSummarize() {
    if (!accessToken || !id) return;
    await live.stop();
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      await stopAndAnalyzeMeeting(accessToken, id);
      void navigate(`/meetings/${id}`);
    } catch (err) {
      setAnalysisError(
        err instanceof ApiClientError ? err.message : 'Failed to generate post-meeting summary.',
      );
    } finally {
      setAnalyzing(false);
    }
  }

  function handleJumpToHighlight(item: HighlightItem) {
    if (item.transcriptSegmentId) {
      setHighlightedSegmentId(item.transcriptSegmentId);
      return;
    }
    const nearest = live.segments.find((s) => s.endMs >= item.timestampMs) ?? live.segments[0];
    if (nearest) {
      setHighlightedSegmentId(nearest.id);
    }
  }

  async function handleFulfillHandoverPromise(promiseId: string) {
    if (!accessToken || !id) return;
    await updatePromise(accessToken, promiseId, {
      status: 'fulfilled',
      fulfilledMeetingId: id,
    });
    setHandover((prev) =>
      prev ? { ...prev, openPromises: prev.openPromises.filter((p) => p.id !== promiseId) } : null,
    );
  }

  return (
    <LayoutShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            to={id ? `/meetings/${id}` : '/'}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Meeting Notes
          </Link>

          <StatusBadge
            label={
              analyzing
                ? 'Analyzing with Gemini...'
                : live.phase === 'recording'
                  ? `Live · ${live.sttProvider ?? 'STT'}`
                  : live.phase.toUpperCase()
            }
            variant={analyzing || live.phase === 'paused' ? 'warn' : 'ok'}
          />
        </div>

        {loading && <p className="text-sm text-slate-400">Loading meeting studio...</p>}

        {(loadError || live.error || analysisError) && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200"
          >
            {loadError ?? analysisError ?? live.error}
          </div>
        )}

        {detail && (
          <>
            <HandoverDrawer
              context={handover}
              loading={handoverLoading}
              onFulfillPromise={handleFulfillHandoverPromise}
              defaultExpanded={false}
            />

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
                        Open {formatMeetingProviderLabel(detail.meeting.meetingProvider)}
                      </a>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Note-Taker Companion · Language: {detail.meeting.languageCode} · Capture:{' '}
                    {detail.meeting.captureMode}
                  </p>
                </div>

                <div className="font-mono text-2xl font-bold text-slate-100">
                  {formatTimestampMs(live.elapsedSeconds * 1000)}
                </div>
              </div>

              {detail.meeting.captureMode === 'mic_and_tab' && live.phase === 'idle' && (
                <div className="mt-4 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 text-xs text-indigo-200">
                  <div className="flex items-center gap-2 font-medium">
                    <MonitorSpeaker className="h-4 w-4 shrink-0" />
                    <span>Chrome / Edge Tab Audio Tip</span>
                  </div>
                  <p className="mt-1 text-indigo-200/90">
                    When you click Start Recording, allow microphone access, then select your
                    meeting tab (Google Meet / Zoom Web / Teams) and make sure{' '}
                    <strong>Share tab audio</strong> is checked.
                  </p>
                </div>
              )}

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <VuMeter
                  label="Microphone (You)"
                  level={live.levels.mic}
                  active={live.phase === 'recording'}
                />
                <VuMeter
                  label="Shared Meeting Tab"
                  level={live.levels.tab}
                  active={
                    live.phase === 'recording' && detail.meeting.captureMode === 'mic_and_tab'
                  }
                />
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                {(live.phase === 'idle' || live.phase === 'stopped') && !analyzing && (
                  <button
                    type="button"
                    onClick={() => void live.start()}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
                  >
                    <Mic className="h-4 w-4" />
                    {live.phase === 'stopped' ? 'Resume New Stream' : 'Start Recording'}
                  </button>
                )}

                {live.phase === 'connecting' && (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-slate-300 opacity-70"
                  >
                    Connecting audio stream...
                  </button>
                )}

                {live.phase === 'recording' && (
                  <button
                    type="button"
                    onClick={live.pause}
                    className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/25"
                  >
                    <Pause className="h-4 w-4" />
                    Pause
                  </button>
                )}

                {live.phase === 'paused' && (
                  <button
                    type="button"
                    onClick={live.resume}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
                  >
                    <Play className="h-4 w-4" />
                    Resume
                  </button>
                )}

                {(live.phase === 'recording' || live.phase === 'paused') && (
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={() => void handleStopAndSummarize()}
                    className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500 disabled:opacity-60"
                  >
                    <Square className="h-4 w-4" />
                    Stop &amp; Summarize
                  </button>
                )}

                {live.phase === 'stopped' && live.segments.length > 0 && !analyzing && (
                  <button
                    type="button"
                    onClick={() => void handleStopAndSummarize()}
                    className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-4 py-2 text-sm font-medium text-emerald-200 hover:bg-emerald-500/25"
                  >
                    <Sparkles className="h-4 w-4" />
                    Generate Summary &amp; Notes
                  </button>
                )}

                <FloatingCompanionButton
                  title={detail.meeting.title}
                  platformLabel={formatMeetingProviderLabel(detail.meeting.meetingProvider)}
                  meetingUrl={detail.meeting.meetingUrl}
                  phase={live.phase}
                  elapsedSeconds={live.elapsedSeconds}
                  segments={live.segments}
                  health={live.health}
                  analyzing={analyzing}
                  onStart={() => void live.start()}
                  onPause={live.pause}
                  onResume={live.resume}
                  onBookmark={() =>
                    live.createHighlight('Important', highlightNote.trim() || undefined)
                  }
                  onStopAndSummarize={() => void handleStopAndSummarize()}
                />

                {analyzing && (
                  <span className="inline-flex items-center gap-2 text-xs text-amber-300">
                    <Sparkles className="h-4 w-4 animate-pulse" />
                    Generating summary, evidence-linked decisions, and action items...
                  </span>
                )}

                {live.recordingBlobUrl && (
                  <a
                    href={live.recordingBlobUrl}
                    download={`${detail.meeting.title.replace(/[^a-z0-9-_]+/gi, '_')}.webm`}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Audio (.webm)
                  </a>
                )}
              </div>

              {/* 1-Click Smart Highlights Bar */}
              {(live.phase === 'recording' || live.phase === 'paused') && (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
                  <input
                    type="text"
                    value={highlightNote}
                    onChange={(e) => setHighlightNote(e.target.value)}
                    placeholder="Optional bookmark note..."
                    className="min-w-52 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-400"
                  />
                  {(['Key Point', 'Decision', 'Follow-up'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        live.createHighlight(preset, highlightNote);
                        setHighlightNote('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20"
                    >
                      <Bookmark className="h-3 w-3" />
                      {preset}
                    </button>
                  ))}
                </div>
              )}
            </section>

            <div className="grid gap-6 lg:grid-cols-3">
              <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-lg lg:col-span-2">
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-white">
                    Live Transcript ({live.segments.length})
                  </h2>
                  <span className="text-xs text-slate-400">
                    Click the pencil icon next to any speaker to rename them
                  </span>
                </div>

                <TranscriptList
                  segments={live.segments}
                  interim={live.interim}
                  highlightedSegmentId={highlightedSegmentId}
                  onRenameSpeaker={live.renameSpeaker}
                />
              </section>

              <div className="space-y-6">
                <HealthMonitorPanel
                  health={live.health}
                  questions={live.questions}
                  onJumpToSegment={setHighlightedSegmentId}
                />
                <HighlightsPanel
                  highlights={live.highlights}
                  onJumpToHighlight={handleJumpToHighlight}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </LayoutShell>
  );
}
