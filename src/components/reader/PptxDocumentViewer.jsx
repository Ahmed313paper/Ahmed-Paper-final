import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileDown,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Sparkles,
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

function PptxSlideCard({
  deck,
  slideNumber,
  isVisible,
  slideWidth = 1280,
  slideHeight = 720,
  targetWidthPx,
  paperToneClass,
  searchQuery,
}) {
  const [slide, setSlide] = useState(null);
  const cardRef = useRef(null);
  const safeSlideW = Math.max(320, Number(slideWidth) || 1280);
  const safeSlideH = Math.max(180, Number(slideHeight) || 720);
  const [scale, setScale] = useState(() =>
    targetWidthPx > 0 ? targetWidthPx / safeSlideW : 0.3
  );

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return undefined;

    const updateFromWidth = (w) => {
      if (w > 0) setScale(w / safeSlideW);
    };

    updateFromWidth(el.clientWidth || el.getBoundingClientRect().width || targetWidthPx);

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) updateFromWidth(w);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [safeSlideW, targetWidthPx]);

  useEffect(() => {
    if (!deck || !isVisible) return undefined;
    let cancelled = false;
    setSlide(null);
    deck
      .loadSlide(slideNumber)
      .then((model) => {
        if (!cancelled) setSlide(model);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [deck, slideNumber, isVisible]);

  return (
    <div
      ref={cardRef}
      data-slide-number={slideNumber}
      data-slide-width={safeSlideW}
      data-slide-height={safeSlideH}
      data-testid={`pptx-slide-${slideNumber}`}
      style={{
        width: targetWidthPx ? `${targetWidthPx}px` : '100%',
        aspectRatio: `${safeSlideW} / ${safeSlideH}`,
        position: 'relative',
        overflow: 'hidden',
      }}
      className={`rounded-xl shadow-xl border border-black/10 dark:border-white/10 bg-white ${paperToneClass}`}
    >
      <div
        dir="ltr"
        data-testid={`pptx-stage-${slideNumber}`}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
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
        {!isVisible || !slide ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-900 text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin text-[#DC2626]" />
            <span className="text-xs font-mono font-bold">Slide {slideNumber}</span>
          </div>
        ) : (
          <PptxSlideContent
            slide={slide}
            slideNumber={slideNumber}
            searchQuery={searchQuery}
            showSlideNumberChip
          />
        )}
      </div>
    </div>
  );
}

/**
 * Ahmed's Paper V4.0 — Lightweight Slide-by-Slide Virtual PPTX Engine
 * - Lazy JSZip archive indexing: parses & mounts ONLY active slide + prefetches [current - 1, current + 1]
 * - Preserves original slide aspect ratio (16:9 or 4:3), Arabic RTL text, bullets, tables & images
 * - Smooth horizontal swipe & tap-edge navigation, physical dir="ltr" pinch-to-zoom viewport
 * - Quick Slide Navigator Grid Sheet (z-[110]) for instant multi-slide jumping
 * - Revokes all created object URLs cleanly on unmount
 */
export function PptxDocumentViewer({
  bytes,
  fileName = 'presentation.pptx',
  initialSlide = 1,
  paperTone = 'original',
  searchQuery = '',
  laserActive = false,
  laserColor = '#E11D48',
  stylusOnly = false,
  onToggleLaser,
  onSelectLaserColor,
  onPageCountResolved,
  onSlideChange,
  onNotify,
}) {
  const { lang, isRtl } = useI18n();
  const isEn = lang === 'en';
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const viewportRef = useRef(null);
  const scrollElRef = useRef(null);
  const swipeTouchRef = useRef(null);

  const [deck, setDeck] = useState(null);
  const [status, setStatus] = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [currentSlide, setCurrentSlide] = useState(() => Math.max(1, Number(initialSlide) || 1));
  const [presentationMode, setPresentationMode] = useState(false);
  const [navigatorOpen, setNavigatorOpen] = useState(false);
  const [slideSnippets, setSlideSnippets] = useState({});
  const [zoom, setZoom] = useState(OFFICE_MIN_ZOOM);
  const [exportProgress, setExportProgress] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let openedDeck = null;
    setStatus('loading');
    setErrorMsg('');
    setZoom(OFFICE_MIN_ZOOM);
    setSlideSnippets({});

    openPptxDeck(bytes)
      .then((d) => {
        if (cancelled) {
          d.revokeAll();
          return;
        }
        openedDeck = d;
        const startSlide = Math.max(1, Math.min(d.slideCount || 1, Number(initialSlide) || 1));
        setDeck(d);
        setCurrentSlide(startSlide);
        setStatus('ready');
        onPageCountResolved?.(d.slideCount);
        onSlideChange?.(startSlide, d.slideCount);
      })
      .catch(() => {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            isEn
              ? 'Could not open this PowerPoint presentation. It may be corrupted or encrypted.'
              : 'تعذّر فتح عرض PowerPoint هذا — قد يكون تالفاً أو محمياً بكلمة مرور.'
          );
        }
      });

    return () => {
      cancelled = true;
      if (openedDeck) openedDeck.revokeAll();
    };
  }, [bytes, isEn, initialSlide, onPageCountResolved, onSlideChange]);

  // On-demand prefetch strictly for [currentSlide - 1, currentSlide, currentSlide + 1]
  useEffect(() => {
    if (!deck || status !== 'ready') return undefined;
    let cancelled = false;
    const targets = [
      currentSlide,
      currentSlide > 1 ? currentSlide - 1 : null,
      currentSlide < deck.slideCount ? currentSlide + 1 : null,
    ].filter(Boolean);

    targets.forEach((slideNum) => {
      deck
        .loadSlide(slideNum)
        .then((model) => {
          if (cancelled || !model) return;
          const preview = String(model.plainText || '').replace(/\s+/g, ' ').trim().slice(0, 72);
          setSlideSnippets((prev) =>
            prev[slideNum] === preview ? prev : { ...prev, [slideNum]: preview }
          );
        })
        .catch(() => {});
    });

    return () => {
      cancelled = true;
    };
  }, [deck, status, currentSlide]);

  // Lazily populate preview titles when Slide Navigator Grid opens
  useEffect(() => {
    if (!navigatorOpen || !deck) return undefined;
    let cancelled = false;
    const loadBatch = async () => {
      const limit = Math.min(deck.slideCount, 40);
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

  const goToSlide = useCallback(
    (target) => {
      if (!deck) return;
      const clamped = Math.max(1, Math.min(deck.slideCount, target));
      setCurrentSlide(clamped);
      onSlideChange?.(clamped, deck.slideCount);
    },
    [deck, onSlideChange]
  );

  // Keyboard navigation
  useEffect(() => {
    if (!deck || status !== 'ready') return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && navigatorOpen) {
        setNavigatorOpen(false);
        return;
      }
      if (e.key === 'ArrowRight') {
        goToSlide(isRtl ? currentSlide - 1 : currentSlide + 1);
      } else if (e.key === 'ArrowLeft') {
        goToSlide(isRtl ? currentSlide + 1 : currentSlide - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deck, status, navigatorOpen, isRtl, currentSlide, goToSlide]);

  // Touch horizontal swipe navigation when at 1.0x fit-width
  const handleStageTouchStart = (e) => {
    if (zoom > OFFICE_MIN_ZOOM + 0.03 || e.touches.length !== 1 || laserActive) {
      swipeTouchRef.current = null;
      return;
    }
    const t = e.touches[0];
    swipeTouchRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleStageTouchEnd = (e) => {
    const start = swipeTouchRef.current;
    swipeTouchRef.current = null;
    if (!start || zoom > OFFICE_MIN_ZOOM + 0.03 || e.changedTouches.length !== 1 || laserActive) {
      return;
    }
    const end = e.changedTouches[0];
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt < 500 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) {
        goToSlide(isRtl ? currentSlide - 1 : currentSlide + 1);
      } else {
        goToSlide(isRtl ? currentSlide + 1 : currentSlide - 1);
      }
    }
  };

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

  return (
    <div
      data-testid="pptx-document-viewer"
      className="relative flex-1 min-h-0 flex flex-col bg-[#18181B] dark:bg-[#050507] overflow-hidden"
    >
      {/* Compact PPTX Toolbar */}
      <div className="shrink-0 relative z-20 isolate pointer-events-auto flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 border-b border-white/10 bg-[#111114] text-white">
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="px-2 py-0.5 rounded-md bg-[#EA580C]/20 text-[#FB923C] text-[10px] font-extrabold tracking-wide whitespace-nowrap">
            PPTX
          </span>
          {deck && (
            <button
              type="button"
              onClick={() => setNavigatorOpen(true)}
              data-testid="pptx-slide-grid-btn"
              className="h-7 px-2 rounded-lg border border-white/15 hover:border-[#DC2626] inline-flex items-center gap-1.5 text-xs font-mono font-bold tabular-nums text-white/90 transition-colors"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-[#FB923C]" />
              <span dir="ltr">
                {currentSlide} / {deck.slideCount}
              </span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {deck && (
            <div dir="ltr" className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={currentSlide <= 1}
                onClick={() => goToSlide(currentSlide - 1)}
                aria-label={isEn ? 'Previous Slide' : 'الشريحة السابقة'}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border border-white/15 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={currentSlide >= deck.slideCount}
                onClick={() => goToSlide(currentSlide + 1)}
                aria-label={isEn ? 'Next Slide' : 'الشريحة التالية'}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border border-white/15 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={zoom <= OFFICE_MIN_ZOOM + 0.01}
            onClick={() => viewportRef.current?.stepZoom(-0.25)}
            aria-label={isEn ? 'Zoom Out' : 'تصغير'}
            data-testid="pptx-zoom-out-btn"
            className="hidden sm:inline-flex w-8 h-8 rounded-lg border border-white/15 items-center justify-center disabled:opacity-35"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span
            dir="ltr"
            data-testid="pptx-zoom-label"
            className="text-[11px] font-mono font-bold tabular-nums min-w-[2.5rem] sm:min-w-[2.75rem] whitespace-nowrap text-center text-white/90"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={zoom >= OFFICE_MAX_ZOOM - 0.01}
            onClick={() => viewportRef.current?.stepZoom(0.25)}
            aria-label={isEn ? 'Zoom In' : 'تكبير'}
            data-testid="pptx-zoom-in-btn"
            className="hidden sm:inline-flex w-8 h-8 rounded-lg border border-white/15 items-center justify-center disabled:opacity-35"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPresentationMode((v) => !v);
              setZoom(OFFICE_MIN_ZOOM);
            }}
            data-testid="pptx-presentation-toggle"
            className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors ${
              presentationMode
                ? 'bg-[#EA580C] text-white'
                : 'border border-white/15 text-white'
            }`}
          >
            {presentationMode ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {presentationMode
                ? isEn
                  ? 'Fit Width'
                  : 'ملاءمة العرض'
                : isEn
                  ? 'Present'
                  : 'وضع العرض'}
            </span>
          </button>

          {typeof onToggleLaser === 'function' && (
            <button
              type="button"
              onClick={onToggleLaser}
              data-testid="pptx-laser-toggle"
              className={`h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                laserActive
                  ? 'bg-[#DC2626] text-white'
                  : 'border border-white/15 text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Laser' : 'ليزر'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={status !== 'ready' || Boolean(exportProgress)}
            onClick={handleSaveAsPdf}
            data-testid="pptx-export-pdf-btn"
            className="h-7 sm:h-8 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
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

      {/* Slide-by-Slide Virtualized Stage (mounts strictly active slide, prefetches ±1) */}
      {status === 'ready' && deck && (
        <div
          dir="ltr"
          className="relative flex-1 min-h-0 flex flex-col"
          onTouchStart={handleStageTouchStart}
          onTouchEnd={handleStageTouchEnd}
        >
          <OfficePinchZoomViewport
            ref={viewportRef}
            scrollElementRef={scrollElRef}
            zoom={zoom}
            onZoomChange={setZoom}
            centerContent
            testId="pptx-pinch-viewport"
          >
            {({ availableWidth, availableHeight, displayWidth }) => {
              const slideAspect = (deck.slideWidth || 1280) / Math.max(1, deck.slideHeight || 720);
              const fitW = Math.min(availableWidth, Math.max(240, availableHeight * slideAspect));
              const targetWidthPx = presentationMode
                ? Math.max(240, fitW * zoom)
                : Math.max(240, displayWidth);

              return (
                <PptxSlideCard
                  deck={deck}
                  slideNumber={currentSlide}
                  isVisible
                  slideWidth={deck.slideWidth}
                  slideHeight={deck.slideHeight}
                  targetWidthPx={targetWidthPx}
                  paperToneClass={paperToneClass}
                  searchQuery={searchQuery}
                />
              );
            }}
          </OfficePinchZoomViewport>

          {/* Subtle Tap-Edge Slide Steppers */}
          {deck.slideCount > 1 && zoom <= OFFICE_MIN_ZOOM + 0.03 && !laserActive && (
            <>
              <button
                type="button"
                disabled={currentSlide <= 1}
                onClick={() => goToSlide(currentSlide - 1)}
                aria-label={isEn ? 'Previous Slide' : 'الشريحة السابقة'}
                data-testid="pptx-edge-prev"
                className="absolute left-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center disabled:opacity-20 transition-opacity"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                disabled={currentSlide >= deck.slideCount}
                onClick={() => goToSlide(currentSlide + 1)}
                aria-label={isEn ? 'Next Slide' : 'الشريحة التالية'}
                data-testid="pptx-edge-next"
                className="absolute right-2 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center disabled:opacity-20 transition-opacity"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          {/* Physical dir="ltr" Bottom Slide Scrubber */}
          {deck.slideCount > 1 && (
            <div
              dir="ltr"
              data-testid="pptx-slide-scrubber"
              className="shrink-0 px-3 py-2 bg-[#111114]/95 border-t border-white/10 flex items-center gap-3 text-white"
            >
              <span className="text-[11px] font-mono font-bold tabular-nums text-white/75 min-w-[2.25rem]">
                {currentSlide}
              </span>
              <input
                type="range"
                min={1}
                max={deck.slideCount}
                value={currentSlide}
                onChange={(e) => goToSlide(Number(e.target.value))}
                aria-label={isEn ? 'Slide scrubber' : 'شريط التنقل بين الشرائح'}
                className="flex-1 accent-[#DC2626] h-1.5 rounded-full cursor-pointer"
              />
              <span className="text-[11px] font-mono font-bold tabular-nums text-white/75 min-w-[2.25rem] text-right">
                {deck.slideCount}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Quick Slide Navigator Grid Sheet (z-[110]) */}
      {navigatorOpen && deck && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="pptx-slide-navigator-sheet"
          onClick={() => setNavigatorOpen(false)}
          className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-6"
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
              {Array.from({ length: deck.slideCount }, (_, idx) => idx + 1).map((slideNum) => {
                const isCurrent = slideNum === currentSlide;
                const snippet = slideSnippets[slideNum] || '';
                return (
                  <button
                    key={slideNum}
                    type="button"
                    data-testid={`pptx-nav-item-${slideNum}`}
                    onClick={() => {
                      goToSlide(slideNum);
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
                      <span className="text-[9px] text-white/45 font-mono">
                        {deck.slideWidth}×{deck.slideHeight}
                      </span>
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
