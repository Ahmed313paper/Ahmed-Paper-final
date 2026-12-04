import React from 'react';
import { Loader2 } from 'lucide-react';

export function ProgressBar({ percent = 0, label = 'جاري المعالجة...' }) {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5"
    >
      <div className="flex items-center justify-between gap-3 mb-2.5">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
          <Loader2 className="w-4 h-4 text-[#E52521] animate-spin shrink-0" />
          <span>{label}</span>
        </div>
        <span className="text-sm font-bold text-[#E52521] tabular-nums shrink-0">
          {safePercent}%
        </span>
      </div>
      <div className="w-full h-2.5 rounded-full bg-[#E5E7EB] dark:bg-[#141416] overflow-hidden">
        <div
          className="h-full bg-[#E52521] rounded-full transition-all duration-150 ease-out"
          style={{ width: `${safePercent}%` }}
        />
      </div>
    </div>
  );
}
