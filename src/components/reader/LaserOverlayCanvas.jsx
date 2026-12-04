import React, { useEffect, useRef } from 'react';
import { shouldIgnorePalmPointer } from '../../utils/annotationEngine.js';

export const LASER_GLOW_COLORS = [
  { id: 'crimson', hex: '#E11D48', labelAr: 'ليزر قرمزي', labelEn: 'Crimson Laser' },
  { id: 'cyan', hex: '#06B6D4', labelAr: 'ليزر سماوي', labelEn: 'Cyan Laser' },
  { id: 'emerald', hex: '#10B981', labelAr: 'ليزر أخضر', labelEn: 'Emerald Laser' },
  { id: 'amber', hex: '#F59E0B', labelAr: 'ليزر ذهبي', labelEn: 'Amber Laser' },
  { id: 'violet', hex: '#8B5CF6', labelAr: 'ليزر بنفسجي', labelEn: 'Violet Laser' },
];

const FADE_DURATION_MS = 1450;

/**
 * Draws a continuous quadratic-Bezier midpoint sub-path across pts[startIdx..endIdx]
 * so there are zero beads, dots, or sharp polygon vertices.
 */
function traceQuadraticSubPath(ctx, pts, startIdx, endIdx) {
  if (endIdx <= startIdx) return false;
  const first = pts[startIdx];
  const second = pts[startIdx + 1];
  const entryX = startIdx === 0 ? first.x : (pts[startIdx - 1].x + first.x) / 2;
  const entryY = startIdx === 0 ? first.y : (pts[startIdx - 1].y + first.y) / 2;

  ctx.beginPath();
  ctx.moveTo(entryX, entryY);

  if (endIdx - startIdx === 1) {
    const exitX = endIdx === pts.length - 1 ? second.x : (first.x + second.x) / 2;
    const exitY = endIdx === pts.length - 1 ? second.y : (first.y + second.y) / 2;
    ctx.quadraticCurveTo(first.x, first.y, exitX, exitY);
    return true;
  }

  for (let i = startIdx; i < endIdx; i += 1) {
    const curr = pts[i];
    const next = pts[i + 1];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }

  const last = pts[endIdx];
  if (endIdx === pts.length - 1) {
    ctx.lineTo(last.x, last.y);
  } else {
    const after = pts[endIdx + 1];
    ctx.quadraticCurveTo(last.x, last.y, (last.x + after.x) / 2, (last.y + after.y) / 2);
  }
  return true;
}

/**
 * Ahmed's Paper V3.1 — Ephemeral Vanishing Presentation Laser Pen Canvas (Explain Mode)
 * - Renders silky-smooth continuous quadratic Bezier midpoint curves with tapered width & smooth fade-out
 * - Touch devices: 1-finger draw with ~60ms grace buffer; 2-finger touch immediately cancels laser stroke and pans/scrolls PDF container smoothly
 * - Desktop mouse wheel & trackpad: NEVER blocks or calls preventDefault on wheel events (unless Ctrl is held for zoom)
 */
