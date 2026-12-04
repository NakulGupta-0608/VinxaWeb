import { Activity, HelpCircle } from 'lucide-react';
import type { MeetingQuestionDto, WsHealthUpdateEvent } from '@meetscribe/shared';
import { formatTimestampMs } from '../audio/pcmUtils';
import { StatusBadge } from './StatusBadge';

export interface HealthQuestionItem {
  id: string;
  segmentId: string | null;
  askedBy: string;
  text: string;
  status: MeetingQuestionDto['status'];
}

interface HealthMonitorPanelProps {
  health: Omit<WsHealthUpdateEvent, 'type'> | null;
  questions: HealthQuestionItem[];
  onJumpToSegment?: (segmentId: string) => void;
  onUpdateQuestionStatus?: (questionId: string, status: MeetingQuestionDto['status']) => void;
}

export function HealthMonitorPanel({
  health,
  questions,
  onJumpToSegment,
  onUpdateQuestionStatus,
}: HealthMonitorPanelProps) {
  const balanceScore = health?.balanceScore ?? 100;
  const balanceVariant = balanceScore >= 70 ? 'ok' : balanceScore >= 40 ? 'warn' : 'error';
  const balanceLabel =
    !health || health.totalSpeakingMs === 0
      ? 'Waiting for speech'
      : balanceScore >= 70
        ? 'Balanced'
        : balanceScore >= 40
          ? 'Skewed'
          : 'Monologue';

  const unansweredCount = questions.filter((q) => q.status === 'unanswered').length;

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-lg">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-white">Meeting Health Monitor</h2>
        </div>
        <StatusBadge label={`${balanceScore}% · ${balanceLabel}`} variant={balanceVariant} />
      </div>

      <div className="mt-4 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Speaking Time Distribution</span>
          <span>
            {health ? `${formatTimestampMs(health.totalSpeakingMs)} total` : '00:00 total'}
          </span>
        </div>

        {!health || health.speakers.length === 0 ? (
          <p className="text-xs text-slate-500">Speaking share appears as turns finalize.</p>
        ) : (
          <div className="space-y-2">
            {health.speakers.map((speaker) => (
              <div key={speaker.speakerKey} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{speaker.displayName}</span>
                  <span className="font-mono text-slate-400">
                    {speaker.sharePercent}% ({formatTimestampMs(speaker.speakingMs)})
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      speaker.speakerKey === 'you' ? 'bg-indigo-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${speaker.sharePercent}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-slate-800 pt-4">
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
            <HelpCircle className="h-3.5 w-3.5 text-amber-300" />
            Questions ({questions.length})
          </span>
          <StatusBadge
            label={`${unansweredCount} open`}
            variant={unansweredCount === 0 ? 'ok' : 'warn'}
          />
        </div>

        {questions.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No questions detected yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {questions.map((q) => (
              <li
                key={q.id}
                className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-slate-200">{q.askedBy}</span>
                  {onUpdateQuestionStatus ? (
                    <select
                      aria-label={`Question status: ${q.text}`}
                      value={q.status}
                      onChange={(e) =>
                        onUpdateQuestionStatus(q.id, e.target.value as MeetingQuestionDto['status'])
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-200 outline-none"
                    >
                      <option value="unanswered">unanswered</option>
                      <option value="answered">answered</option>
                      <option value="deferred">deferred</option>
                    </select>
                  ) : (
                    <StatusBadge
                      label={q.status}
                      variant={q.status === 'answered' ? 'ok' : 'warn'}
                    />
                  )}
                </div>
                <p className="mt-1 text-slate-300">{q.text}</p>
                {q.segmentId && onJumpToSegment && (
                  <button
                    type="button"
                    onClick={() => onJumpToSegment(q.segmentId!)}
                    className="mt-1.5 text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    Jump to question →
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
