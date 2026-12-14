import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  AlertTriangle,
  FileDown,
  LayoutGrid,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';
import { openPptxDeck } from '../../utils/pptxParser.js';
import {
  OFFICE_MAX_ZOOM,
  OFFICE_MIN_ZOOM,
  OFFICE_SIDE_PAD_PX,
  clampOfficeZoom,
} from '../../utils/officeViewportMath.js';
import {
  PPTX_PREVIEW_HEIGHT,
  PPTX_PREVIEW_WIDTH,
  PPTX_RASTER_HEIGHT,
  PPTX_RASTER_WIDTH,
  compileRasterizedPptxToPdf,
  rasterizePptxSlideToWebpUrl,
} from '../../utils/pptxCanvasRasterizer.js';
import {
  createPdfPageLruCache,
  createPrioritizedPdfRenderQueue,
} from '../../utils/pdfPageCache.js';
import { exportMirvaFile } from '../../utils/format.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';
import { SmartRightScrollbar } from '../SmartRightScrollbar.jsx';
import { LaserOverlayCanvas, LASER_GLOW_COLORS } from './LaserOverlayCanvas.jsx';

const PPTX_DOUBLE_TAP_ZOOM = 2.2;

const TONE_CLASS_MAP = {
  original: 'reader-tone-original',
  sepia: 'reader-tone-sepia',
  dim: 'reader-tone-dim',
  'smart-dark': 'reader-tone-smart-dark',
  'oled-dark': 'reader-tone-smart-dark',
};

function resolveSlideAtViewportY(clientY, container) {
  if (!container || !Number.isFinite(clientY)) return null;
  const nodes = container.querySelectorAll('[data-slide-number]');
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const sNum = Number(node.getAttribute('data-slide-number'));
    if (!Number.isFinite(sNum) || sNum < 1) continue;
    const r = node.getBoundingClientRect();
    if (r.height <= 0 || r.width <= 0) continue;
    if (clientY >= r.top && clientY <= r.bottom) return Math.floor(sNum);
    const dist = Math.abs(r.top + r.height / 2 - clientY);
    if (dist < bestDist) {
      bestDist = dist;
      best = Math.floor(sNum);
    }
  }
  return best;
}

/**
 * Single Unified 16:9 Rasterized Slide Card (1600x900 WebP backed by 30-slide LRU cache)
 * Never resizes or swaps `src` during zoom-in or zoom-out -> zero flicker, 60fps locked scroll.
 */
const PptxRasterSlideCard = React.memo(function PptxRasterSlideCard({
  deck,
  docKey,
  slideNumber,
  totalSlides,
  shouldRender,
  shouldPrefetchPreview,
  baseWidthPx,
  paperToneClass,
  searchQuery,
  slideCache,
  renderQueue,
  registerRef,
}) {
  const cardRef = useRef(null);
  const safeW = Math.max(240, Math.round(Number(baseWidthPx) || 360));
  const safeH = Math.round((safeW * 9) / 16);
  const cacheKey = `${docKey}::s${slideNumber}::q${searchQuery ? searchQuery.toLowerCase() : ''}`;

  const [previewUrl, setPreviewUrl] = useState(() => slideCache?.getPreview(cacheKey)?.url || null);
  const [fullUrl, setFullUrl] = useState(() => slideCache?.getFull(cacheKey)?.url || null);

  useEffect(() => {
    setPreviewUrl(slideCache?.getPreview(cacheKey)?.url || null);
    setFullUrl(slideCache?.getFull(cacheKey)?.url || null);
  }, [cacheKey, slideCache]);

  useEffect(() => {
    registerRef?.(slideNumber, cardRef.current);
    return () => registerRef?.(slideNumber, null);
  }, [slideNumber, registerRef]);

  // Lightweight 320x180 instant preview underlay (eliminates blank gray boxes during fast scrubbing)
  useEffect(() => {
    if (!deck || (!shouldPrefetchPreview && !shouldRender)) return undefined;
    const cachedPrev = slideCache?.getPreview(cacheKey);
    if (cachedPrev?.url) {
      setPreviewUrl((curr) => (curr === cachedPrev.url ? curr : cachedPrev.url));
      return undefined;
    }

    let cancelled = false;
    const runPreview = async () => {
      try {
        const model = await deck.loadSlide(slideNumber);
        if (cancelled || !model) return;
        const raster = await rasterizePptxSlideToWebpUrl(model, {
          width: PPTX_PREVIEW_WIDTH,
          height: PPTX_PREVIEW_HEIGHT,
          slideWidth: deck.slideWidth || 1280,
          slideHeight: deck.slideHeight || 720,
          quality: 0.65,
          searchQuery,
        });
        if (cancelled || !raster?.url) return;
        slideCache?.setPreview(cacheKey, raster);
        setPreviewUrl(raster.url);
      } catch {
        // non-fatal preview skip
      }
    };

    if (renderQueue) {
      renderQueue.enqueue({
        key: `${cacheKey}::preview`,
        pageNumber: slideNumber,
        tier: 'preview',
        run: runPreview,
      });
    } else {
      runPreview();
    }

    return () => {
      cancelled = true;
    };
  }, [deck, slideNumber, cacheKey, slideCache, renderQueue, shouldPrefetchPreview, shouldRender, searchQuery]);

  // Crisp 1600x900 unified WebP slide texture (30-slide LRU cached, GPU-predecoded via img.decode())
  useEffect(() => {
    if (!deck || !shouldRender) return undefined;
    const cachedFull = slideCache?.getFull(cacheKey);
    if (cachedFull?.url) {
      setFullUrl((curr) => (curr === cachedFull.url ? curr : cachedFull.url));
      return undefined;
    }

    let cancelled = false;
    const runFull = async () => {
      try {
        const model = await deck.loadSlide(slideNumber);
        if (cancelled || !model) return;
        const raster = await rasterizePptxSlideToWebpUrl(model, {
          width: PPTX_RASTER_WIDTH,
          height: PPTX_RASTER_HEIGHT,
          slideWidth: deck.slideWidth || 1280,
          slideHeight: deck.slideHeight || 720,
          quality: 0.84,
          searchQuery,
        });
        if (cancelled || !raster?.url) return;
        slideCache?.setFull(cacheKey, raster);
        setFullUrl(raster.url);
      } catch {
        // non-fatal slide raster error
      }
    };

    if (renderQueue) {
      renderQueue.enqueue({
        key: `${cacheKey}::full`,
        pageNumber: slideNumber,
        tier: 'base',
        run: runFull,
      });
    } else {
      runFull();
    }

    return () => {
      cancelled = true;
    };
  }, [deck, slideNumber, cacheKey, slideCache, renderQueue, shouldRender, searchQuery]);

  return (
    <div
      ref={cardRef}
      dir="ltr"
      data-slide-number={slideNumber}
      data-page-number={slideNumber}
      data-slide-width={PPTX_RASTER_WIDTH}
      data-slide-height={PPTX_RASTER_HEIGHT}
      data-testid={`pptx-slide-${slideNumber}`}
      style={{
        width: `${safeW}px`,
        height: `${safeH}px`,
        minHeight: `${safeH}px`,
        position: 'relative',
        overflow: 'visible',
        transformOrigin: 'top left',
        unicodeBidi: 'plaintext',
        lineHeight: 1.25,
      }}
      className="aspect-video shrink-0 rounded-xl shadow-xl border border-black/15 dark:border-white/12 bg-white select-none"
    >
      <div className="absolute inset-0 rounded-xl overflow-hidden bg-white">
        {/* Layer 0: Instant 320x180 preview underlay */}
        {previewUrl && (
          <img
            src={previewUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 0 }}
            className={`pointer-events-none select-none ${paperToneClass}`}
          />
        )}

        {/* Single Unified 1600x900 Crisp WebP Slide Image (30-slide LRU; never swaps on zoom!) */}
        {fullUrl && (
          <img
            src={fullUrl}
            alt=""
            decoding="async"
            draggable={false}
            data-testid={`pptx-raster-img-${slideNumber}`}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 2 }}
            className={`pointer-events-none select-none ${paperToneClass}`}
          />
        )}

        {!fullUrl && !previewUrl && (
          <div className="absolute inset-0 z-[1] flex flex-col items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-900 text-zinc-400">
            <Loader2 className="w-5 h-5 animate-spin text-[#DC2626]" />
            <span className="text-xs font-mono font-bold tabular-nums">
              {slideNumber} / {totalSlides}
            </span>
          </div>
        )}
      </div>
    </div>
  );
});

