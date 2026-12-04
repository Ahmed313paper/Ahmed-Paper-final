import React, { useCallback, useEffect, useRef } from 'react';
import {
  FAST_SCROLLER_IDLE_MS,
  computePageFromScrubRatio,
  computeScrollTopFromRatio,
  computeScrubberRatio,
  resolveReaderPageAtViewport,
} from '../../utils/readerViewportEngine.js';
import { useI18n } from '../../utils/i18n.js';

const THUMB_HEIGHT = 48;
const PILL_TOUCH_DRAG_OFFSET_X = -14;
const PILL_TOUCH_DRAG_SCALE = 1.04;
const SCRUB_COMMIT_THROTTLE_MS = 90;

/**
 * Ahmed's Paper V3.0 — Right-Edge Vertical Fast-Scroller Thumb & Floating Page Pill
 * - Pinned to physical Right edge (`right: 10px`) inward so dragging never triggers OS back gestures.
 * - Bounded cleanly between top reader toolbar (`--ap-scrubber-top`) and bottom dock (`--ap-scrubber-bottom`)
 *   on both `[data-ios="true"]` and Android.
 * - Zero-rerender 60fps synchronization via DOM refs (`transform: translate3d(...)` and `textContent`) inside rAF.
 * - Fades in smoothly on scroll or handle grab/drag, and fades out gently after ~1.3s of inactivity.
 */
