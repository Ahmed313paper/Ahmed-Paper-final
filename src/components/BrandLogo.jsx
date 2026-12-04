import React from 'react';
import { APP_ICON_URL, APP_VERSION } from '../utils/toolsRegistry.js';

export function BrandLogo({ size = 'md', showIcon = false, showVersion = true, compact = false, className = '' }) {
  const sizeClasses = {
    sm: { word: 'text-[1.35rem]', copy: 'text-[10px]', icon: 'w-7 h-7' },
    md: { word: 'text-[1.7rem]', copy: 'text-xs', icon: 'w-8 h-8' },
    lg: { word: 'text-[2.1rem]', copy: 'text-sm', icon: 'w-10 h-10' },
  };
  const current = sizeClasses[size] || sizeClasses.md;

  return (
    <span className={`inline-flex items-center gap-2.5 select-none shrink-0 ${className}`}>
      {showIcon && (
        <span
          className={`${current.icon} rounded-lg bg-black border border-[#222226] overflow-hidden inline-flex items-center justify-center shrink-0 shadow-sm`}
        >
          <img
            src={APP_ICON_URL}
            alt="شعار AP"
            className="w-full h-full object-cover scale-110 contrast-125 brightness-105"
          />
        </span>
      )}

      {!compact && (
        <span
          dir="ltr"
          className="inline-flex items-baseline gap-1 leading-none whitespace-nowrap"
          aria-label="Ahmed's Paper"
        >
          <span
            className={`font-brand ${current.word} font-normal tracking-normal text-[#09090B] dark:text-[#FFFFFF] transition-colors`}
          >
            Ahmed&apos;s
          </span>
          <span
            className={`font-brand ${current.word} font-bold tracking-normal text-[#E52521]`}
          >
            Paper
          </span>
          <span
            className={`${current.copy} font-sans font-medium text-[#52525B] dark:text-[#A1A1AA] leading-none -ms-0.5`}
            aria-hidden="true"
          >
            ©
          </span>
        </span>
      )}

      {showVersion && (
        <span
          dir="ltr"
          className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide bg-black/[0.06] dark:bg-[#141416] text-[#52525B] dark:text-[#A1A1AA] border border-[#E5E7EB] dark:border-[#222226] leading-none"
        >
          {APP_VERSION}
        </span>
      )}
    </span>
  );
}