export function LaserOverlayCanvas({
  active = false,
  color = '#E11D48',
  stylusOnly = false,
  scrollContainerRef = null,
  onExternalPan = null,
}) {
  const canvasRef = useRef(null);
  const strokesRef = useRef([]); // Array of { color, points: [{ x, y, t }] }
  const activeStrokeRef = useRef(null);
  const activePointerIdRef = useRef(null);
  const rafIdRef = useRef(null);
  const colorRef = useRef(color);

  useEffect(() => {
    colorRef.current = color || '#E11D48';
  }, [color]);

  // Keep canvas resolution synced to container dimensions
  useEffect(() => {
    if (!active) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resizeCanvas();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resizeCanvas) : null;
    if (ro) ro.observe(canvas);
    window.addEventListener('resize', resizeCanvas);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', resizeCanvas);
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      strokesRef.current = [];
      activeStrokeRef.current = null;
      activePointerIdRef.current = null;
    };
  }, [active]);

  const resolveScrollContainer = () => {
    const isScrollable = (el) =>
      Boolean(
        el &&
          (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
      );

    if (scrollContainerRef?.current && isScrollable(scrollContainerRef.current)) {
      return scrollContainerRef.current;
    }

    const tagged = document.querySelector('[data-pdf-scroll-container]');
    if (tagged && isScrollable(tagged)) {
      return tagged;
    }

    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    if (parent) {
      const candidates = [parent, ...Array.from(parent.children)];
      for (const el of candidates) {
        if (!el || el === canvas) continue;
        const style = window.getComputedStyle(el);
        if (
          (style.overflowY === 'auto' ||
            style.overflowY === 'scroll' ||
            style.overflowX === 'auto' ||
            style.overflowX === 'scroll') &&
          isScrollable(el)
        ) {
          return el;
        }
      }
      let ancestor = parent.parentElement;
      while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
        const style = window.getComputedStyle(ancestor);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          isScrollable(ancestor)
        ) {
          return ancestor;
        }
        ancestor = ancestor.parentElement;
      }
    }

    return scrollContainerRef?.current || tagged || null;
  };

  // Desktop mouse wheel & trackpad scrolling: forward wheel events to GPU camera or scroll container
  useEffect(() => {
    if (!active) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) {
        const dx = e.shiftKey && Math.abs(e.deltaX) < 1 ? e.deltaY : e.deltaX;
        const dy = e.shiftKey && Math.abs(e.deltaX) < 1 ? 0 : e.deltaY;
        if (onExternalPan?.(dx, dy)) {
          e.preventDefault();
          return;
        }
        const scrollEl = resolveScrollContainer();
        if (!scrollEl) return;
        scrollEl.scrollTop += dy;
        scrollEl.scrollLeft += dx;
      } else {
        const scrollEl = scrollContainerRef?.current || resolveScrollContainer();
        if (!scrollEl) return;
        e.preventDefault();
        scrollEl.dispatchEvent(
          new WheelEvent('wheel', {
            deltaX: e.deltaX,
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            clientX: e.clientX,
            clientY: e.clientY,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            bubbles: false,
            cancelable: true,
          })
        );
      }
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [active, scrollContainerRef, onExternalPan]);

  // Touch gesture separation: 1-finger draw with 60ms grace buffer vs 2-finger pan/scroll
  useEffect(() => {
    if (!active) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let touchGraceTimer = null;
    let twoFingerActive = false;
    let currentTouchCount = 0;
    let pendingTouch = null;
    let lastMidX = 0;
    let lastMidY = 0;

    const onTouchStart = (e) => {
      currentTouchCount = e.touches.length;
      if (shouldIgnorePalmPointer({ pointerType: 'touch' }, { stylusOnlyMode: stylusOnly })) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        if (touchGraceTimer) {
          window.clearTimeout(touchGraceTimer);
          touchGraceTimer = null;
        }
        pendingTouch = null;
        const stroke = activeStrokeRef.current;
        if (stroke) {
          if (stroke.points.length <= 8) {
            strokesRef.current = strokesRef.current.filter((s) => s !== stroke);
          }
          activeStrokeRef.current = null;
          activePointerIdRef.current = null;
        }

        twoFingerActive = true;
        lastMidX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        lastMidY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        return;
      }

      if (e.touches.length === 1 && !twoFingerActive) {
        e.preventDefault();
        const t = e.touches[0];
        pendingTouch = { clientX: t.clientX, clientY: t.clientY };

        const target = e.currentTarget;
        if (touchGraceTimer) window.clearTimeout(touchGraceTimer);
        touchGraceTimer = window.setTimeout(() => {
          touchGraceTimer = null;
          if (
            currentTouchCount === 1 &&
            !twoFingerActive &&
            activeStrokeRef.current === null &&
            pendingTouch
          ) {
            const rect = target.getBoundingClientRect();
            const pos = {
              x: pendingTouch.clientX - rect.left,
              y: pendingTouch.clientY - rect.top,
            };
            const stroke = {
              color: colorRef.current,
              points: [{ x: pos.x, y: pos.y, t: performance.now() }],
            };
            activeStrokeRef.current = stroke;
            strokesRef.current.push(stroke);
            startLoop();
          }
        }, 60);
      }
    };

    const onTouchMove = (e) => {
      if (shouldIgnorePalmPointer({ pointerType: 'touch' }, { stylusOnlyMode: stylusOnly })) return;

      if (twoFingerActive || e.touches.length >= 2) {
        e.preventDefault();
        if (e.touches.length >= 2) {
          const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
          const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
          if (!twoFingerActive) {
            twoFingerActive = true;
            lastMidX = midX;
            lastMidY = midY;
            if (touchGraceTimer) {
              window.clearTimeout(touchGraceTimer);
              touchGraceTimer = null;
            }
            const stroke = activeStrokeRef.current;
            if (stroke) {
              if (stroke.points.length <= 8) {
                strokesRef.current = strokesRef.current.filter((s) => s !== stroke);
              }
              activeStrokeRef.current = null;
              activePointerIdRef.current = null;
            }
          } else {
            const dx = lastMidX - midX;
            const dy = lastMidY - midY;
            if (!onExternalPan?.(dx, dy)) {
              const scrollEl = resolveScrollContainer();
              if (scrollEl) {
                scrollEl.scrollTop += dy;
                scrollEl.scrollLeft += dx;
              }
            }
            lastMidX = midX;
            lastMidY = midY;
          }
        }
        return;
      }

      if (e.touches.length === 1 && !twoFingerActive) {
        e.preventDefault();
        const t = e.touches[0];
        if (touchGraceTimer) {
          pendingTouch = { clientX: t.clientX, clientY: t.clientY };
          return;
        }
        if (activeStrokeRef.current) {
          const rect = e.currentTarget.getBoundingClientRect();
          const pos = { x: t.clientX - rect.left, y: t.clientY - rect.top };
          const now = performance.now();
          const pts = activeStrokeRef.current.points;
          const prev = pts[pts.length - 1];
          if (!prev || Math.hypot(pos.x - prev.x, pos.y - prev.y) >= 1.5) {
            pts.push({ x: pos.x, y: pos.y, t: now });
          }
          startLoop();
        }
      }
    };

    const onTouchEnd = (e) => {
      currentTouchCount = e.touches.length;
      if (e.touches.length === 0) {
        if (touchGraceTimer) {
          window.clearTimeout(touchGraceTimer);
          touchGraceTimer = null;
        }
        pendingTouch = null;
        activeStrokeRef.current = null;
        activePointerIdRef.current = null;
        twoFingerActive = false;
        lastMidX = 0;
        lastMidY = 0;
      }
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: false });
    canvas.addEventListener('touchcancel', onTouchEnd, { passive: false });

    return () => {
      if (touchGraceTimer) window.clearTimeout(touchGraceTimer);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [active, stylusOnly, scrollContainerRef, onExternalPan]);

  const startLoop = () => {
    if (rafIdRef.current !== null) return;

    const tick = () => {
      const canvas = canvasRef.current;
      if (!canvas) {
        rafIdRef.current = null;
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        rafIdRef.current = null;
        return;
      }

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (rect.width > 0 && rect.height > 0) {
        const targetW = Math.max(1, Math.round(rect.width * dpr));
        const targetH = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      }

      const now = performance.now();

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Prune expired points & empty strokes
      const nextStrokes = [];
      for (const stroke of strokesRef.current) {
        const alive = stroke.points.filter((pt) => now - pt.t < FADE_DURATION_MS);
        if (alive.length > 0) {
          stroke.points = alive;
          nextStrokes.push(stroke);
        }
      }
      strokesRef.current = nextStrokes;

      if (nextStrokes.length === 0) {
        rafIdRef.current = null;
        return;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const stroke of nextStrokes) {
        const pts = stroke.points;
        const glowHex = stroke.color || '#E11D48';

        if (pts.length === 1) {
          const life = Math.max(0, 1 - (now - pts[0].t) / FADE_DURATION_MS);
          const alpha = life * life;
          if (alpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = alpha * 0.9;
            ctx.shadowColor = glowHex;
            ctx.shadowBlur = 14 * life;
            ctx.fillStyle = glowHex;
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, Math.max(1.5, 4.2 * life), 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#FFF5F7';
            ctx.shadowBlur = 4 * life;
            ctx.beginPath();
            ctx.arc(pts[0].x, pts[0].y, Math.max(0.8, 1.9 * life), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
          continue;
        }

        const totalSegs = pts.length - 1;
        const bandCount = Math.min(totalSegs, 8);

        for (let b = 0; b < bandCount; b += 1) {
          const startIdx = Math.floor((b * totalSegs) / bandCount);
          const endIdx = Math.max(startIdx + 1, Math.floor(((b + 1) * totalSegs) / bandCount));
          const midIdx = Math.min(pts.length - 1, Math.floor((startIdx + endIdx) / 2));

          const timeLife = Math.max(0, 1 - (now - pts[midIdx].t) / FADE_DURATION_MS);
          const positionTaper = 0.28 + 0.72 * ((b + 1) / bandCount);
          const life = timeLife * positionTaper;
          if (life <= 0.015) continue;

          const alpha = Math.min(1, timeLife * timeLife * (0.35 + 0.65 * ((b + 1) / bandCount)));

          ctx.save();
          ctx.globalAlpha = alpha * 0.88;
          ctx.strokeStyle = glowHex;
          ctx.shadowColor = glowHex;
          ctx.shadowBlur = 14 * life;
          ctx.lineWidth = Math.max(1.4, 7.2 * life);
          if (traceQuadraticSubPath(ctx, pts, startIdx, endIdx)) {
            ctx.stroke();
          }

          ctx.globalAlpha = Math.min(1, alpha * 0.96);
          ctx.strokeStyle = '#FFF5F7';
          ctx.shadowBlur = 3 * life;
          ctx.lineWidth = Math.max(0.8, 2.6 * life);
          if (traceQuadraticSubPath(ctx, pts, startIdx, endIdx)) {
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      ctx.restore();
      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  };

  if (!active) return null;

  const toLocalCoords = (target, clientX, clientY) => {
    const el = target || canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const handlePointerDown = (e) => {
    if (e.pointerType === 'touch') return; // Handled by native touch listeners
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (shouldIgnorePalmPointer(e, { stylusOnlyMode: stylusOnly })) return;

    e.preventDefault();
    e.stopPropagation();
    const pos = toLocalCoords(e.currentTarget, e.clientX, e.clientY);
    if (!pos) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    activePointerIdRef.current = e.pointerId;
    const stroke = {
      color: colorRef.current,
      points: [{ x: pos.x, y: pos.y, t: performance.now() }],
    };
    activeStrokeRef.current = stroke;
    strokesRef.current.push(stroke);
    startLoop();
  };

  const handlePointerMove = (e) => {
    if (e.pointerType === 'touch') return;
    if (!activeStrokeRef.current || activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const events =
      typeof e.nativeEvent?.getCoalescedEvents === 'function'
        ? e.nativeEvent.getCoalescedEvents()
        : [e];
    const now = performance.now();
    const pts = activeStrokeRef.current.points;
    for (const ev of events) {
      const pos = toLocalCoords(e.currentTarget, ev.clientX, ev.clientY);
      if (!pos) continue;
      const prev = pts[pts.length - 1];
      if (!prev || Math.hypot(pos.x - prev.x, pos.y - prev.y) >= 1.5) {
        pts.push({ x: pos.x, y: pos.y, t: now });
      }
    }
    startLoop();
  };

  const finishPointer = (e) => {
    if (e.pointerType === 'touch') return;
    if (activePointerIdRef.current !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    activePointerIdRef.current = null;
    activeStrokeRef.current = null;
  };

  return (
    <canvas
      ref={canvasRef}
      dir="ltr"
      data-testid="laser-overlay-canvas"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      style={{
        touchAction: stylusOnly ? 'pan-x pan-y pinch-zoom' : 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
        WebkitTouchCallout: 'none',
        width: 'calc(100% - 14px)',
        height: '100%',
      }}
      className="absolute top-0 bottom-0 left-0 z-30 cursor-crosshair select-none"
    />
  );
}
