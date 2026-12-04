import { useEffect, useState, type FormEvent } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import type { SourceChannel } from '@meetscribe/shared';
import { formatTimestampMs } from '../audio/pcmUtils';

export interface TranscriptLineItem {
  id: string;
  speakerKey: string;
  displayName: string;
  sourceChannel: SourceChannel;
  text: string;
  startMs: number;
  endMs: number;
  detectedLanguage?: string | null;
}

export interface InterimTranscriptLine {
  speakerKey: string;
  displayName: string;
  sourceChannel: SourceChannel;
  text: string;
  startMs: number;
}

interface TranscriptListProps {
  segments: TranscriptLineItem[];
  interim?: InterimTranscriptLine | null;
  highlightedSegmentId?: string | null;
  onRenameSpeaker?: (speakerKey: string, newName: string) => Promise<void>;
}

export function TranscriptList({
  segments,
  interim,
  highlightedSegmentId,
  onRenameSpeaker,
}: TranscriptListProps) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!highlightedSegmentId) return;
    const el = document.getElementById(`segment-${highlightedSegmentId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedSegmentId]);

  async function submitRename(event: FormEvent, speakerKey: string) {
    event.preventDefault();
    if (!onRenameSpeaker || !draftName.trim()) return;
    setSaving(true);
    try {
      await onRenameSpeaker(speakerKey, draftName.trim());
      setEditingKey(null);
    } finally {
      setSaving(false);
    }
  }

  if (segments.length === 0 && !interim) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center">
        <p className="text-sm text-slate-300">No transcript lines yet.</p>
        <p className="mt-1 text-xs text-slate-500">
          Start speaking or playing meeting tab audio to see live diarized transcription.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {segments.map((segment) => {
        const isMic = segment.sourceChannel === 'mic';
        const isEditing = editingKey === segment.speakerKey;
        const isHighlighted = highlightedSegmentId === segment.id;

        return (
          <div
            key={segment.id}
            id={`segment-${segment.id}`}
            className={`rounded-xl border p-3.5 transition ${
              isHighlighted
                ? 'border-amber-400/70 bg-amber-500/10 ring-2 ring-amber-400/30'
                : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700/80'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {isEditing ? (
                  <form
                    onSubmit={(e) => void submitRename(e, segment.speakerKey)}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      autoFocus
                      maxLength={80}
                      className="rounded border border-indigo-500 bg-slate-900 px-2 py-0.5 text-xs text-white outline-none"
                    />
                    <button
                      type="submit"
                      disabled={saving}
                      aria-label="Save speaker name"
                      className="rounded bg-indigo-600 p-1 text-white hover:bg-indigo-500"
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      aria-label="Cancel rename"
                      className="rounded bg-slate-800 p-1 text-slate-300 hover:bg-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </form>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ${
                      isMic
                        ? 'bg-indigo-500/15 text-indigo-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {segment.displayName}
                    {onRenameSpeaker && (
                      <button
                        type="button"
                        aria-label={`Rename ${segment.displayName}`}
                        onClick={() => {
                          setEditingKey(segment.speakerKey);
                          setDraftName(segment.displayName);
                        }}
                        className="text-slate-400 hover:text-white"
                      >
                        <Pencil className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </span>
                )}

                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400 uppercase">
                  {segment.sourceChannel}
                </span>

                {segment.detectedLanguage && (
                  <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[10px] text-slate-400">
                    {segment.detectedLanguage}
                  </span>
                )}
              </div>

              <span className="font-mono text-xs text-slate-400">
                [{formatTimestampMs(segment.startMs)}]
              </span>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-slate-100">{segment.text}</p>
          </div>
        );
      })}

      {interim && (
        <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-indigo-300">
              {interim.displayName} · listening...
            </span>
            <span className="font-mono text-xs text-slate-400">
              [{formatTimestampMs(interim.startMs)}]
            </span>
          </div>
          <p className="mt-1.5 text-sm italic text-slate-300">{interim.text}</p>
        </div>
      )}
    </div>
  );
}
