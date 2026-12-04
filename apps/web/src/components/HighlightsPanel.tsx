import { Bookmark, Trash2 } from 'lucide-react';
import { formatTimestampMs } from '../audio/pcmUtils';

export interface HighlightItem {
  id: string;
  transcriptSegmentId: string | null;
  label: string;
  note: string | null;
  timestampMs: number;
}

interface HighlightsPanelProps {
  highlights: HighlightItem[];
  onJumpToHighlight: (highlight: HighlightItem) => void;
  onDeleteHighlight?: (highlightId: string) => void;
}

export function HighlightsPanel({
  highlights,
  onJumpToHighlight,
  onDeleteHighlight,
}: HighlightsPanelProps) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
      <div className="flex items-center gap-2">
        <Bookmark className="h-4 w-4 text-amber-300" />
        <h2 className="text-sm font-semibold text-white">Smart Highlights ({highlights.length})</h2>
      </div>

      {highlights.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">
          No highlights bookmarked yet. Click Bookmark during recording to capture key moments.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {highlights.map((item) => (
            <li
              key={item.id}
              className="flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs"
            >
              <button
                type="button"
                onClick={() => onJumpToHighlight(item)}
                className="min-w-0 flex-1 text-left transition hover:text-amber-200"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-amber-300">
                    [{formatTimestampMs(item.timestampMs)}]
                  </span>
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-200">
                    {item.label}
                  </span>
                </div>
                {item.note && <p className="mt-1 text-slate-300">{item.note}</p>}
              </button>

              {onDeleteHighlight && (
                <button
                  type="button"
                  aria-label={`Delete highlight ${item.label}`}
                  onClick={() => onDeleteHighlight(item.id)}
                  className="rounded p-1 text-slate-400 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