export default function VerticalFastScroller({
  scrollContainerRef,
  pageRefsMap,
  currentPage = 1,
  pageCount = 1,
  viewMode = 'continuous',
  isEditMode = false,
  onScrubPage,
  isVirtualScroll = false,
  getVirtualScrollMetrics,
  onVirtualScrollTo,
  onVirtualScrubEnd,
  virtualScrollSyncRef,
  onScrubStateChange,
}) {
  const { t } = useI18n();

  const trackRef = useRef(null);
  const railRef = useRef(null);
  const thumbRef = useRef(null);
  const pillRef = useRef(null);
  const pillTextRef = useRef(null);
  const pillTotalRef = useRef(null);

  const idleTimerRef = useRef(0);
  const draggingRef = useRef(false);
  const mouseHoveredRef = useRef(false);
  const visibleRef = useRef(false);

  const ratioRef = useRef(0);
  const displayPageRef = useRef(Math.max(1, Number(currentPage) || 1));
  const trackHeightRef = useRef(0);
  const currentPageRef = useRef(Math.max(1, Number(currentPage) || 1));
  const pageCountRef = useRef(Math.max(1, Number(pageCount) || 1));

  const domRafRef = useRef(0);
  const scrollRafRef = useRef(0);
  const dragRafRef = useRef(0);
  const pendingDragYRef = useRef(null);

  const lastCommittedScrubPageRef = useRef(Math.max(1, Number(currentPage) || 1));
  const lastCommitTsRef = useRef(0);

  currentPageRef.current = Math.max(1, Number(currentPage) || 1);
  pageCountRef.current = Math.max(1, Number(pageCount) || 1);

  const applyDomPositionNow = useCallback(() => {
    const trackEl = trackRef.current;
    const thumbEl = thumbRef.current;
    const pillEl = pillRef.current;
    const textEl = pillTextRef.current;
    const totalEl = pillTotalRef.current;

    const measuredTrackH =
      trackHeightRef.current > 0
        ? trackHeightRef.current
        : trackEl?.clientHeight || 0;

    const clampedRatio = Math.max(0, Math.min(1, ratioRef.current));
    const usableTrack = Math.max(0, measuredTrackH - THUMB_HEIGHT);
    const thumbY = measuredTrackH > THUMB_HEIGHT ? clampedRatio * usableTrack : 0;
    const dragging = draggingRef.current;

    if (thumbEl) {
      thumbEl.style.transform = `translate3d(-50%, ${thumbY.toFixed(1)}px, 0)${
        dragging ? ' scale(1.1)' : ''
      }`;
    }

    if (pillEl) {
      const pillH = pillEl.offsetHeight || 26;
      const maxPillY = Math.max(0, measuredTrackH - pillH);
      const rawPillY = thumbY + THUMB_HEIGHT / 2 - pillH / 2;
      const clampedPillY =
        measuredTrackH > pillH ? Math.max(0, Math.min(maxPillY, rawPillY)) : 0;
      const offsetX = dragging ? PILL_TOUCH_DRAG_OFFSET_X : 0;
      const pillScale = dragging ? PILL_TOUCH_DRAG_SCALE : 1;
      pillEl.style.transform = `translate3d(${offsetX}px, ${clampedPillY.toFixed(
        1
      )}px, 0) scale(${pillScale})`;
    }

    const total = Math.max(1, pageCountRef.current || 1);
    const clampedPage = Math.max(1, Math.min(total, displayPageRef.current || 1));
    const pageStr = String(clampedPage);
    if (textEl && textEl.textContent !== pageStr) {
      textEl.textContent = pageStr;
    }
    const totalStr = String(total);
    if (totalEl && totalEl.textContent !== totalStr) {
      totalEl.textContent = totalStr;
    }
    if (trackEl) {
      trackEl.setAttribute('aria-valuenow', pageStr);
    }
  }, []);

  const scheduleDomSync = useCallback(() => {
    if (domRafRef.current) return;
    domRafRef.current = window.requestAnimationFrame(() => {
      domRafRef.current = 0;
      applyDomPositionNow();
    });
  }, [applyDomPositionNow]);

  const setVisibleDomState = useCallback((nextVisible) => {
    visibleRef.current = nextVisible;
    const active = nextVisible || draggingRef.current;
    const trackEl = trackRef.current;
    if (trackEl) {
      trackEl.dataset.visible = active ? 'true' : 'false';
      trackEl.style.opacity = active ? '1' : '0';
    }
    if (!draggingRef.current) {
      const pillEl = pillRef.current;
      if (pillEl) {
        pillEl.dataset.visible = 'false';
        pillEl.style.opacity = '0';
        pillEl.style.visibility = 'hidden';
      }
    }
  }, []);

  const setDraggingDomState = useCallback((dragging) => {
    const trackEl = trackRef.current;
    const railEl = railRef.current;
    const thumbEl = thumbRef.current;
    const pillEl = pillRef.current;

    if (trackEl) {
      trackEl.dataset.dragging = dragging ? 'true' : 'false';
    }
    if (railEl) {
      railEl.style.opacity = dragging ? '1' : '0.4';
      railEl.style.backgroundColor = dragging
        ? 'rgba(255, 255, 255, 0.2)'
        : 'rgba(255, 255, 255, 0.1)';
    }
    if (thumbEl) {
      const capsuleEl = thumbEl.firstElementChild;
      if (capsuleEl) {
        capsuleEl.style.backgroundColor = dragging ? '#E52521' : 'rgba(20, 20, 24, 0.92)';
        capsuleEl.style.borderColor = dragging
          ? 'rgba(255, 255, 255, 0.4)'
          : 'rgba(255, 255, 255, 0.22)';
      }
    }
    if (pillEl) {
      pillEl.dataset.dragging = dragging ? 'true' : 'false';
      pillEl.dataset.visible = dragging ? 'true' : 'false';
      pillEl.style.visibility = dragging ? 'visible' : 'hidden';
      pillEl.style.opacity = dragging ? '1' : '0';
    }
  }, []);

  const scheduleFadeOut = useCallback(() => {
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = 0;
      if (!draggingRef.current && !mouseHoveredRef.current) {
        setVisibleDomState(false);
      }
    }, FAST_SCROLLER_IDLE_MS);
  }, [setVisibleDomState]);

  const revealBriefly = useCallback(() => {
    setVisibleDomState(true);
    if (!draggingRef.current) {
      scheduleFadeOut();
    } else if (idleTimerRef.current) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = 0;
    }
  }, [setVisibleDomState, scheduleFadeOut]);

  const runMetricsSyncNow = useCallback(
    (reveal = true) => {
      if (draggingRef.current) return;
      let metrics = null;
      if (isVirtualScroll && typeof getVirtualScrollMetrics === 'function') {
        metrics = getVirtualScrollMetrics();
      } else {
        const container = scrollContainerRef?.current;
        if (container) {
          metrics = {
            scrollTop: container.scrollTop,
            scrollHeight: container.scrollHeight,
            clientHeight: container.clientHeight,
          };
        }
      }
      if (!metrics) return;

      const nextRatio = computeScrubberRatio({
        scrollTop: metrics.scrollTop,
        scrollHeight: metrics.scrollHeight,
        clientHeight: metrics.clientHeight,
        currentPage: currentPageRef.current,
        pageCount: pageCountRef.current,
        viewMode,
      });

      const resolvedPage = resolveReaderPageAtViewport({
        pageRefsMap: pageRefsMap?.current,
        pageCount: pageCountRef.current,
        viewMode,
        currentPage: currentPageRef.current,
        isVirtualScroll,
        scrollTop: metrics.scrollTop,
        scrollHeight: metrics.scrollHeight,
        clientHeight: metrics.clientHeight,
        scale: metrics.scale,
        panY: metrics.panY,
        fallbackRatio: nextRatio,
      });

      ratioRef.current = nextRatio;
      displayPageRef.current = resolvedPage;
      applyDomPositionNow();

      if (reveal) {
        revealBriefly();
      }
    },
    [
      isVirtualScroll,
      getVirtualScrollMetrics,
      scrollContainerRef,
      pageRefsMap,
      viewMode,
      applyDomPositionNow,
      revealBriefly,
    ]
  );

  // Track height measurement without per-scroll React re-renders
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return undefined;

    const initialH = Math.round(el.getBoundingClientRect().height || el.clientHeight || 0);
    if (initialH > 0) {
      trackHeightRef.current = initialH;
      scheduleDomSync();
    }

    if (typeof ResizeObserver === 'undefined') return undefined;
    let rafId = 0;
    const ro = new ResizeObserver((entries) => {
      const nextH = Math.round(
        entries[0]?.contentRect?.height || el.getBoundingClientRect().height || 0
      );
      if (nextH > 0 && nextH !== trackHeightRef.current) {
        trackHeightRef.current = nextH;
        if (rafId) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = 0;
          applyDomPositionNow();
        });
      }
    });
    ro.observe(el);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [pageCount, isEditMode, applyDomPositionNow, scheduleDomSync]);

  // Bridge for Xodo Smooth virtual scroll sync
  useEffect(() => {
    if (!virtualScrollSyncRef) return undefined;
    const syncBridge = (opts) => {
      const reveal = opts && typeof opts === 'object' ? opts.reveal !== false : true;
      if (domRafRef.current) {
        window.cancelAnimationFrame(domRafRef.current);
        domRafRef.current = 0;
      }
      domRafRef.current = window.requestAnimationFrame(() => {
        domRafRef.current = 0;
        runMetricsSyncNow(reveal);
      });
    };
    virtualScrollSyncRef.current = syncBridge;
    return () => {
      if (virtualScrollSyncRef.current === syncBridge) {
        virtualScrollSyncRef.current = null;
      }
    };
  }, [virtualScrollSyncRef, runMetricsSyncNow]);

  // Sync thumb & pill on container scroll inside rAF (Classic Commit native scroll mode)
  useEffect(() => {
    if (isVirtualScroll) return undefined;
    const container = scrollContainerRef?.current;
    if (!container) return undefined;

    const onNativeScroll = () => {
      if (draggingRef.current) return;
      if (scrollRafRef.current) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        runMetricsSyncNow(true);
      });
    };

    container.addEventListener('scroll', onNativeScroll, { passive: true });
    return () => container.removeEventListener('scroll', onNativeScroll);
  }, [isVirtualScroll, scrollContainerRef, runMetricsSyncNow]);

  // Keep synced on external pageCount / single-page changes without flashing
  useEffect(() => {
    if (draggingRef.current) return;
    if (viewMode === 'single') {
      ratioRef.current = computeScrubberRatio({
        currentPage,
        pageCount,
        viewMode: 'single',
      });
      displayPageRef.current = Math.max(1, Math.min(pageCount, currentPage));
      scheduleDomSync();
    } else {
      displayPageRef.current = Math.max(1, Math.min(pageCount, currentPage));
      scheduleDomSync();
    }
  }, [currentPage, pageCount, viewMode, scheduleDomSync]);

  // Cleanup timers & RAFs on unmount
  useEffect(
    () => () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (domRafRef.current) window.cancelAnimationFrame(domRafRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
      if (dragRafRef.current) window.cancelAnimationFrame(dragRafRef.current);
    },
    []
  );

  const applyPointerPosition = useCallback(
    (clientY) => {
      const trackEl = trackRef.current;
      if (!trackEl) return;
      const rect = trackEl.getBoundingClientRect();
      if (rect.height <= 0) return;
      trackHeightRef.current = Math.round(rect.height);

      const total = Math.max(1, pageCountRef.current || 1);
      const usable = Math.max(1, rect.height - THUMB_HEIGHT);
      const nextRatio =
        rect.height > THUMB_HEIGHT
          ? Math.max(0, Math.min(1, (clientY - rect.top - THUMB_HEIGHT / 2) / usable))
          : Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));

      ratioRef.current = nextRatio;
      let resolvedPage = computePageFromScrubRatio(nextRatio, total);

      if (viewMode === 'continuous' && isVirtualScroll && typeof getVirtualScrollMetrics === 'function') {
        const metrics = getVirtualScrollMetrics();
        if (metrics) {
          const maxScroll = Math.max(0, metrics.scrollHeight - metrics.clientHeight);
          const targetScrollTop =
            maxScroll > 1
              ? computeScrollTopFromRatio(nextRatio, metrics.scrollHeight, metrics.clientHeight)
              : 0;
          if (maxScroll > 1) {
            onVirtualScrollTo?.(targetScrollTop);
          }
          resolvedPage = resolveReaderPageAtViewport({
            pageRefsMap: pageRefsMap?.current,
            pageCount: total,
            viewMode,
            currentPage: resolvedPage,
            isVirtualScroll: true,
            scrollTop: targetScrollTop,
            scrollHeight: metrics.scrollHeight,
            clientHeight: metrics.clientHeight,
            scale: metrics.scale,
            panY: -targetScrollTop,
            fallbackRatio: nextRatio,
          });
        }
      } else {
        const container = scrollContainerRef?.current;
        if (viewMode === 'continuous' && container) {
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
          const targetScrollTop =
            maxScroll > 1
              ? computeScrollTopFromRatio(nextRatio, container.scrollHeight, container.clientHeight)
              : 0;
          if (maxScroll > 1) {
            container.scrollTop = targetScrollTop;
          }
          resolvedPage = resolveReaderPageAtViewport({
            pageRefsMap: pageRefsMap?.current,
            pageCount: total,
            viewMode,
            currentPage: resolvedPage,
            isVirtualScroll: false,
            scrollTop: targetScrollTop,
            scrollHeight: container.scrollHeight,
            clientHeight: container.clientHeight,
            fallbackRatio: nextRatio,
          });
        }
      }

      displayPageRef.current = resolvedPage;
      applyDomPositionNow();

      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (resolvedPage !== lastCommittedScrubPageRef.current) {
        if (viewMode !== 'continuous' || now - lastCommitTsRef.current >= SCRUB_COMMIT_THROTTLE_MS) {
          lastCommittedScrubPageRef.current = resolvedPage;
          lastCommitTsRef.current = now;
          onScrubPage?.(resolvedPage, { skipScrollIntoView: viewMode === 'continuous' });
        }
      }
    },
    [
      viewMode,
      isVirtualScroll,
      getVirtualScrollMetrics,
      onVirtualScrollTo,
      scrollContainerRef,
      pageRefsMap,
      applyDomPositionNow,
      onScrubPage,
    ]
  );

  const scheduleDragPointerApply = useCallback(() => {
    if (dragRafRef.current) return;
    dragRafRef.current = window.requestAnimationFrame(() => {
      dragRafRef.current = 0;
      if (!draggingRef.current || pendingDragYRef.current === null) return;
      const clientY = pendingDragYRef.current;
      pendingDragYRef.current = null;
      applyPointerPosition(clientY);
    });
  }, [applyPointerPosition]);

  const handlePointerDown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    draggingRef.current = true;
    onScrubStateChange?.(true);
    setDraggingDomState(true);
    revealBriefly();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pendingDragYRef.current = e.clientY;
    scheduleDragPointerApply();
  };

  const handlePointerMove = (e) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    pendingDragYRef.current = e.clientY;
    scheduleDragPointerApply();
  };

  const handlePointerUp = (e) => {
    if (!draggingRef.current) return;
    e.stopPropagation();
    if (dragRafRef.current) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = 0;
    }
    if (pendingDragYRef.current !== null) {
      const finalY = pendingDragYRef.current;
      pendingDragYRef.current = null;
      applyPointerPosition(finalY);
    }

    draggingRef.current = false;
    setDraggingDomState(false);

    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore if capture already released
    }

    const finalPage = displayPageRef.current;
    if (finalPage !== lastCommittedScrubPageRef.current) {
      lastCommittedScrubPageRef.current = finalPage;
      onScrubPage?.(finalPage, { skipScrollIntoView: viewMode === 'continuous' });
    }

    if (isVirtualScroll) {
      onVirtualScrubEnd?.();
    }

    onScrubStateChange?.(false, finalPage);
    scheduleDomSync();
    scheduleFadeOut();
  };

  if (pageCount <= 1) return null;

  const initialPage = Math.max(1, Math.min(pageCount, currentPage));

  return (
    <div
      ref={trackRef}
      data-reader-floating-ui="true"
      data-testid="reader-fast-scroller"
      data-visible="false"
      data-dragging="false"
      role="slider"
      tabIndex={0}
      aria-label={t('readerFastScrollerLabel')}
      aria-orientation="vertical"
      aria-valuemin={1}
      aria-valuemax={pageCount}
      aria-valuenow={initialPage}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'PageDown') {
          e.preventDefault();
          const next = Math.min(pageCountRef.current, currentPageRef.current + 1);
          onScrubPage?.(next, { skipScrollIntoView: false });
          displayPageRef.current = next;
          scheduleDomSync();
          revealBriefly();
        } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
          e.preventDefault();
          const prev = Math.max(1, currentPageRef.current - 1);
          onScrubPage?.(prev, { skipScrollIntoView: false });
          displayPageRef.current = prev;
          scheduleDomSync();
          revealBriefly();
        }
      }}
      style={{
        top: 'var(--ap-scrubber-top)',
        bottom: isEditMode
          ? 'var(--ap-scrubber-bottom-edit)'
          : 'var(--ap-scrubber-bottom)',
        right: '6px',
        left: 'auto',
        pointerEvents: 'none',
        opacity: 0,
        transition: 'opacity 220ms ease-out',
      }}
      className="fixed z-40 w-8 select-none"
    >
      {/* Subtle vertical rail guide */}
      <div
        ref={railRef}
        style={{
          opacity: 0.4,
          backgroundColor: 'rgba(255, 255, 255, 0.1)',
          transition: 'opacity 180ms ease-out, background-color 180ms ease-out',
        }}
        className="absolute inset-y-3 left-1/2 -translate-x-1/2 w-[3px] rounded-full pointer-events-none"
      />

      {/* Compact Side Fast-Scroll Handle (≡): drag starts strictly when pressing the handle itself */}
      <div
        ref={thumbRef}
        data-testid="reader-fast-scroller-thumb"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') {
            mouseHoveredRef.current = true;
            revealBriefly();
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') {
            mouseHoveredRef.current = false;
            if (!draggingRef.current) {
              scheduleFadeOut();
            }
          }
        }}
        style={{
          top: 0,
          left: '50%',
          transform: 'translate3d(-50%, 0px, 0)',
          willChange: 'transform',
          touchAction: 'none',
          pointerEvents: 'auto',
        }}
        className="absolute w-8 h-12 flex items-center justify-center cursor-grab active:cursor-grabbing"
      >
        <div
          style={{
            backgroundColor: 'rgba(20, 20, 24, 0.92)',
            borderColor: 'rgba(255, 255, 255, 0.22)',
            transition: 'background-color 150ms ease, border-color 150ms ease',
          }}
          className="w-[18px] h-10 rounded-full border shadow-[0_6px_20px_rgba(0,0,0,0.6)] flex flex-col items-center justify-center gap-1 pointer-events-none"
        >
          <span className="w-2 h-[2px] rounded-full bg-white/85" />
          <span className="w-2 h-[2px] rounded-full bg-white/85" />
          <span className="w-2 h-[2px] rounded-full bg-white/85" />
        </div>
      </div>

      {/* Attached Page-Jump Badge next to Handle (STRICTLY shown while pressing & dragging the handle) */}
      <div
        ref={pillRef}
        data-testid="reader-fast-scroller-pill"
        data-visible="false"
        data-dragging="false"
        dir="ltr"
        style={{
          top: 0,
          right: '38px',
          left: 'auto',
          transform: 'translate3d(0px, 0px, 0) scale(1)',
          transformOrigin: 'right center',
          willChange: 'transform, opacity',
          visibility: 'hidden',
          opacity: 0,
          pointerEvents: 'none',
          backgroundColor: 'rgba(16, 16, 20, 0.96)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
          borderRadius: '9999px',
          padding: '6px 12px',
          fontVariantNumeric: 'tabular-nums',
          boxShadow: '0 8px 22px rgba(0, 0, 0, 0.6)',
          transition: 'opacity 140ms ease-out',
        }}
        className="absolute text-sm leading-4 whitespace-nowrap select-none"
      >
        <span
          ref={pillTextRef}
          style={{
            color: '#E60026',
            fontWeight: 700,
          }}
        >
          {initialPage}
        </span>
        <span
          style={{
            color: 'rgba(255, 255, 255, 0.45)',
            margin: '0 4px',
            fontWeight: 500,
          }}
        >
          /
        </span>
        <span
          ref={pillTotalRef}
          style={{
            color: 'rgba(255, 255, 255, 0.88)',
            fontWeight: 600,
          }}
        >
          {pageCount}
        </span>
      </div>
    </div>
  );
}
