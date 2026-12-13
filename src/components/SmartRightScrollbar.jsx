import React, { useEffect, useRef, useState } from 'react';

/**
 * MIRVA — SmartRightScrollbar
 * Strictly bounded below the top header and above the bottom navigation bar on document lists.
 * Completely hidden on Settings (root & sub-pages) and Splash screen.
 */
export function SmartRightScrollbar({ scrollContainerRef, visible = false }) {
  const [thumbStyle, setThumbStyle] = useState({ topPct: 0, heightPct: 18, active: false, canScroll: false });
  const hideTimerRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!visible || !el) {
      setThumbStyle((prev) => (prev.active || prev.canScroll ? { ...prev, active: false, canScroll: false } : prev));
      return undefined;
    }

    const update = (reveal) => {
      const scrollHeight = el.scrollHeight || 1;
      const clientHeight = el.clientHeight || 1;
      const maxScroll = Math.max(0, scrollHeight - clientHeight);
      if (maxScroll <= 40) {
        setThumbStyle((prev) => (prev.canScroll ? { ...prev, canScroll: false, active: false } : prev));
        return;
      }

      const ratio = Math.max(0, Math.min(1, el.scrollTop / maxScroll));
      const heightPct = Math.max(12, Math.min(45, (clientHeight / scrollHeight) * 100));
      const topPct = ratio * (100 - heightPct);

      setThumbStyle({
        topPct,
        heightPct,
        canScroll: true,
        active: reveal,
      });

      if (reveal) {
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = window.setTimeout(() => {
          setThumbStyle((prev) => ({ ...prev, active: false }));
        }, 1200);
      }
    };

    const onScroll = () => {
      if (rafRef.current) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        update(true);
      });
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    update(false);

    return () => {
      el.removeEventListener('scroll', onScroll);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, [scrollContainerRef, visible]);

  if (!visible || !thumbStyle.canScroll) return null;

  return (
    <div
      dir="ltr"
      aria-hidden="true"
      data-testid="smart-right-scrollbar"
      style={{
        top: 'calc(env(safe-area-inset-top, 0px) + 74px)',
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)',
      }}
      className={`pointer-events-none fixed right-1.5 z-30 w-1.5 rounded-full transition-opacity duration-300 select-none ${
        thumbStyle.active ? 'opacity-90' : 'opacity-0'
      }`}
    >
      <div
        style={{
          top: `${thumbStyle.topPct.toFixed(2)}%`,
          height: `${thumbStyle.heightPct.toFixed(2)}%`,
        }}
        className="absolute inset-x-0 rounded-full bg-[#DC2626]/75 dark:bg-[#DC2626]/85 shadow-sm"
      />
    </div>
  );
}
