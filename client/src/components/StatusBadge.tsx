import React from 'react';

const STYLE_MAP: Record<string, string> = {
  VERIFIED: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
  ACTIVE: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
  APPROVED: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
  MATCHED: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
  OTC: 'bg-teal-500/12 text-teal-300 border-teal-500/30',

  OPEN: 'bg-sky-500/15 text-sky-300 border-sky-400/35',
  UNDER_REVIEW: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
  PENDING: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
  REUPLOAD_REQUIRED: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
  SCHEDULE_H: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
  SCHEDULE_H1: 'bg-orange-500/15 text-orange-200 border-orange-400/35',

  REJECTED: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  SUSPENDED: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  BANNED: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  BLOCKED: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  FLAGGED: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  SCHEDULE_X: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
  CONTROLLED: 'bg-purple-500/15 text-purple-200 border-purple-400/35',

  EXPIRED: 'bg-slate-800/80 text-slate-400 border-slate-700/60',
  CLOSED: 'bg-slate-800/80 text-slate-400 border-slate-700/60',
};

const LIVE_DOT_STATES = new Set(['OPEN', 'MATCHED', 'VERIFIED', 'ACTIVE']);

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({
  value,
  className = '',
}) => {
  const style = STYLE_MAP[value] || 'bg-slate-800/80 text-slate-300 border-slate-700/70';
  const hasDot = LIVE_DOT_STATES.has(value);
  const dotColor =
    value === 'OPEN'
      ? 'bg-sky-400 animate-pulse'
      : value === 'MATCHED' || value === 'VERIFIED' || value === 'ACTIVE'
        ? 'bg-emerald-400'
        : 'bg-slate-400';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${style} ${className}`}
    >
      {hasDot && <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />}
      {value.replace(/_/g, ' ')}
    </span>
  );
};
