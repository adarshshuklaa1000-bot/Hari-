import React from 'react';

interface LiveOnlineBadgeProps {
  onlineCount: number;
}

export function LiveOnlineBadge({ onlineCount }: LiveOnlineBadgeProps) {
  return (
    <div
      aria-label={`${onlineCount} online`}
      className="fixed bottom-3 left-3 z-40 inline-flex items-center gap-2 rounded-full border border-emerald-500/40 bg-slate-950/90 backdrop-blur-md px-3 py-1.5 text-white shadow-[0_6px_20px_rgba(0,0,0,0.35)] select-none pointer-events-none"
    >
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
      </span>
      <span className="text-xs font-extrabold font-mono-tabular leading-none">
        {onlineCount.toLocaleString()}
      </span>
      <span className="text-[11px] font-bold text-emerald-300 leading-none">
        Online
      </span>
    </div>
  );
}
