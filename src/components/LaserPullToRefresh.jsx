import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import {
  triggerHaptic,
  hasOpenModalDialog,
  PTR_THRESHOLD_PX,
  PTR_MAX_PULL_PX,
  computePullProgress,
} from '../utils/useIsInstalledApp.js';

export { PTR_THRESHOLD_PX, PTR_MAX_PULL_PX, computePullProgress };

function isInteractiveScrollTarget(target) {
  if (!target || typeof target.closest !== 'function') return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [data-no-ptr="true"]'
    )
  );
}

/**
 * Custom OLED Crimson-Red "Laser Scanner Line" Pull-to-Refresh.
 * Strictly active ONLY when enabled (Home & Account screens) and scrolled to top (scrollTop === 0).
 * Uses passive touch listeners so normal scrolling never lags.
 */
export function LaserPullToRefresh({ enabled = false, onRefresh, scrollContainerRef = null }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState('idle'); // 'idle' | 'pulling' | 'armed' | 'syncing' | 'done'
  const [pullState, setPullState] = useState({ distance: 0, progress: 0, reached: false });

  const startYRef = useRef(null);
  const startXRef = useRef(null);
  const trackingRef = useRef(false);
  const armedHapticFiredRef = useRef(false);
  const phaseRef = useRef('idle');
  const pullStateRef = useRef(pullState);
  const onRefreshRef = useRef(onRefresh);
  const scrollContainerRefLatest = useRef(scrollContainerRef);
  const doneTimerRef = useRef(null);

  phaseRef.current = phase;
  pullStateRef.current = pullState;
  onRefreshRef.current = onRefresh;
  scrollContainerRefLatest.current = scrollContainerRef;

  useEffect(() => {
    if (!enabled) {
      trackingRef.current = false;
      startYRef.current = null;
      startXRef.current = null;
      armedHapticFiredRef.current = false;
      if (phaseRef.current !== 'syncing') {
        setPhase('idle');
        setPullState({ distance: 0, progress: 0, reached: false });
      }
      return undefined;
    }

    const getScrollTop = () => {
      const containerEl = scrollContainerRefLatest.current?.current;
      if (containerEl) {
        return containerEl.scrollTop || 0;
      }
      return (
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0
      );
    };

    const handleTouchStart = (e) => {
      if (phaseRef.current === 'syncing') return;
      if (e.touches.length !== 1) return;
      if (getScrollTop() > 0) return;
      if (hasOpenModalDialog(document)) return;
      if (isInteractiveScrollTarget(e.target)) return;

      startYRef.current = e.touches[0].clientY;
      startXRef.current = e.touches[0].clientX;
      trackingRef.current = true;
      armedHapticFiredRef.current = false;
    };

    const handleTouchMove = (e) => {
      if (!trackingRef.current || startYRef.current === null || e.touches.length !== 1) return;

      // Cancel if page scrolled away from very top
      if (getScrollTop() > 0) {
        trackingRef.current = false;
        setPhase('idle');
        setPullState({ distance: 0, progress: 0, reached: false });
        return;
      }

      const deltaY = e.touches[0].clientY - startYRef.current;
      const deltaX = Math.abs(e.touches[0].clientX - (startXRef.current ?? 0));

      // Ignore upward scroll or horizontal swipe gestures
      if (deltaY <= 4 || deltaX > deltaY * 1.15) {
        if (pullStateRef.current.distance > 0) {
          setPhase('idle');
          setPullState({ distance: 0, progress: 0, reached: false });
        }
        return;
      }

      const next = computePullProgress(deltaY);
      setPullState(next);

      if (next.reached) {
        if (!armedHapticFiredRef.current) {
          armedHapticFiredRef.current = true;
          triggerHaptic(12);
        }
        setPhase('armed');
      } else {
        armedHapticFiredRef.current = false;
        setPhase('pulling');
      }
    };

    const handleTouchEnd = async () => {
      if (!trackingRef.current) return;
      trackingRef.current = false;
      startYRef.current = null;
      startXRef.current = null;

      const wasArmed = pullStateRef.current.reached && phaseRef.current === 'armed';
      if (!wasArmed) {
        setPhase('idle');
        setPullState({ distance: 0, progress: 0, reached: false });
        return;
      }

      if (doneTimerRef.current) {
        window.clearTimeout(doneTimerRef.current);
        doneTimerRef.current = null;
      }

      setPhase('syncing');
      setPullState({ distance: 46, progress: 1, reached: true });

      const started = Date.now();
      try {
        await onRefreshRef.current?.();
      } catch {
        // Soft sync handles its own error state silently
      }
      // Keep the laser sweep visible for at least 480ms so the user perceives the sync
      const elapsed = Date.now() - started;
      if (elapsed < 480) {
        await new Promise((resolve) => window.setTimeout(resolve, 480 - elapsed));
      }

      setPhase('done');
      doneTimerRef.current = window.setTimeout(() => {
        setPhase('idle');
        setPullState({ distance: 0, progress: 0, reached: false });
      }, 900);
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [enabled]);

  useEffect(() => {
    return () => {
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  const isVisible = phase !== 'idle' && (pullState.distance > 2 || phase === 'syncing' || phase === 'done');
  const containerHeight =
    phase === 'syncing' || phase === 'done'
      ? 46
      : phase === 'pulling' || phase === 'armed'
        ? Math.min(64, Math.max(0, pullState.distance * 0.72))
        : 0;

  const statusText =
    phase === 'syncing'
      ? t('ptrSyncing')
      : phase === 'done'
        ? t('ptrDone')
        : phase === 'armed'
          ? t('ptrRelease')
          : t('ptrPull');

  const beamWidthPct =
    phase === 'syncing' || phase === 'done'
      ? 100
      : Math.max(12, Math.round(pullState.progress * 100));

  const isActivelyPulling = phase === 'pulling' || phase === 'armed';

  return (
    <div
      data-testid="laser-ptr-indicator"
      data-ptr-phase={phase}
      aria-live="polite"
      aria-hidden={!isVisible}
      style={{ height: `${containerHeight}px` }}
      className={`relative shrink-0 z-20 w-full overflow-hidden bg-[#FAFAFA]/95 dark:bg-[#000000]/95 backdrop-blur-sm pointer-events-none select-none ${
        isActivelyPulling ? 'transition-none' : 'transition-[height] duration-200 ease-out'
      }`}
    >
      <div className="relative h-full w-full flex flex-col items-center justify-center px-4">
        {/* Top Glowing Crimson-Red Horizontal Laser Scanner Track (LTR for smooth left-to-right sweep in both AR & EN) */}
        <div
          dir="ltr"
          className="absolute top-0 inset-x-0 h-[3px] bg-black/5 dark:bg-white/5 overflow-hidden"
        >
          {phase === 'syncing' ? (
            <div className="ptr-laser-sweep absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-[#E52521] to-transparent shadow-[0_0_12px_rgba(229,37,33,0.95),0_0_24px_rgba(229,37,33,0.55)]" />
          ) : (
            <div
              style={{ width: `${beamWidthPct}%` }}
              className={`mx-auto h-full rounded-full transition-[width,background-color] duration-75 ${
                phase === 'done'
                  ? 'bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.85)]'
                  : 'bg-[#E52521] shadow-[0_0_12px_rgba(229,37,33,0.9),0_0_22px_rgba(229,37,33,0.5)]'
              }`}
            />
          )}
        </div>

        {/* Compact Bilingual Status Label */}
        {isVisible && (
          <div className="flex items-center gap-2 text-xs font-bold tracking-tight">
            {phase === 'done' ? (
              <span className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_8px_#10B981]" />
                <span>{statusText}</span>
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-2 ${
                  phase === 'armed' || phase === 'syncing'
                    ? 'text-[#DC2626]'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {phase === 'syncing' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC2626] shrink-0" />
                ) : (
                  <RefreshCw
                    style={{ transform: `rotate(${Math.round(pullState.progress * 180)}deg)` }}
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-75 ${
                      phase === 'armed' ? 'text-[#DC2626]' : 'text-[#DC2626]/75'
                    }`}
                  />
                )}
                <span>{statusText}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
