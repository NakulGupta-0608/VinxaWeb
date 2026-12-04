import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  ExternalLink,
  Pause,
  PictureInPicture2,
  Play,
  ShieldOff,
  Sparkles,
  X,
} from 'lucide-react';
import type { RecordingLifecycleState, WsHealthUpdateEvent } from '@meetscribe/shared';
import { formatTimestampMs } from '../audio/pcmUtils';
import type { LiveSessionPhase } from '../hooks/useLiveTranscription';
import { RecordingLedIndicator } from './RecordingLedIndicator';
import type { TranscriptLineItem } from './TranscriptList';

interface DocumentPictureInPictureApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

interface FloatingCompanionButtonProps {
  title: string;
  platformLabel: string;
  meetingUrl: string | null;
  phase: LiveSessionPhase;
  recordingState: RecordingLifecycleState;
  elapsedSeconds: number;
  segments: TranscriptLineItem[];
  health: Omit<WsHealthUpdateEvent, 'type'> | null;
  analyzing: boolean;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onRevokeConsent: () => void;
  onBookmark: () => void;
  onStopAndSummarize: () => void;
}

function getDocumentPiP(): DocumentPictureInPictureApi | null {
  const win = window as Window & { documentPictureInPicture?: DocumentPictureInPictureApi };
  return win.documentPictureInPicture ?? null;
}

function copyStylesToWindow(sourceDoc: Document, targetDoc: Document): void {
  const styleNodes = sourceDoc.querySelectorAll('style, link[rel="stylesheet"]');
  styleNodes.forEach((node) => {
    targetDoc.head.appendChild(node.cloneNode(true));
  });
  targetDoc.body.className = 'bg-slate-950 text-slate-100 antialiased';
}

export function FloatingCompanionButton(props: FloatingCompanionButtonProps) {
  const {
    title,
    platformLabel,
    meetingUrl,
    phase,
    recordingState,
    elapsedSeconds,
    segments,
    health,
    analyzing,
    onStart,
    onPause,
    onResume,
    onRevokeConsent,
    onBookmark,
    onStopAndSummarize,
  } = props;

  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const [pipError, setPipError] = useState<string | null>(null);

  const isSupported = typeof window !== 'undefined' && getDocumentPiP() !== null;

  useEffect(() => {
    if (!pipWindow) return;
    const handleClose = () => {
      setPipWindow(null);
      setMountNode(null);
    };
    pipWindow.addEventListener('pagehide', handleClose);
    return () => {
      pipWindow.removeEventListener('pagehide', handleClose);
      if (!pipWindow.closed) {
        pipWindow.close();
      }
    };
  }, [pipWindow]);

  async function handleTogglePiP() {
    setPipError(null);
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
      setPipWindow(null);
      setMountNode(null);
      return;
    }

    const api = getDocumentPiP();
    if (!api) {
      setPipError(
        'Always-on-top Picture-in-Picture requires Chrome/Edge 116+ (or use the MeetScribe Chrome/Edge Side-Panel extension).',
      );
      return;
    }

    try {
      const win = await api.requestWindow({ width: 390, height: 540 });
      copyStylesToWindow(document, win.document);
      const container = win.document.createElement('div');
      container.className = 'p-3';
      win.document.body.appendChild(container);
      setPipWindow(win);
      setMountNode(container);
    } catch (err) {
      setPipError(err instanceof Error ? err.message : 'Unable to open floating companion.');
    }
  }

  const latestSegments = segments.slice(-6);

  return (
    <>
      <div className="inline-flex flex-col items-start gap-1">
        <button
          type="button"
          onClick={() => void handleTogglePiP()}
          title={
            isSupported
              ? 'Keep MeetScribe floating on top of your Google Meet / Zoom / Teams tab'
              : 'Requires Chrome/Edge 116+ Document Picture-in-Picture'
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-medium text-indigo-200 transition hover:bg-indigo-500/20"
        >
          <PictureInPicture2 className="h-4 w-4" />
          {pipWindow ? 'Close Floating Companion' : 'Pop Out On-Top Companion'}
        </button>
        {pipError && <p className="text-[11px] text-amber-300">{pipError}</p>}
      </div>

      {mountNode &&
        createPortal(
          <div className="flex min-h-[490px] flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-3 text-slate-100">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <RecordingLedIndicator state={recordingState} compact />
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300">
                      {platformLabel}
                    </span>
                    <span className="font-mono text-xs font-semibold text-white">
                      {formatTimestampMs(elapsedSeconds * 1000)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs font-semibold text-white">{title}</p>
                </div>

                <button
                  type="button"
                  onClick={() => pipWindow?.close()}
                  aria-label="Close floating companion"
                  className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {phase === 'idle' && (
                  <button
                    type="button"
                    onClick={onStart}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    Start Note-Taking
                  </button>
                )}
                {phase === 'recording' && (
                  <button
                    type="button"
                    onClick={onPause}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </button>
                )}
                {phase === 'paused' && (
                  <button
                    type="button"
                    onClick={onResume}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </button>
                )}
                {(phase === 'recording' || phase === 'paused') && (
                  <>
                    <button
                      type="button"
                      onClick={onBookmark}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1.5 text-xs font-medium text-indigo-200"
                    >
                      <Bookmark className="h-3.5 w-3.5" />
                      Highlight
                    </button>
                    <button
                      type="button"
                      disabled={analyzing}
                      onClick={onStopAndSummarize}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {analyzing ? 'Summarizing...' : 'Stop & Summarize'}
                    </button>
                    <button
                      type="button"
                      onClick={onRevokeConsent}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-200"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      Revoke
                    </button>
                  </>
                )}
              </div>

              {health && (
                <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-300">
                  <span>Balance: {health.balanceScore}%</span>
                  <span>Unanswered Qs: {health.unansweredQuestionsCount}</span>
                </div>
              )}

              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {latestSegments.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Waiting for speech from mic / meeting tab...
                  </p>
                ) : (
                  latestSegments.map((seg) => (
                    <div
                      key={seg.id}
                      className="rounded-lg border border-slate-800/80 bg-slate-950/60 p-2 text-xs"
                    >
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span className="font-semibold text-indigo-300">{seg.displayName}</span>
                        <span className="font-mono">{formatTimestampMs(seg.startMs)}</span>
                      </div>
                      <p className="mt-0.5 text-slate-200">{seg.text}</p>
                    </div>
                  ))
                )}
              </div>
            </div>

            {meetingUrl && (
              <a
                href={meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                <ExternalLink className="h-3 w-3" />
                Focus Meeting Link
              </a>
            )}
          </div>,
          mountNode,
        )}
    </>
  );
}
