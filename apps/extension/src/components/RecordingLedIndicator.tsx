import type { RecordingLifecycleState } from '@meetscribe/shared';

const STATE_CONFIG: Record<
  RecordingLifecycleState,
  {
    label: string;
    dotClass: string;
    pillClass: string;
    blink: boolean;
  }
> = {
  RECORDING: {
    label: 'Recording',
    dotClass: 'bg-rose-500',
    pillClass: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
    blink: true,
  },
  PAUSED: {
    label: 'Paused',
    dotClass: 'bg-amber-400',
    pillClass: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
    blink: false,
  },
  CONSENT_PENDING: {
    label: 'Consent Pending',
    dotClass: 'bg-sky-400',
    pillClass: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
    blink: false,
  },
  ERROR: {
    label: 'Recording Error',
    dotClass: 'bg-rose-600',
    pillClass: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
    blink: false,
  },
  STOPPED: {
    label: 'Not Recording',
    dotClass: 'bg-slate-500',
    pillClass: 'border-slate-700 bg-slate-900 text-slate-300',
    blink: false,
  },
  IDLE: {
    label: 'Not Recording',
    dotClass: 'bg-slate-500',
    pillClass: 'border-slate-700 bg-slate-900 text-slate-300',
    blink: false,
  },
};

export function RecordingLedIndicator({
  state,
  compact = false,
}: {
  state: RecordingLifecycleState;
  compact?: boolean;
}) {
  const cfg = STATE_CONFIG[state];

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label={`Recording state: ${cfg.label}`}
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${cfg.pillClass} ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
        {cfg.blink && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-80 motion-reduce:hidden" />
        )}
        <span
          className={`relative inline-flex h-2 w-2 rounded-full ${cfg.dotClass} ${
            cfg.blink ? 'motion-reduce:opacity-100' : ''
          }`}
        />
      </span>
      <span>{cfg.label}</span>
    </span>
  );
}
