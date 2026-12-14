import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
} from '../../utils/officeViewportMath.js';
import { exportPptxToVisualPdf } from '../../utils/officePdfExport.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';
import { SmartRightScrollbar } from '../SmartRightScrollbar.jsx';
import { OfficePinchZoomViewport } from './OfficePinchZoomViewport.jsx';
import { PptxSlideContent } from './PptxSlideContent.jsx';
import { LaserOverlayCanvas, LASER_GLOW_COLORS } from './LaserOverlayCanvas.jsx';

const TONE_CLASS_MAP = {
  original: 'reader-tone-original',
  sepia: 'reader-tone-sepia',
  dim: 'reader-tone-dim',
  'smart-dark': 'reader-tone-smart-dark',
  'oled-dark': 'reader-tone-smart-dark',
};

const PptxVerticalPageCard = React.memo(function PptxVerticalPageCard({
  deck,
  slideNumber,
  totalSlides,
  shouldLoad,
  slideWidth = 1280,
  slideHeight = 720,
  targetWidthPx,
  paperToneClass,
  searchQuery,
  registerRef,
}) {
  const [slide, setSlide] = useState(null);
  const cardRef = useRef(null);
  const loadedDeckRef = useRef(null);

  const safeSlideW = Math.max(320, Number(slideWidth) || 1280);
  const safeSlideH = Math.max(180, Number(slideHeight) || 720);

  // Enforce Xodo-style crisp 16:9 page card frame; fit native slide content cleanly inside
  const pageFrameW = Math.max(240, Number(targetWidthPx) || 360);
  const pageFrameH = Math.round((pageFrameW * 9) / 16);
  const scale = Math.min(pageFrameW / safeSlideW, pageFrameH / safeSlideH);
  const offsetX = Math.max(0, (pageFrameW - safeSlideW * scale) / 2);
  const offsetY = Math.max(0, (pageFrameH - safeSlideH * scale) / 2);

  useEffect(() => {
    registerRef?.(slideNumber, cardRef.current);
    return () => registerRef?.(slideNumber, null);
  }, [slideNumber, registerRef]);

  useEffect(() => {
    if (!deck || !shouldLoad) return undefined;
    if (loadedDeckRef.current === deck && slide) return undefined;

    let cancelled = false;
    deck
      .loadSlide(slideNumber)
      .then((model) => {
        if (!cancelled && model) {
          loadedDeckRef.current = deck;
          setSlide(model);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [deck, slideNumber, shouldLoad, slide]);

  return (
    <div
      ref={cardRef}
      data-slide-number={slideNumber}
      data-slide-width={safeSlideW}
      data-slide-height={safeSlideH}
      data-testid={`pptx-slide-${slideNumber}`}
      style={{
        width: `${pageFrameW}px`,
        height: `${pageFrameH}px`,
        position: 'relative',
        overflow: 'hidden',
      }}
      className={`aspect-video shrink-0 rounded-xl shadow-xl border border-black/15 dark:border-white/12 bg-white ${paperToneClass}`}
    >
      <div
        dir="ltr"
        data-testid={`pptx-stage-${slideNumber}`}
        style={{
          position: 'absolute',
          top: `${offsetY}px`,
          left: `${offsetX}px`,
          width: `${safeSlideW}px`,
          height: `${safeSlideH}px`,
          minHeight: `${safeSlideH}px`,
          overflow: 'visible',
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          unicodeBidi: 'plaintext',
          lineHeight: 1.25,
        }}
        className="bg-white"
      >
        {!slide ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-900 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#DC2626]" />
            <span className="text-xs font-mono font-bold">
              {slideNumber} / {totalSlides}
            </span>
          </div>
        ) : (
          <PptxSlideContent
            slide={slide}
            slideNumber={slideNumber}
            searchQuery={searchQuery}
            showSlideNumberChip={false}
          />
        )}
      </div>
    </div>
  );
});

/**
 * Ahmed's Paper V4.0 — Xodo-Style Continuous 16:9 Vertical PPTX Document Reader
 * - Parses ZIP/XML strictly once per opened document ID/bytes (zero re-render loading flicker loop)
 * - Renders slides as a crisp 16:9 continuous vertical page stack with 16px gaps (no slideshow animations/arrows)
 * - Supports pinch-to-zoom, Page Grid Navigator jump sheet (z-[110]), and SmartRightScrollbar
 * - Revokes all created object URLs cleanly on unmount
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

  const viewportRef = useRef(null);
  const scrollElRef = useRef(null);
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

  // Stable refs decouple parent callbacks & initialSlide from ZIP parsing effect (prevents infinite reload loop)
  const initialSlideRef = useRef(initialSlide);
  initialSlideRef.current = initialSlide;
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;
  const onPageCountResolvedRef = useRef(onPageCountResolved);
  onPageCountResolvedRef.current = onPageCountResolved;
  const onSlideChangeRef = useRef(onSlideChange);
  onSlideChangeRef.current = onSlideChange;

  const currentSlideRef = useRef(Math.max(1, Number(initialSlide) || 1));

  const [localChromeVisible, setLocalChromeVisible] = useState(true);
  const isHeaderShown = onChromeVisibleChange ? chromeVisible : localChromeVisible;
  const setHeaderShown = useCallback(
    (next) => {
      const resolved = typeof next === 'function' ? next(chromeVisibleRef.current) : Boolean(next);
      chromeVisibleRef.current = resolved;
      if (onChromeVisibleChangeRef.current) {
        onChromeVisibleChangeRef.current(resolved);
      } else {
        setLocalChromeVisible(resolved);
      }
    },
    []
  );

  const [deck, setDeck] = useState(null);
  const [status, setStatus] = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [currentSlide, setCurrentSlide] = useState(() => Math.max(1, Number(initialSlide) || 1));
  const [loadedWindow, setLoadedWindow] = useState(() => new Set([1, 2, 3, 4]));
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [slideSnippets, setSlideSnippets] = useState({});
  const [zoom, setZoom] = useState(OFFICE_MIN_ZOOM);
  const [exportProgress, setExportProgress] = useState(null);

  const effectiveDocKey = docKey || `${fileName}:${bytes?.byteLength || 0}`;

  const registerSlideCardRef = useCallback((slideNum, el) => {
    if (el) slideCardRefs.current.set(slideNum, el);
    else slideCardRefs.current.delete(slideNum);
  }, []);

  // Parse PPTX archive strictly ONCE per opened document key/bytes
  useEffect(() => {
    if (!bytes) return undefined;
    let cancelled = false;
    let openedDeck = null;

    setStatus('loading');
    setErrorMsg('');
    setDeck(null);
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
        const initialLoaded = new Set();
        for (let s = Math.max(1, startSlide - 2); s <= Math.min(d.slideCount, startSlide + 4); s += 1) {
          initialLoaded.add(s);
        }
        setLoadedWindow(initialLoaded);
        setDeck(d);
        setCurrentSlide(startSlide);
        setStatus('ready');
        onPageCountResolvedRef.current?.(d.slideCount);
        onSlideChangeRef.current?.(startSlide, d.slideCount);

        // Scroll to restored slide if starting beyond slide 1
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
      if (openedDeck) openedDeck.revokeAll();
    };
  }, [effectiveDocKey, bytes]);

  // Zero-state-update active scroll tracking + 120ms debounced 4-slide directional lookahead
  useEffect(() => {
    if (status !== 'ready' || !deck) return undefined;
    const container = scrollElRef.current;
    if (!container) return undefined;

    let rafId = null;
    const scanViewport = ({ commitReactState = false } = {}) => {
      rafId = null;
      const cRect = container.getBoundingClientRect();
      const midY = cRect.top + cRect.height * 0.45;
      let bestSlide = currentSlideRef.current || 1;
      let bestDist = Infinity;

      slideCardRefs.current.forEach((el, slideNum) => {
        const r = el.getBoundingClientRect();
        const center = r.top + r.height / 2;
        const dist = Math.abs(center - midY);
        if (dist < bestDist) {
          bestDist = dist;
          bestSlide = slideNum;
        }
      });

      // Direct DOM text update for slide counter (zero React re-renders while actively scrolling)
      if (slideCounterTextRef.current) {
        slideCounterTextRef.current.textContent = `${bestSlide} / ${deck.slideCount}`;
      }
      currentSlideRef.current = bestSlide;

      if (!commitReactState) return;

      // 4-slide directional lookahead prefetch ([best-2..best+4] down, [best-4..best+2] up)
      const dir = scrollMetricsRef.current.direction;
      const start = Math.max(1, bestSlide - (dir === 'up' ? 4 : 2));
      const end = Math.min(deck.slideCount, bestSlide + (dir === 'down' ? 4 : 2));
      setLoadedWindow((prev) => {
        let changed = false;
        for (let s = start; s <= end; s += 1) {
          if (!prev.has(s)) {
            changed = true;
            break;
          }
        }
        if (!changed) return prev;
        const next = new Set(prev);
        for (let s = start; s <= end; s += 1) next.add(s);
        return next;
      });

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
  }, [status, deck]);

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
      setCurrentSlide(clamped);
      setLoadedWindow((prev) => {
        const next = new Set(prev);
        for (let s = Math.max(1, clamped - 2); s <= Math.min(deck.slideCount, clamped + 3); s += 1) {
          next.add(s);
        }
        return next;
      });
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
    if (!bytes || exportProgress) return;
    setExportProgress({
      percent: 4,
      label: isEn ? 'Preparing slide PDF export…' : 'جاري تجهيز تصدير الشرائح...',
    });
    try {
      const res = await exportPptxToVisualPdf(bytes, {
        onProgress: (p) => setExportProgress({ percent: p.percent, label: p.label }),
      });
      const base = String(fileName || 'presentation').replace(/\.[^.]+$/, '');
      const outName = `${base}.pdf`;
      await saveGeneratedOutput?.({
        name: outName,
        bytes: res.bytes,
        pageCount: res.pageCount,
        docType: 'pdf',
        sourceTool: 'تحويل أوفيس',
        openImmediately: true,
      });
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

  return (
    <div
      data-testid="pptx-document-viewer"
      className="relative flex-1 min-h-0 flex flex-col bg-[#18181B] dark:bg-[#050507] overflow-hidden"
    >
      {/* Compact Xodo-Style PPTX Toolbar (auto-hides smoothly on scroll down; zero duplicate laser button) */}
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
        className={`absolute inset-x-0 z-30 isolate select-none py-1.5 border-b border-white/10 flex items-center justify-between gap-2 px-2.5 sm:px-3 bg-[#111114]/95 text-white ${
          isHeaderShown ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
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

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={zoom <= OFFICE_MIN_ZOOM + 0.01}
            onClick={() => viewportRef.current?.stepZoom(-0.25)}
            aria-label={isEn ? 'Zoom Out' : 'تصغير'}
            data-testid="pptx-zoom-out-btn"
            className="hidden sm:inline-flex shrink-0 w-8 h-8 rounded-lg border border-white/15 items-center justify-center disabled:opacity-35"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span
            dir="ltr"
            data-testid="pptx-zoom-label"
            className="shrink-0 text-[11px] font-mono font-bold tabular-nums min-w-[2.5rem] sm:min-w-[2.75rem] whitespace-nowrap text-center text-white/90"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={zoom >= OFFICE_MAX_ZOOM - 0.01}
            onClick={() => viewportRef.current?.stepZoom(0.25)}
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
            className="shrink-0 h-7 sm:h-8 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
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
        <div className="shrink-0 flex items-center justify-center gap-2 py-1.5 px-3 bg-black/85 text-white border-b border-white/10">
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
          className="shrink-0 px-4 py-2 bg-[#111114] border-b border-[#DC2626]/35 text-white space-y-1.5"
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

      {/* Xodo-Style Continuous Vertical 16:9 Page Stack */}
      {status === 'ready' && deck && (
        <div dir="ltr" className="relative flex-1 min-h-0 flex flex-col">
          <OfficePinchZoomViewport
            ref={viewportRef}
            scrollElementRef={scrollElRef}
            zoom={zoom}
            onZoomChange={setZoom}
            onSingleTap={() => {
              if (onSingleTapToggleRef.current) {
                onSingleTapToggleRef.current();
              } else {
                setHeaderShown((v) => !v);
              }
            }}
            centerContent={false}
            testId="pptx-pinch-viewport"
          >
            {({ displayWidth }) => {
              const targetWidthPx = Math.max(240, Math.round(displayWidth));
              return (
                <div
                  data-testid="pptx-vertical-stack"
                  style={{ paddingTop: `${lockedTopInsetPx + 112}px` }}
                  className="flex flex-col items-center gap-4 pb-8"
                >
                  {slideNumbers.map((slideNum) => (
                    <PptxVerticalPageCard
                      key={slideNum}
                      deck={deck}
                      slideNumber={slideNum}
                      totalSlides={deck.slideCount}
                      shouldLoad={loadedWindow.has(slideNum)}
                      slideWidth={deck.slideWidth}
                      slideHeight={deck.slideHeight}
                      targetWidthPx={targetWidthPx}
                      paperToneClass={paperToneClass}
                      searchQuery={searchQuery}
                      registerRef={registerSlideCardRef}
                    />
                  ))}
                </div>
              );
            }}
          </OfficePinchZoomViewport>

          {/* Fast vertical side scrubber */}
          <SmartRightScrollbar
            scrollContainerRef={scrollElRef}
            visible={status === 'ready' && Boolean(deck)}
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
          className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-6 select-none"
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
                className="w-8 h-8 rounded-xl border border-white/15 inline-flex items-center justify-center text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              data-ui-scroll="true"
              className="flex-1 overflow-y-auto no-scrollbar p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5"
            >
              {slideNumbers.map((slideNum) => {
                const isCurrent = slideNum === currentSlide;
                const snippet = slideSnippets[slideNum] || '';
                return (
                  <button
                    key={slideNum}
                    type="button"
                    data-testid={`pptx-nav-item-${slideNum}`}
                    onClick={() => {
                      jumpToSlide(slideNum);
                      setNavigatorOpen(false);
                    }}
                    className={`rounded-xl border p-2.5 text-start flex flex-col justify-between gap-2 transition-colors ${
                      isCurrent
                        ? 'border-[#DC2626] bg-[#DC2626]/15'
                        : 'border-white/10 bg-white/[0.03] hover:border-white/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        dir="ltr"
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-black ${
                          isCurrent ? 'bg-[#DC2626] text-white' : 'bg-white/10 text-white/80'
                        }`}
                      >
                        #{slideNum}
                      </span>
                      <span className="text-[9px] text-white/45 font-mono">16:9</span>
                    </div>
                    <p
                      dir="auto"
                      className="text-[11px] font-semibold text-white/85 line-clamp-2 min-h-[2rem]"
                    >
                      {snippet || (isEn ? `Slide ${slideNum}` : `الشريحة ${slideNum}`)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Ephemeral Vanishing Presentation Laser Pen Overlay */}
      <LaserOverlayCanvas
        active={laserActive}
        color={laserColor}
        stylusOnly={stylusOnly}
        scrollContainerRef={scrollElRef}
      />
    </div>
  );
}
