import React, { useEffect, useRef, useState } from 'react';

/**
 * MIRVA — SmartRightScrollbar
 * Slim 2.5px crimson scrollbar thumb with smooth rounded caps.
 * Dynamically anchors its top bound strictly below `[data-scrollbar-top-anchor="true"]`
 * (e.g. the `مجلدات الجهاز` section header in My Library) and above the bottom navigation bar,
 * so the thumb NEVER rises into filter pills, tabs, or top headers.
 * Completely hidden on Settings (root & sub-pages) and Splash screen.
 */
export function SmartRightScrollbar({ scrollContainerRef, visible = false }) {
  const [thumbStyle, setThumbStyle] = useState({
    topPct: 0,
    heightPct: 18,
    trackTopPx: null,
    trackBottomPx: 84,
    active: false,
    canScroll: false,
  });
  const hideTimerRef = useRef(null);
  const rafRef = useRef(null);

  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!visible || !el) {
      setThumbStyle((prev) =>
        prev.active || prev.canScroll ? { ...prev, active: false, canScroll: false } : prev
      );
      return undefined;
    }

    const computeBounds = () => {
      const elRect = el.getBoundingClientRect();
      const baseTop = Math.max(74, Math.ceil(elRect.top + 8));
      const winH = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
      const baseBottom = Math.max(16, Math.ceil(winH - elRect.bottom + 8));

      // Anchor strictly below `مجلدات الجهاز` (or any explicit top anchor inside the scroll container)
      const anchor = el.querySelector('[data-scrollbar-top-anchor="true"]');
      let resolvedTop = baseTop;
      if (anchor) {
        const aRect = anchor.getBoundingClientRect();
        // Keep track top below the section header whenever it sits below the container's top edge
        resolvedTop = Math.max(baseTop, Math.ceil(aRect.bottom + 6));
      }
      // Ensure at least 80px of usable track height
      const maxAllowedTop = Math.max(baseTop, winH - baseBottom - 80);
      return {
        trackTopPx: Math.min(resolvedTop, maxAllowedTop),
        trackBottomPx: baseBottom,
      };
    };

    const update = (reveal) => {
      const scrollHeight = el.scrollHeight || 1;
      const clientHeight = el.clientHeight || 1;
      const maxScroll = Math.max(0, scrollHeight - clientHeight);
      if (maxScroll <= 40) {
        setThumbStyle((prev) =>
          prev.canScroll ? { ...prev, canScroll: false, active: false } : prev
        );
        return;
      }

      const { trackTopPx, trackBottomPx } = computeBounds();
      const ratio = Math.max(0, Math.min(1, el.scrollTop / maxScroll));
      const heightPct = Math.max(10, Math.min(40, (clientHeight / scrollHeight) * 100));
      const topPct = ratio * (100 - heightPct);

      setThumbStyle({
        topPct,
        heightPct,
        trackTopPx,
        trackBottomPx,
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

    const onLayoutChange = () => {
      if (rafRef.current) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        update(false);
      });
    };

    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onLayoutChange, { passive: true });

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onLayoutChange) : null;
    ro?.observe(el);

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(onLayoutChange)
        : null;
    mo?.observe(el, { childList: true, subtree: true });

    update(false);

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onLayoutChange);
      ro?.disconnect();
      mo?.disconnect();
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
        top:
          thumbStyle.trackTopPx !== null
            ? `${thumbStyle.trackTopPx}px`
            : 'calc(env(safe-area-inset-top, 0px) + 74px)',
        bottom:
          thumbStyle.trackBottomPx !== null
            ? `${Math.max(thumbStyle.trackBottomPx, 84)}px`
            : 'calc(env(safe-area-inset-bottom, 0px) + 84px)',
        width: '2.5px',
      }}
      className={`pointer-events-none fixed right-1 z-30 rounded-full transition-opacity duration-300 select-none ${
        thumbStyle.active ? 'opacity-90' : 'opacity-0'
      }`}
    >
      <div
        style={{
          top: `${thumbStyle.topPct.toFixed(2)}%`,
          height: `${thumbStyle.heightPct.toFixed(2)}%`,
          width: '2.5px',
        }}
        className="absolute inset-x-0 rounded-full bg-[#DC2626]/80 dark:bg-[#DC2626]/90 shadow-xs"
      />
    </div>
  );
}
