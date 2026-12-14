import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  OFFICE_DOUBLE_TAP_ZOOM,
  OFFICE_MAX_ZOOM,
  OFFICE_MIN_ZOOM,
  OFFICE_PAGE_GAP_PX,
  OFFICE_SIDE_PAD_PX,
  clampOfficeZoom,
  computeOfficeDoubleTapZoom,
  computeOfficeFocalScroll,
  computeOfficePinchCamera,
} from '../../utils/officeViewportMath.js';

/**
 * Unified Xodo-Style Pinch-Zoom & Fit-to-Width Document Viewport (PPTX & DOCX)
 *
 * - Strict Fit-to-Width floor (minZoom = 1.0, maxZoom = 3.5)
 * - 1.0x (100%): fills 100% of available screen width with 10px side padding, native vertical scroll
 * - Two-finger pinch: 60fps GPU transform anchored around pinch midpoint, unlocking smooth 2D panning (> 1.0x)
 * - Double-tap / double-click: smooth animated toggle between 1.0x and 2.0x centered on tap point
 */
export const OfficePinchZoomViewport = React.forwardRef(function OfficePinchZoomViewport(
  {
    zoom: controlledZoom,
    onZoomChange,
    onSingleTap,
    centerContent = false,
    scrollElementRef = null,
    className = '',
    testId = 'office-pinch-viewport',
    children,
  },
  forwardedRef
) {
  const scrollRef = useRef(null);
  const stageRef = useRef(null);
  const zoomBadgeRef = useRef(null);
  const badgeTimerRef = useRef(null);

  useEffect(() => {
    if (scrollElementRef) {
      scrollElementRef.current = scrollRef.current;
    }
    return () => {
      if (scrollElementRef) {
        scrollElementRef.current = null;
      }
    };
  }, [scrollElementRef]);

  const [internalZoom, setInternalZoom] = useState(OFFICE_MIN_ZOOM);
  const zoom = controlledZoom !== undefined ? clampOfficeZoom(controlledZoom) : internalZoom;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const setZoomCommitted = useCallback(
    (nextZoom) => {
      const clamped = clampOfficeZoom(nextZoom);
      zoomRef.current = clamped;
      if (onZoomChange) onZoomChange(clamped);
      else setInternalZoom(clamped);
    },
    [onZoomChange]
  );

  const [viewportSize, setViewportSize] = useState({ width: 390, height: 640 });
  const pinchRef = useRef(null);
  const pinchRafRef = useRef(null);
  const animRafRef = useRef(null);
  const lastTapRef = useRef(null);
  const singleTapTimerRef = useRef(null);
  const touchDownRef = useRef(null);
  const lastPinchEndRef = useRef(0);
  const onSingleTapRef = useRef(onSingleTap);
  onSingleTapRef.current = onSingleTap;

  const showZoomBadge = useCallback((scaleValue) => {
    const badge = zoomBadgeRef.current;
    if (!badge) return;
    badge.textContent = `${Math.round(clampOfficeZoom(scaleValue) * 100)}%`;
    badge.style.opacity = '1';
    badge.setAttribute('data-visible', 'true');
    if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
    badgeTimerRef.current = window.setTimeout(() => {
      if (zoomBadgeRef.current) {
        zoomBadgeRef.current.style.opacity = '0';
        zoomBadgeRef.current.setAttribute('data-visible', 'false');
      }
    }, 950);
  }, []);

  useEffect(() => {
    return () => {
      if (badgeTimerRef.current) window.clearTimeout(badgeTimerRef.current);
      if (animRafRef.current) window.cancelAnimationFrame(animRafRef.current);
      if (pinchRafRef.current) window.cancelAnimationFrame(pinchRafRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  // Measure available viewport width & height via ResizeObserver
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;

    const update = (w, h) => {
      if (w > 0) {
        setViewportSize((prev) =>
          Math.abs(prev.width - w) > 1 || Math.abs(prev.height - h) > 1
            ? { width: w, height: h || prev.height }
            : prev
        );
      }
    };

    const rect = el.getBoundingClientRect();
    update(el.clientWidth || rect.width, el.clientHeight || rect.height);

    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const w = el.clientWidth || r.width;
      const h = el.clientHeight || r.height;
      if (w > 0) update(w, h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stopAnim = useCallback(() => {
    if (animRafRef.current) {
      window.cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
    if (stageRef.current) {
      stageRef.current.style.transform = '';
      stageRef.current.style.transformOrigin = '';
    }
  }, []);

  const commitZoomAtPoint = useCallback(
    (nextZoom, focalClientX, focalClientY, extraPanX = 0, extraPanY = 0, { showBadge = true } = {}) => {
      const container = scrollRef.current;
      const clamped = clampOfficeZoom(nextZoom);
      const prev = zoomRef.current;

      if (!container) {
        setZoomCommitted(clamped);
        return;
      }

      const rect = container.getBoundingClientRect();
      const fx = Number.isFinite(focalClientX) ? focalClientX : rect.left + rect.width / 2;
      const fy = Number.isFinite(focalClientY) ? focalClientY : rect.top + rect.height / 2;

      const { scrollLeft, scrollTop } = computeOfficeFocalScroll({
        prevZoom: prev,
        nextZoom: clamped,
        focalClientX: fx,
        focalClientY: fy,
        containerLeft: rect.left,
        containerTop: rect.top,
        scrollLeft: container.scrollLeft,
        scrollTop: container.scrollTop,
        extraPanX,
        extraPanY,
        sidePad: OFFICE_SIDE_PAD_PX,
      });

      if (stageRef.current) {
        stageRef.current.style.transform = '';
        stageRef.current.style.transformOrigin = '';
        stageRef.current.style.willChange = '';
      }

      flushSync(() => {
        setZoomCommitted(clamped);
      });

      container.scrollLeft = clamped <= OFFICE_MIN_ZOOM + 0.001 ? 0 : scrollLeft;
      container.scrollTop = scrollTop;
      if (showBadge) showZoomBadge(clamped);
    },
    [setZoomCommitted, showZoomBadge]
  );

  // Smooth 60fps GPU-animated zoom transition (200ms cubic-bezier(0.22, 1, 0.36, 1) ease-out)
  const animateZoomTo = useCallback(
    (targetZoom, focalClientX, focalClientY, { showBadge = true } = {}) => {
      const container = scrollRef.current;
      const stage = stageRef.current;
      const goalZoom = clampOfficeZoom(targetZoom);
      const startZoom = zoomRef.current;

      if (!container || !stage || Math.abs(goalZoom - startZoom) < 0.01) {
        if (showBadge) showZoomBadge(goalZoom);
        return;
      }

      stopAnim();
      const rect = container.getBoundingClientRect();
      const fx = Number.isFinite(focalClientX) ? focalClientX : rect.left + rect.width / 2;
      const fy = Number.isFinite(focalClientY) ? focalClientY : rect.top + rect.height / 2;
      const startScrollLeft = container.scrollLeft;
      const startScrollTop = container.scrollTop;

      const contentX = fx - rect.left + startScrollLeft;
      const contentY = fy - rect.top + startScrollTop;
      const startTs = performance.now();
      const durationMs = 200;

      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTs) / durationMs));
        // Close match to cubic-bezier(0.22, 1, 0.36, 1) exponential ease-out
        const eased = rawT >= 1 ? 1 : 1 - Math.pow(1 - rawT, 3.6);
        const curZoom = startZoom + (goalZoom - startZoom) * eased;
        const relScale = curZoom / startZoom;

        const tx = contentX - contentX * relScale;
        const ty = contentY - contentY * relScale;

        stage.style.willChange = 'transform';
        stage.style.transformOrigin = '0 0';
        stage.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${relScale.toFixed(4)})`;

        if (rawT < 1) {
          animRafRef.current = window.requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
          commitZoomAtPoint(goalZoom, fx, fy, 0, 0, { showBadge });
        }
      };

      if (showBadge) showZoomBadge(goalZoom);
      animRafRef.current = window.requestAnimationFrame(step);
    },
    [commitZoomAtPoint, showZoomBadge, stopAnim]
  );

  useImperativeHandle(
    forwardedRef,
    () => ({
      get scrollElement() {
        return scrollRef.current;
      },
      zoomTo: (targetZoom) => animateZoomTo(targetZoom),
      stepZoom: (delta) => animateZoomTo(clampOfficeZoom(zoomRef.current + delta)),
      resetZoom: () => animateZoomTo(OFFICE_MIN_ZOOM),
      getZoom: () => zoomRef.current,
    }),
    [animateZoomTo]
  );

  // Non-passive native touch & wheel listeners for 60fps pinch-to-zoom without browser hijack
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return undefined;

    const onTouchStart = (e) => {
      if (e.touches.length === 1) {
        touchDownRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          time: Date.now(),
          moved: false,
        };
      }
      if (e.touches.length === 2) {
        touchDownRef.current = null;
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        stopAnim();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;

        pinchRef.current = {
          startDist: dist,
          startZoom: zoomRef.current,
          startMidX: midX,
          startMidY: midY,
          lastMidX: midX,
          lastMidY: midY,
          lastZoom: zoomRef.current,
          lastScale: 1,
          lastTx: 0,
          lastTy: 0,
          startScrollLeft: container.scrollLeft,
          startScrollTop: container.scrollTop,
        };
      }
    };

    const onTouchMove = (e) => {
      if (e.touches.length === 1 && touchDownRef.current) {
        const dx = Math.abs(e.touches[0].clientX - touchDownRef.current.x);
        const dy = Math.abs(e.touches[0].clientY - touchDownRef.current.y);
        if (dx > 8 || dy > 8) touchDownRef.current.moved = true;
        return;
      }
      if (e.touches.length !== 2 || !pinchRef.current) return;
      e.preventDefault();

      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.max(10, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const rect = container.getBoundingClientRect();

      const cam = computeOfficePinchCamera({
        startDist: pinchRef.current.startDist,
        currentDist: dist,
        startZoom: pinchRef.current.startZoom,
        startMidX: pinchRef.current.startMidX,
        startMidY: pinchRef.current.startMidY,
        currentMidX: midX,
        currentMidY: midY,
        containerLeft: rect.left,
        containerTop: rect.top,
        scrollLeft: pinchRef.current.startScrollLeft,
        scrollTop: pinchRef.current.startScrollTop,
      });

      pinchRef.current.lastZoom = cam.targetZoom;
      pinchRef.current.lastScale = cam.relScale;
      pinchRef.current.lastMidX = midX;
      pinchRef.current.lastMidY = midY;
      pinchRef.current.lastTx = cam.tx;
      pinchRef.current.lastTy = cam.ty;

      // Coalesce live GPU transform into requestAnimationFrame (zero React state mutations during gesture)
      if (!pinchRafRef.current) {
        pinchRafRef.current = window.requestAnimationFrame(() => {
          pinchRafRef.current = null;
          const snap = pinchRef.current;
          if (!snap || !stageRef.current) return;
          stageRef.current.style.willChange = 'transform';
          stageRef.current.style.transformOrigin = '0 0';
          stageRef.current.style.transform = `translate3d(${snap.lastTx.toFixed(2)}px, ${snap.lastTy.toFixed(2)}px, 0) scale(${snap.lastScale.toFixed(4)})`;
          showZoomBadge(snap.lastZoom);
        });
      }
    };

    const onTouchEnd = (e) => {
      if (pinchRef.current && e.touches.length < 2) {
        if (pinchRafRef.current) {
          window.cancelAnimationFrame(pinchRafRef.current);
          pinchRafRef.current = null;
        }
        const snap = pinchRef.current;
        pinchRef.current = null;
        lastPinchEndRef.current = Date.now();
        const extraPanX = snap.lastMidX - snap.startMidX;
        const extraPanY = snap.lastMidY - snap.startMidY;
        commitZoomAtPoint(snap.lastZoom, snap.startMidX, snap.startMidY, extraPanX, extraPanY);
        return;
      }

      // Single-finger double-tap quick zoom (1.0x <-> 2.0x) or single-tap chrome reveal
      if (
        e.changedTouches.length === 1 &&
        e.touches.length === 0 &&
        !pinchRef.current &&
        Date.now() - lastPinchEndRef.current > 350
      ) {
        const down = touchDownRef.current;
        touchDownRef.current = null;
        const targetEl = e.target;
        if (targetEl?.closest?.('button, a, input, [data-reader-floating-ui="true"]')) {
          return;
        }
        if (down?.moved) return;

        const touch = e.changedTouches[0];
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.time <= 220 &&
          Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) <= 24
        ) {
          if (singleTapTimerRef.current) {
            window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }
          lastTapRef.current = null;
          const next = zoomRef.current <= 1.05 ? OFFICE_DOUBLE_TAP_ZOOM : OFFICE_MIN_ZOOM;
          animateZoomTo(next, touch.clientX, touch.clientY, { showBadge: false });
        } else {
          lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
          if (typeof onSingleTapRef.current === 'function') {
            if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = window.setTimeout(() => {
              singleTapTimerRef.current = null;
              onSingleTapRef.current?.();
            }, 220);
          }
        }
      }
    };

    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      stopAnim();
      const factor = Math.exp(-e.deltaY * 0.006);
      const next = clampOfficeZoom(zoomRef.current * factor);
      commitZoomAtPoint(next, e.clientX, e.clientY);
    };

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });
    container.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
      container.removeEventListener('wheel', onWheel);
    };
  }, [animateZoomTo, commitZoomAtPoint, showZoomBadge, stopAnim]);

  const handleDoubleClick = (e) => {
    if (e.target?.closest?.('button, a, input, [data-reader-floating-ui="true"]')) return;
    if (singleTapTimerRef.current) {
      window.clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
    const next = zoomRef.current <= 1.05 ? OFFICE_DOUBLE_TAP_ZOOM : OFFICE_MIN_ZOOM;
    animateZoomTo(next, e.clientX, e.clientY, { showBadge: false });
  };

  const availableWidth = Math.max(240, viewportSize.width - OFFICE_SIDE_PAD_PX * 2);
  const availableHeight = Math.max(200, viewportSize.height - OFFICE_PAGE_GAP_PX * 2);
  const displayWidth = availableWidth * zoom;

  return (
    <div dir="ltr" className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Transient Zoom Percentage Badge */}
      <div
        ref={zoomBadgeRef}
        data-reader-floating-ui="true"
        data-testid="office-zoom-badge"
        data-visible="false"
        dir="ltr"
        style={{ opacity: 0 }}
        className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3 py-1 rounded-full bg-[#111114]/92 border border-white/15 text-white text-xs font-extrabold font-mono tabular-nums shadow-xl transition-opacity duration-200"
      >
        {Math.round(zoom * 100)}%
      </div>

      <div
        ref={scrollRef}
        dir="ltr"
        data-pdf-scroll-container="true"
        data-testid={testId}
        data-office-zoom={zoom.toFixed(2)}
        onDoubleClick={handleDoubleClick}
        style={{
          touchAction: zoom > 1.02 ? 'pan-x pan-y' : 'pan-y',
          WebkitOverflowScrolling: 'touch',
          scrollBehavior: 'auto',
          scrollSnapType: 'none',
          padding: `${OFFICE_PAGE_GAP_PX}px ${OFFICE_SIDE_PAD_PX}px`,
        }}
        className={`relative flex-1 min-h-0 overflow-auto no-scrollbar overscroll-contain ${className}`}
      >
        <div
          ref={stageRef}
          data-testid="office-pinch-stage"
          style={{
            width: centerContent && zoom <= OFFICE_MIN_ZOOM + 0.01 ? '100%' : `${displayWidth}px`,
            minHeight: centerContent ? '100%' : undefined,
            margin: centerContent ? '0 auto' : undefined,
            willChange: 'transform',
          }}
          className={centerContent ? 'flex items-center justify-center' : 'flex flex-col'}
        >
          {typeof children === 'function'
            ? children({
                availableWidth,
                availableHeight,
                zoom,
                displayWidth,
                minZoom: OFFICE_MIN_ZOOM,
                maxZoom: OFFICE_MAX_ZOOM,
                doubleTapZoom: OFFICE_DOUBLE_TAP_ZOOM,
              })
            : children}
        </div>
      </div>
    </div>
  );
});