/**
 * Ahmed's Paper v4.1 — Unified 16:9 Rasterized PPTX Document Reader
 * - Renders 1600x900 16:9 slides to GPU-predecoded WebP Blob URLs (~80KB each)
 * - 30-slide in-memory LRU cache + 4-slide directional lookahead prefetch (60fps zero-lag scroll)
 * - Shares the PDF reader's single-layer GPU focal-point double-tap (1.0x <-> 2.2x),
 *   2-finger pinch zoom, and unrestricted 360° 2D pan controller with ZERO flicker
 * - Compiles crisp 1600x900 slides directly to a 16:9 multi-page PDF via exportMirvaFile()
 */
export function PptxDocumentViewer({
  docKey = '',
  bytes,
  fileName = 'presentation.pptx',
  initialSlide = 1,
  paperTone = 'original',
  searchQuery = '',
  laserActive = false,
  laserColor = '#E11D48',
  stylusOnly = false,
  chromeVisible = true,
  lockedTopInsetPx = 0,
  onChromeVisibleChange,
  onScrollAutoHide,
  onSingleTapToggle,
  onToggleLaser,
  onSelectLaserColor,
  onPageCountResolved,
  onSlideChange,
  onNotify,
}) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const scrollElRef = useRef(null);
  const slidesSizerRef = useRef(null);
  const slidesWrapperRef = useRef(null);
  const slideCardRefs = useRef(new Map());
  const slideCounterTextRef = useRef(null);
  const scrollMetricsRef = useRef({ scrollTop: 0, direction: 'down' });
  const scrollSettleTimerRef = useRef(null);
  const lastScrollTopRef = useRef(0);
  const chromeVisibleRef = useRef(chromeVisible);
  chromeVisibleRef.current = chromeVisible;
  const onChromeVisibleChangeRef = useRef(onChromeVisibleChange);
  onChromeVisibleChangeRef.current = onChromeVisibleChange;
  const onScrollAutoHideRef = useRef(onScrollAutoHide);
  onScrollAutoHideRef.current = onScrollAutoHide;
  const onSingleTapToggleRef = useRef(onSingleTapToggle);
  onSingleTapToggleRef.current = onSingleTapToggle;

  const initialSlideRef = useRef(initialSlide);
  initialSlideRef.current = initialSlide;
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;
  const onPageCountResolvedRef = useRef(onPageCountResolved);
  onPageCountResolvedRef.current = onPageCountResolved;
  const onSlideChangeRef = useRef(onSlideChange);
  onSlideChangeRef.current = onSlideChange;

  const currentSlideRef = useRef(Math.max(1, Number(initialSlide) || 1));

  // Shared 30-slide LRU cache + prioritized visible render queue
  const slideCacheRef = useRef(null);
  if (!slideCacheRef.current) {
    slideCacheRef.current = createPdfPageLruCache({ maxFullPages: 30, maxPreviews: 160 });
  }
  const renderQueueRef = useRef(null);
  if (!renderQueueRef.current) {
    renderQueueRef.current = createPrioritizedPdfRenderQueue({ maxConcurrency: 2, maxKeepDistance: 5 });
  }

  const [localChromeVisible, setLocalChromeVisible] = useState(true);
  const isHeaderShown = onChromeVisibleChange ? chromeVisible : localChromeVisible;
  const setHeaderShown = useCallback((next) => {
    const resolved = typeof next === 'function' ? next(chromeVisibleRef.current) : Boolean(next);
    chromeVisibleRef.current = resolved;
    if (onChromeVisibleChangeRef.current) {
      onChromeVisibleChangeRef.current(resolved);
    } else {
      setLocalChromeVisible(resolved);
    }
  }, []);

  const [deck, setDeck] = useState(null);
  const [status, setStatus] = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [currentSlide, setCurrentSlide] = useState(() => Math.max(1, Number(initialSlide) || 1));
  const [scrollDirection, setScrollDirection] = useState('down');
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [slideSnippets, setSlideSnippets] = useState({});
  const [zoom, setZoom] = useState(OFFICE_MIN_ZOOM);
  const zoomRef = useRef(OFFICE_MIN_ZOOM);
  zoomRef.current = zoom;
  const [exportProgress, setExportProgress] = useState(null);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 390
  );
  const [baseStageSize, setBaseStageSize] = useState({ width: 0, height: 0 });

  // Gesture / animation refs for pure single-layer GPU focal zoom (identical to PDF reader)
  const pinchRef = useRef(null);
  const pinchRafRef = useRef(null);
  const animRafRef = useRef(null);
  const lastTapRef = useRef(null);
  const singleTapTimerRef = useRef(null);
  const touchDownRef = useRef(null);
  const lastPinchEndRef = useRef(0);

  const effectiveDocKey = docKey || `${fileName}:${bytes?.byteLength || 0}`;

  const registerSlideCardRef = useCallback((slideNum, el) => {
    if (el) slideCardRefs.current.set(slideNum, el);
    else slideCardRefs.current.delete(slideNum);
  }, []);

  // Cleanup LRU cache & queue on unmount
  useEffect(() => {
    return () => {
      renderQueueRef.current?.cancelAll();
      slideCacheRef.current?.clearAll();
      if (animRafRef.current) window.cancelAnimationFrame(animRafRef.current);
      if (pinchRafRef.current) window.cancelAnimationFrame(pinchRafRef.current);
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (scrollSettleTimerRef.current) window.clearTimeout(scrollSettleTimerRef.current);
    };
  }, []);

  // Measure scroll viewport width
  useEffect(() => {
    const el = scrollElRef.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const updateW = () => {
      const w = Math.floor(el.clientWidth || el.getBoundingClientRect().width || 0);
      if (w > 0) {
        setViewportWidth((prev) => (Math.abs(prev - w) > 1 ? w : prev));
      }
    };
    updateW();
    const ro = new ResizeObserver(updateW);
    ro.observe(el);
    return () => ro.disconnect();
  }, [status]);

  // Measure unscaled 1.0x slidesWrapperRef dimensions for pure GPU sizer container
  useEffect(() => {
    const wrapper = slidesWrapperRef.current;
    if (!wrapper || typeof ResizeObserver !== 'function') return undefined;
    const measure = () => {
      const w = wrapper.offsetWidth || 0;
      const h = wrapper.offsetHeight || 0;
      if (w > 0 && h > 0) {
        setBaseStageSize((prev) =>
          Math.abs(prev.width - w) > 1 || Math.abs(prev.height - h) > 1 ? { width: w, height: h } : prev
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, [deck, viewportWidth, status]);

  // Parse PPTX archive strictly ONCE per opened document key/bytes
  useEffect(() => {
    if (!bytes) return undefined;
    let cancelled = false;
    let openedDeck = null;

    renderQueueRef.current?.cancelAll();
    slideCacheRef.current?.clearAll();
    setStatus('loading');
    setErrorMsg('');
    setDeck(null);
    zoomRef.current = OFFICE_MIN_ZOOM;
    setZoom(OFFICE_MIN_ZOOM);
    setSlideSnippets({});

    openPptxDeck(bytes)
      .then((d) => {
        if (cancelled) {
          d.revokeAll();
          return;
        }
        openedDeck = d;
        const startSlide = Math.max(
          1,
          Math.min(d.slideCount || 1, Number(initialSlideRef.current) || 1)
        );
        currentSlideRef.current = startSlide;
        renderQueueRef.current?.setAnchorPage(startSlide);
        setDeck(d);
        setCurrentSlide(startSlide);
        setStatus('ready');
        onPageCountResolvedRef.current?.(d.slideCount);
        onSlideChangeRef.current?.(startSlide, d.slideCount);

        if (startSlide > 1) {
          window.requestAnimationFrame(() => {
            const targetEl = slideCardRefs.current.get(startSlide);
            if (targetEl) {
              targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
            }
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            isEnRef.current
              ? 'Could not open this PowerPoint presentation. It may be corrupted or encrypted.'
              : 'تعذّر فتح عرض PowerPoint هذا — قد يكون تالفاً أو محمياً بكلمة مرور.'
          );
        }
      });

    return () => {
      cancelled = true;
      renderQueueRef.current?.cancelAll();
      slideCacheRef.current?.clearAll();
      if (openedDeck) openedDeck.revokeAll();
    };
  }, [effectiveDocKey, bytes]);

  // Focal anchor capture via DOM getBoundingClientRect() (zero offsetParent/gap drift)
  const captureFocalAnchor = useCallback((focalClientX, focalClientY) => {
    const container = scrollElRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const cx = Number.isFinite(focalClientX) ? focalClientX : rect.left + rect.width / 2;
    const cy = Number.isFinite(focalClientY) ? focalClientY : rect.top + rect.height / 2;
    const focalX = cx - rect.left;
    const focalY = cy - rect.top;
    const startScrollLeft = container.scrollLeft;
    const startScrollTop = container.scrollTop;
    const contentX = startScrollLeft + focalX;
    const contentY = startScrollTop + focalY;

    const anchorSlideNum =
      resolveSlideAtViewportY(cy, container) || Math.max(1, Number(currentSlideRef.current) || 1);
    const slideEl =
      slideCardRefs.current.get(anchorSlideNum) ||
      container.querySelector(`[data-slide-number="${anchorSlideNum}"]`);
    const slideRect = slideEl?.getBoundingClientRect?.() || null;

    return {
      focalX,
      focalY,
      startScrollLeft,
      startScrollTop,
      contentX,
      contentY,
      anchorSlideNum: slideRect ? anchorSlideNum : null,
      slideU: slideRect && slideRect.width > 0 ? (cx - slideRect.left) / slideRect.width : null,
      slideV: slideRect && slideRect.height > 0 ? (cy - slideRect.top) / slideRect.height : null,
    };
  }, []);

  // Single-frame pure GPU focal zoom commit (identical to PDF reader — ZERO flicker, ZERO layout jump!)
  const commitFocalZoom = useCallback(
    (targetScale, focalClientX, focalClientY, extraPanX = 0, extraPanY = 0, preAnchor = null) => {
      const nextScale = clampOfficeZoom(targetScale);
      const prevScale = zoomRef.current;
      const container = scrollElRef.current;
      const wrapper = slidesWrapperRef.current;
      const sizer = slidesSizerRef.current;

      if (!container || !wrapper) {
        zoomRef.current = nextScale;
        setZoom(nextScale);
        return;
      }

      if (Math.abs(nextScale - prevScale) < 0.002) {
        wrapper.style.transformOrigin = '0 0';
        wrapper.style.transform = `translate3d(0px, 0px, 0) scale(${nextScale})`;
        return;
      }

      const anchor = preAnchor || captureFocalAnchor(focalClientX, focalClientY);
      const baseW = wrapper.offsetWidth || baseStageSize.width || container.clientWidth;
      const baseH = wrapper.offsetHeight || baseStageSize.height || 0;

      if (sizer && baseW > 0) {
        sizer.style.width = nextScale > 1.005 ? `${Math.round(baseW * nextScale)}px` : '100%';
      }
      if (sizer && baseH > 0) {
        sizer.style.height = nextScale > 1.005 ? `${Math.round(baseH * nextScale)}px` : 'auto';
      }
      wrapper.style.transformOrigin = '0 0';
      wrapper.style.transform = `translate3d(0px, 0px, 0) scale(${nextScale})`;

      flushSync(() => {
        zoomRef.current = nextScale;
        setZoom(nextScale);
      });

      let targetScrollLeft = 0;
      let targetScrollTop = container.scrollTop;

      if (anchor && anchor.anchorSlideNum != null && anchor.slideU != null && anchor.slideV != null) {
        const slideEl =
          slideCardRefs.current.get(anchor.anchorSlideNum) ||
          container.querySelector(`[data-slide-number="${anchor.anchorSlideNum}"]`);
        if (slideEl) {
          const originRect = (sizer || wrapper).getBoundingClientRect();
          const slideRect = slideEl.getBoundingClientRect();
          if (slideRect.width > 0 && slideRect.height > 0) {
            const newContentX = slideRect.left - originRect.left + anchor.slideU * slideRect.width;
            const newContentY = slideRect.top - originRect.top + anchor.slideV * slideRect.height;
            targetScrollLeft = Math.max(0, Math.round(newContentX - anchor.focalX - extraPanX));
            targetScrollTop = Math.max(0, Math.round(newContentY - anchor.focalY - extraPanY));
          }
        }
      } else if (anchor) {
        const ratio = nextScale / Math.max(0.1, prevScale);
        targetScrollLeft = Math.max(0, Math.round(anchor.contentX * ratio - anchor.focalX - extraPanX));
        targetScrollTop = Math.max(0, Math.round(anchor.contentY * ratio - anchor.focalY - extraPanY));
      }

      if (nextScale <= 1.005) {
        targetScrollLeft = 0;
      }
      lastScrollTopRef.current = targetScrollTop;
      scrollMetricsRef.current.scrollTop = targetScrollTop;
      container.scrollLeft = targetScrollLeft;
      container.scrollTop = targetScrollTop;
    },
    [baseStageSize.height, baseStageSize.width, captureFocalAnchor]
  );

  // Smooth 200ms cubic-bezier(0.22, 1, 0.36, 1) pure GPU focal zoom animation (double-tap & +/- buttons)
  const animateZoomTo = useCallback(
    (targetScale, focalClientX, focalClientY) => {
      if (animRafRef.current) {
        window.cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
      const container = scrollElRef.current;
      const wrapper = slidesWrapperRef.current;
      const goalScale = clampOfficeZoom(targetScale);
      const startScale = zoomRef.current;

      if (!container || !wrapper || Math.abs(goalScale - startScale) < 0.01) {
        commitFocalZoom(goalScale, focalClientX, focalClientY);
        return;
      }

      const rect = container.getBoundingClientRect();
      const fx = Number.isFinite(focalClientX) ? focalClientX : rect.left + rect.width / 2;
      const fy = Number.isFinite(focalClientY) ? focalClientY : rect.top + rect.height / 2;
      const anchor = captureFocalAnchor(fx, fy);
      const contentX = fx - rect.left + container.scrollLeft;
      const contentY = fy - rect.top + container.scrollTop;
      const startTs = performance.now();
      const durationMs = 200;

      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTs) / durationMs));
        const eased = rawT >= 1 ? 1 : 1 - Math.pow(1 - rawT, 3.6);
        const curScale = startScale + (goalScale - startScale) * eased;
        const relScale = curScale / startScale;
        const tx = contentX - contentX * relScale;
        const ty = contentY - contentY * relScale;

        wrapper.style.willChange = 'transform';
        wrapper.style.transformOrigin = '0 0';
        wrapper.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${curScale.toFixed(5)})`;

        if (rawT < 1) {
          animRafRef.current = window.requestAnimationFrame(step);
        } else {
          animRafRef.current = null;
          commitFocalZoom(goalScale, fx, fy, 0, 0, anchor);
        }
      };

      animRafRef.current = window.requestAnimationFrame(step);
    },
    [captureFocalAnchor, commitFocalZoom]
  );

  // Native touch pinch, focal double-tap (1.0x <-> 2.2x), single-tap chrome toggle, and Ctrl+wheel zoom
  useEffect(() => {
    if (status !== 'ready') return undefined;
    const container = scrollElRef.current;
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
        if (animRafRef.current) {
          window.cancelAnimationFrame(animRafRef.current);
          animRafRef.current = null;
        }
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
        const midX = (t0.clientX + t1.clientX) / 2;
        const midY = (t0.clientY + t1.clientY) / 2;
        const anchor = captureFocalAnchor(midX, midY);
        if (!anchor) return;

        pinchRef.current = {
          startDist: dist,
          startZoom: zoomRef.current,
          startMidX: midX,
          startMidY: midY,
          lastMidX: midX,
          lastMidY: midY,
          lastZoom: zoomRef.current,
          lastTx: 0,
          lastTy: 0,
          anchor,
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
      if (e.cancelable) e.preventDefault();

      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const dist = Math.max(10, Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY));
      const midX = (t0.clientX + t1.clientX) / 2;
      const midY = (t0.clientY + t1.clientY) / 2;
      const g = pinchRef.current;

      const targetZoom = clampOfficeZoom(g.startZoom * (dist / g.startDist));
      const relScale = targetZoom / g.startZoom;
      const panDx = midX - g.startMidX;
      const panDy = midY - g.startMidY;
      const tx = g.anchor.contentX - g.anchor.contentX * relScale + panDx;
      const ty = g.anchor.contentY - g.anchor.contentY * relScale + panDy;

      g.lastZoom = targetZoom;
      g.lastMidX = midX;
      g.lastMidY = midY;
      g.lastTx = tx;
      g.lastTy = ty;

      if (!pinchRafRef.current) {
        pinchRafRef.current = window.requestAnimationFrame(() => {
          pinchRafRef.current = null;
          const snap = pinchRef.current;
          const wrapper = slidesWrapperRef.current;
          if (!snap || !wrapper) return;
          wrapper.style.willChange = 'transform';
          wrapper.style.transformOrigin = '0 0';
          wrapper.style.transform = `translate3d(${snap.lastTx.toFixed(2)}px, ${snap.lastTy.toFixed(2)}px, 0) scale(${snap.lastZoom.toFixed(5)})`;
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
        const panDx = snap.lastMidX - snap.startMidX;
        const panDy = snap.lastMidY - snap.startMidY;
        commitFocalZoom(snap.lastZoom, snap.startMidX, snap.startMidY, panDx, panDy, snap.anchor);
        return;
      }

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
          const next = zoomRef.current <= 1.05 ? PPTX_DOUBLE_TAP_ZOOM : OFFICE_MIN_ZOOM;
          animateZoomTo(next, touch.clientX, touch.clientY);
        } else {
          lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
          if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = window.setTimeout(() => {
            singleTapTimerRef.current = null;
            if (onSingleTapToggleRef.current) {
              onSingleTapToggleRef.current();
            } else {
              setHeaderShown((v) => !v);
            }
          }, 220);
        }
      }
    };

    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.005);
      const next = clampOfficeZoom(zoomRef.current * factor);
      commitFocalZoom(next, e.clientX, e.clientY);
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
  }, [status, animateZoomTo, captureFocalAnchor, commitFocalZoom, setHeaderShown]);

  // Zero-state-update active scroll tracking + 120ms debounced 4-slide directional lookahead
  useEffect(() => {
    if (status !== 'ready' || !deck) return undefined;
    const container = scrollElRef.current;
    if (!container) return undefined;

    let rafId = null;
    const scanViewport = ({ commitReactState = false } = {}) => {
      rafId = null;
      const cRect = container.getBoundingClientRect();
      const bestSlide =
        resolveSlideAtViewportY(cRect.top + cRect.height * 0.45, container) ||
        currentSlideRef.current ||
        1;

      if (slideCounterTextRef.current) {
        slideCounterTextRef.current.textContent = `${bestSlide} / ${deck.slideCount}`;
      }
      currentSlideRef.current = bestSlide;
      renderQueueRef.current?.setAnchorPage(bestSlide);

      if (!commitReactState) return;

      const dir = scrollMetricsRef.current.direction;
      setScrollDirection((prev) => (prev !== dir ? dir : prev));
      setCurrentSlide((prev) => (prev !== bestSlide ? bestSlide : prev));
      onSlideChangeRef.current?.(bestSlide, deck.slideCount);
    };

    const onScroll = () => {
      const st = container.scrollTop || 0;
      const prevSt = scrollMetricsRef.current.scrollTop;
      const delta = st - prevSt;
      if (Math.abs(delta) > 2) {
        scrollMetricsRef.current.direction = delta > 0 ? 'down' : 'up';
      }
      scrollMetricsRef.current.scrollTop = st;
      lastScrollTopRef.current = st;

      if (Math.abs(delta) > 6 && st > 12) {
        if (onScrollAutoHideRef.current) {
          onScrollAutoHideRef.current();
        } else if (chromeVisibleRef.current) {
          setHeaderShown(false);
        }
      }

      if (!rafId) {
        rafId = window.requestAnimationFrame(() => scanViewport({ commitReactState: false }));
      }
      if (scrollSettleTimerRef.current) window.clearTimeout(scrollSettleTimerRef.current);
      scrollSettleTimerRef.current = window.setTimeout(() => {
        scrollSettleTimerRef.current = null;
        scanViewport({ commitReactState: true });
      }, 120);
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    scanViewport({ commitReactState: true });

    return () => {
      container.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (scrollSettleTimerRef.current) {
        window.clearTimeout(scrollSettleTimerRef.current);
        scrollSettleTimerRef.current = null;
      }
    };
  }, [status, deck, setHeaderShown]);

  // Lazily populate preview titles when Page Grid Navigator opens
  useEffect(() => {
    if (!navigatorOpen || !deck) return undefined;
    let cancelled = false;
    const loadBatch = async () => {
      const limit = Math.min(deck.slideCount, 50);
      for (let s = 1; s <= limit; s += 1) {
        if (cancelled) return;
        try {
          const model = await deck.loadSlide(s);
          if (cancelled || !model) return;
          const preview = String(model.plainText || '').replace(/\s+/g, ' ').trim().slice(0, 72);
          setSlideSnippets((prev) =>
            prev[s] === preview ? prev : { ...prev, [s]: preview }
          );
        } catch {
          // skip unreadable slide preview
        }
      }
    };
    loadBatch();
    return () => {
      cancelled = true;
    };
  }, [navigatorOpen, deck]);

  const jumpToSlide = useCallback(
    (target) => {
      if (!deck) return;
      const clamped = Math.max(1, Math.min(deck.slideCount, target));
      currentSlideRef.current = clamped;
      renderQueueRef.current?.setAnchorPage(clamped);
      setCurrentSlide(clamped);
      onSlideChangeRef.current?.(clamped, deck.slideCount);

      const el = slideCardRefs.current.get(clamped);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [deck]
  );

  // Close Slide Navigator Grid on Escape
  useEffect(() => {
    if (!navigatorOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setNavigatorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigatorOpen]);

  const handleSaveAsPdf = async () => {
    if (!deck || exportProgress) return;
    setExportProgress({
      percent: 4,
      label: isEn ? 'Preparing 16:9 slide PDF export…' : 'جاري تجهيز تصدير شرائح 16:9...',
    });
    try {
      const res = await compileRasterizedPptxToPdf(deck, {
        onProgress: (p) => setExportProgress({ percent: p.percent, label: p.label }),
      });
      const base = String(fileName || 'presentation').replace(/\.[^.]+$/, '');
      const outName = `${base}.pdf`;
      if (typeof saveGeneratedOutput === 'function') {
        await saveGeneratedOutput({
          name: outName,
          bytes: res.bytes,
          pageCount: res.pageCount,
          docType: 'pdf',
          sourceTool: 'تحويل أوفيس',
          openImmediately: true,
        });
      } else {
        await exportMirvaFile(res.bytes, outName, 'application/pdf');
      }
    } catch {
      onNotify?.(
        isEn ? 'Failed to export presentation to PDF.' : 'تعذّر تحويل العرض إلى PDF.',
        'error'
      );
    } finally {
      setExportProgress(null);
    }
  };

  const paperToneClass = useMemo(
    () => TONE_CLASS_MAP[paperTone] || TONE_CLASS_MAP.original,
    [paperTone]
  );

  const slideNumbers = useMemo(() => {
    if (!deck || !deck.slideCount) return [];
    return Array.from({ length: deck.slideCount }, (_, idx) => idx + 1);
  }, [deck]);

  const baseSlideWidth = Math.max(240, Math.min(960, viewportWidth - OFFICE_SIDE_PAD_PX * 2));
  const lookAhead = scrollDirection === 'down' ? 4 : 2;
  const lookBehind = scrollDirection === 'up' ? 4 : 2;

  return (
    <div
      data-testid="pptx-document-viewer"
      className="relative flex-1 min-h-0 flex flex-col bg-[#000000] overflow-hidden"
    >
      {/* Locked-Inset GPU-Composited PPTX Sub-Toolbar (shrink-0 on every button -> zero overlap) */}
      <div
        data-reader-floating-ui="true"
        data-testid="pptx-top-toolbar"
        style={{
          top: `${lockedTopInsetPx + 58}px`,
          transform: isHeaderShown ? 'translate3d(0, 0, 0)' : 'translate3d(0, -160%, 0)',
          opacity: isHeaderShown ? 1 : 0,
          transition: 'transform 180ms ease-out, opacity 180ms ease-out',
          willChange: 'transform, opacity',
        }}
        className={`absolute inset-x-0 z-30 isolate select-none py-1.5 border-b border-white/10 flex items-center justify-between gap-2 px-3 bg-[#111114]/95 text-white ${
          isHeaderShown ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 shrink-0">
          <span className="shrink-0 px-2 py-0.5 rounded-md bg-[#EA580C]/20 text-[#FB923C] text-[10px] font-extrabold tracking-wide whitespace-nowrap">
            PPTX
          </span>
          {deck && (
            <button
              type="button"
              onClick={() => setNavigatorOpen(true)}
              data-testid="pptx-slide-grid-btn"
              className="shrink-0 h-7 px-2.5 rounded-lg border border-white/15 hover:border-[#DC2626] inline-flex items-center gap-1.5 text-xs font-mono font-bold tabular-nums text-white/90 transition-colors"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#FB923C] shrink-0" />
              <span ref={slideCounterTextRef} dir="ltr" className="shrink-0">
                {currentSlide} / {deck.slideCount}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={zoom <= OFFICE_MIN_ZOOM + 0.01}
            onClick={() => animateZoomTo(clampOfficeZoom(zoomRef.current - 0.25))}
            aria-label={isEn ? 'Zoom Out' : 'تصغير'}
            data-testid="pptx-zoom-out-btn"
            className="hidden sm:inline-flex shrink-0 w-8 h-8 rounded-lg border border-white/15 items-center justify-center disabled:opacity-35"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span
            dir="ltr"
            data-testid="pptx-zoom-label"
            className="shrink-0 text-[11px] font-mono font-bold tabular-nums min-w-[2.5rem] whitespace-nowrap text-center text-white/90"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={zoom >= OFFICE_MAX_ZOOM - 0.01}
            onClick={() => animateZoomTo(clampOfficeZoom(zoomRef.current + 0.25))}
            aria-label={isEn ? 'Zoom In' : 'تكبير'}
            data-testid="pptx-zoom-in-btn"
            className="hidden sm:inline-flex shrink-0 w-8 h-8 rounded-lg border border-white/15 items-center justify-center disabled:opacity-35"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={status !== 'ready' || Boolean(exportProgress)}
            onClick={handleSaveAsPdf}
            data-testid="pptx-export-pdf-btn"
            className="shrink-0 h-7 sm:h-8 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
          >
            {exportProgress ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : (
              <FileDown className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isEn ? 'Save as PDF' : 'حفظ كـ PDF'}</span>
          </button>
        </div>
      </div>

      {/* Laser Glow Color Selector */}
      {laserActive && typeof onSelectLaserColor === 'function' && (
        <div
          style={{ top: `${lockedTopInsetPx + 102}px` }}
          className="absolute inset-x-0 z-30 flex items-center justify-center gap-2 py-1.5 px-3 bg-black/85 text-white border-b border-white/10"
        >
          <span className="text-[11px] font-bold">
            {isEn ? 'Laser Pen Active' : 'قلم الليزر نشط'}
          </span>
          <div className="flex items-center gap-1.5">
            {LASER_GLOW_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-label={isEn ? c.labelEn : c.labelAr}
                onClick={() => onSelectLaserColor(c.hex)}
                style={{ backgroundColor: c.hex }}
                className={`w-4 h-4 rounded-full border ${
                  laserColor === c.hex ? 'border-white scale-125 ring-2 ring-white/40' : 'border-white/40'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={onToggleLaser}
            aria-label={isEn ? 'Close Laser' : 'إغلاق الليزر'}
            className="ms-1 p-1 rounded-md hover:bg-white/15"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Export Progress Banner */}
      {exportProgress && (
        <div
          data-testid="pptx-export-progress"
          style={{ top: `${lockedTopInsetPx + 102}px` }}
          className="absolute inset-x-0 z-30 px-4 py-2 bg-[#111114] border-b border-[#DC2626]/35 text-white space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC2626]" />
              {exportProgress.label}
            </span>
            <span dir="ltr" className="font-mono tabular-nums text-white/80">
              {exportProgress.percent}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-[#DC2626] transition-all duration-150"
              style={{ width: `${Math.max(4, exportProgress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {status === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-white/70">
          <Loader2 className="w-7 h-7 animate-spin text-[#DC2626]" />
          <p className="text-xs font-bold">
            {isEn ? `Opening ${fileName}…` : `جاري فتح ${fileName}...`}
          </p>
        </div>
      )}

      {status === 'error' && (
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-5 rounded-2xl border border-[#DC2626]/40 bg-[#141416] text-center space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-[#DC2626] mx-auto" />
            <p className="text-sm font-extrabold text-white">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Unified Single-Layer GPU Focal Zoom + 360° 2D Pan + 16:9 Rasterized Slide Stack */}
      {status === 'ready' && deck && (
        <div dir="ltr" className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            ref={scrollElRef}
            dir="ltr"
            data-testid="pptx-pinch-viewport"
            onDoubleClick={(e) => {
              if (e.target?.closest?.('button, a, input, [data-reader-floating-ui="true"]')) return;
              if (singleTapTimerRef.current) {
                window.clearTimeout(singleTapTimerRef.current);
                singleTapTimerRef.current = null;
              }
              const next = zoomRef.current <= 1.05 ? PPTX_DOUBLE_TAP_ZOOM : OFFICE_MIN_ZOOM;
              animateZoomTo(next, e.clientX, e.clientY);
            }}
            style={{
              WebkitOverflowScrolling: 'touch',
              touchAction: zoom > 1.02 ? 'pan-x pan-y' : 'pan-y',
              overscrollBehavior: 'contain',
            }}
            className="flex-1 min-h-0 overflow-auto no-scrollbar"
          >
            <div
              ref={slidesSizerRef}
              dir="ltr"
              style={{
                position: 'relative',
                width:
                  zoom > 1.005 && baseStageSize.width > 0
                    ? `${Math.round(baseStageSize.width * zoom)}px`
                    : '100%',
                height:
                  zoom > 1.005 && baseStageSize.height > 0
                    ? `${Math.round(baseStageSize.height * zoom)}px`
                    : 'auto',
                minHeight: '100%',
              }}
            >
              <div
                ref={slidesWrapperRef}
                dir="ltr"
                data-testid="pptx-vertical-stack"
                style={{
                  transformOrigin: '0 0',
                  transform: `translate3d(0px, 0px, 0) scale(${zoom})`,
                  willChange: 'transform',
                  backfaceVisibility: 'hidden',
                  width:
                    zoom > 1.005 && baseStageSize.width > 0
                      ? `${baseStageSize.width}px`
                      : '100%',
                  paddingTop: `${lockedTopInsetPx + 112}px`,
                }}
                className="relative flex flex-col items-center gap-4 px-2.5 pb-12 min-h-full"
              >
                {slideNumbers.map((slideNum) => {
                  const shouldRender =
                    slideNum >= currentSlide - lookBehind && slideNum <= currentSlide + lookAhead;
                  const shouldPrefetchPreview =
                    slideNum >= currentSlide - (lookBehind + 2) &&
                    slideNum <= currentSlide + (lookAhead + 2);

                  return (
                    <PptxRasterSlideCard
                      key={`${effectiveDocKey}-s-${slideNum}`}
                      deck={deck}
                      docKey={effectiveDocKey}
                      slideNumber={slideNum}
                      totalSlides={deck.slideCount}
                      shouldRender={shouldRender}
                      shouldPrefetchPreview={shouldPrefetchPreview}
                      baseWidthPx={baseSlideWidth}
                      paperToneClass={paperToneClass}
                      searchQuery={searchQuery}
                      slideCache={slideCacheRef.current}
                      renderQueue={renderQueueRef.current}
                      registerRef={registerSlideCardRef}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Fast vertical side scrubber (auto-hidden during zoomed 360° panning so right edge never collides) */}
          <SmartRightScrollbar
            scrollContainerRef={scrollElRef}
            visible={status === 'ready' && Boolean(deck) && zoom <= 1.02}
          />
        </div>
      )}

      {/* Quick Slide Navigator Grid Sheet (z-[110]) */}
      {navigatorOpen && deck && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="pptx-slide-navigator-sheet"
          onClick={() => setNavigatorOpen(false)}
          className="fixed inset-0 z-[110] bg-black/75 flex items-end sm:items-center justify-center p-3 sm:p-6 select-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-2xl max-h-[82vh] rounded-3xl border border-white/15 bg-[#121216] text-white shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-[#FB923C]" />
                <h3 className="text-sm font-extrabold">
                  {isEn ? `Slide Navigator (${deck.slideCount})` : `مستعرض الشرائح (${deck.slideCount})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setNavigatorOpen(false)}
                aria-label={isEn ? 'Close' : 'إغلاق'}
                className="w-8 h-8 rounded-xl hover:bg-white/10 flex items-center justify-center text-white/75"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {slideNumbers.map((sNum) => {
                const isActive = sNum === currentSlide;
                const snippet = slideSnippets[sNum] || '';
                return (
                  <button
                    key={sNum}
                    type="button"
                    onClick={() => {
                      setNavigatorOpen(false);
                      jumpToSlide(sNum);
                    }}
                    className={`group rounded-2xl p-2.5 text-start border transition-all active:scale-[0.98] flex flex-col gap-1.5 ${
                      isActive
                        ? 'border-[#DC2626] bg-[#DC2626]/15 ring-1 ring-[#DC2626]'
                        : 'border-white/10 bg-white/[0.04] hover:border-white/25'
                    }`}
                  >
                    <div className="w-full aspect-video rounded-xl bg-black/60 border border-white/10 px-2.5 py-2 flex flex-col justify-between overflow-hidden">
                      <span
                        dir="ltr"
                        className={`self-start px-1.5 py-0.5 rounded-md text-[10px] font-mono font-extrabold ${
                          isActive ? 'bg-[#DC2626] text-white' : 'bg-white/10 text-white/80'
                        }`}
                      >
                        #{sNum}
                      </span>
                      <p dir="auto" className="text-[10px] leading-snug text-white/75 line-clamp-2">
                        {snippet || (isEn ? `Slide ${sNum}` : `الشريحة ${sNum}`)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Ephemeral Vanishing Presentation Laser Canvas Overlay */}
      <LaserOverlayCanvas
        active={Boolean(laserActive)}
        color={laserColor}
        stylusOnly={stylusOnly}
        scrollContainerRef={scrollElRef}
      />
    </div>
  );
}

export default PptxDocumentViewer;
