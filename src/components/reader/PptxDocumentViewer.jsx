import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileDown,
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
  OFFICE_PAGE_GAP_PX,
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
 * Ahmed's Paper V3.2 — Xodo-Style 16:9 PPTX Viewer + High-DPI Visual 16:9 PDF Export
 * - Strict Fit-to-Width floor (1.0x = 100% screen width, max 3.5x)
 * - Smooth GPU pinch-to-zoom, double-tap 1.0x <-> 2.0x, and 2D panning
 * - DOM-parsed PowerPoint tables (<a:tbl>) with zero raw XML
 * - Direct visual 16:9 slide-by-slide PDF export saved to المكتبتي and opened in PDF reader
 */
export function PptxDocumentViewer({
  bytes,
  fileName = 'presentation.pptx',
  paperTone = 'original',
  searchQuery = '',
  laserActive = false,
  laserColor = '#E11D48',
  stylusOnly = false,
  onToggleLaser,
  onSelectLaserColor,
  onPageCountResolved,
  onNotify,
}) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const viewportRef = useRef(null);
  const scrollElRef = useRef(null);
  const slideRefs = useRef(new Map());

  const [deck, setDeck] = useState(null);
  const [status, setStatus] = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [currentSlide, setCurrentSlide] = useState(1);
  const [visibleSlides, setVisibleSlides] = useState(() => new Set([1, 2]));
  const [presentationMode, setPresentationMode] = useState(false);
  const [zoom, setZoom] = useState(OFFICE_MIN_ZOOM);

  const [exportProgress, setExportProgress] = useState(null); // { percent, label }

  useEffect(() => {
    let cancelled = false;
    let openedDeck = null;
    setStatus('loading');
    setErrorMsg('');
    setZoom(OFFICE_MIN_ZOOM);

    openPptxDeck(bytes)
      .then((d) => {
        if (cancelled) {
          d.revokeAll();
          return;
        }
        openedDeck = d;
        setDeck(d);
        setCurrentSlide(1);
        setVisibleSlides(new Set([1, Math.min(2, d.slideCount)]));
        setStatus('ready');
        onPageCountResolved?.(d.slideCount);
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
  }, [bytes, isEn, onPageCountResolved]);

  // Slide virtualization via IntersectionObserver (visible + ±1 adjacent slide)
  useEffect(() => {
    const rootEl = scrollElRef.current;
    if (!deck || presentationMode || !rootEl) return undefined;
    const intersecting = new Set();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const num = Number(entry.target.getAttribute('data-slide-number'));
          if (!num) continue;
          if (entry.isIntersecting) intersecting.add(num);
          else intersecting.delete(num);
        }
        if (intersecting.size > 0) {
          const sorted = Array.from(intersecting).sort((a, b) => a - b);
          const lead = sorted[0];
          setCurrentSlide(lead);
          const nextVis = new Set();
          for (const s of sorted) {
            nextVis.add(s);
            if (s > 1) nextVis.add(s - 1);
            if (s < deck.slideCount) nextVis.add(s + 1);
          }
          setVisibleSlides(nextVis);
        }
      },
      { root: rootEl, rootMargin: '240px 0px', threshold: 0.05 }
    );

    for (const el of slideRefs.current.values()) {
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [deck, presentationMode, status]);

  const goToSlide = (target) => {
    if (!deck) return;
    const clamped = Math.max(1, Math.min(deck.slideCount, target));
    setCurrentSlide(clamped);
    setVisibleSlides(
      new Set([
        Math.max(1, clamped - 1),
        clamped,
        Math.min(deck.slideCount, clamped + 1),
      ])
    );
    if (!presentationMode) {
      const el = slideRefs.current.get(clamped);
      el?.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  };

  const handleSaveAsPdf = async () => {
    if (!bytes || exportProgress) return;
    setExportProgress({
      percent: 4,
      label: isEn ? 'Preparing 16:9 slide export…' : 'جاري تجهيز تصدير الشرائح...',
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
          <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-400 text-[10px] font-extrabold tracking-wide whitespace-nowrap">
            PPTX
          </span>
          {deck && (
            <span dir="ltr" className="text-xs font-mono font-bold tabular-nums whitespace-nowrap shrink-0 text-white/85">
              {currentSlide} / {deck.slideCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {deck && (
            <>
              <button
                type="button"
                disabled={currentSlide <= 1}
                onClick={() => goToSlide(currentSlide - 1)}
                aria-label={isEn ? 'Previous Slide' : 'الشريحة السابقة'}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border border-white/15 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={currentSlide >= deck.slideCount}
                onClick={() => goToSlide(currentSlide + 1)}
                aria-label={isEn ? 'Next Slide' : 'الشريحة التالية'}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg border border-white/15 inline-flex items-center justify-center shrink-0 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </>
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
                ? 'bg-amber-500 text-black'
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
                  ? 'List View'
                  : 'عرض الشرائح'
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
                  ? 'bg-[#E52521] text-white'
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
            className="h-7 sm:h-8 px-2.5 rounded-lg bg-[#E52521] hover:bg-[#C81E1A] text-white text-[11px] sm:text-xs font-extrabold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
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

      {/* Laser Glow Color Selector when active */}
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
          className="shrink-0 px-4 py-2 bg-[#111114] border-b border-[#E52521]/35 text-white space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E52521]" />
              {exportProgress.label}
            </span>
            <span dir="ltr" className="font-mono tabular-nums text-white/80">
              {exportProgress.percent}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-[#E52521] transition-all duration-150"
              style={{ width: `${Math.max(4, exportProgress.percent)}%` }}
            />
          </div>
        </div>
      )}

      {/* Unified Xodo-Style Pinch-Zoom & Fit-to-Width Slides Stage */}
      {status === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-white/70">
          <Loader2 className="w-7 h-7 animate-spin text-[#E52521]" />
          <p className="text-xs font-bold">
            {isEn ? `Opening ${fileName}…` : `جاري فتح ${fileName}...`}
          </p>
        </div>
      )}

      {status === 'error' && (
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-5 rounded-2xl border border-[#E52521]/40 bg-[#141416] text-center space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-[#E52521] mx-auto" />
            <p className="text-sm font-extrabold text-white">{errorMsg}</p>
          </div>
        </div>
      )}

      {status === 'ready' && deck && (
        <OfficePinchZoomViewport
          ref={viewportRef}
          scrollElementRef={scrollElRef}
          zoom={zoom}
          onZoomChange={setZoom}
          centerContent={presentationMode}
          testId="pptx-pinch-viewport"
        >
          {({ availableWidth, availableHeight, displayWidth }) => {
            const slideAspect = (deck.slideWidth || 1280) / Math.max(1, deck.slideHeight || 720);
            const presBaseW = Math.min(availableWidth, availableHeight * slideAspect);
            const presTargetW = Math.max(240, presBaseW * zoom);

            return presentationMode ? (
              <PptxSlideCard
                deck={deck}
                slideNumber={currentSlide}
                isVisible
                slideWidth={deck.slideWidth}
                slideHeight={deck.slideHeight}
                targetWidthPx={presTargetW}
                paperToneClass={paperToneClass}
                searchQuery={searchQuery}
              />
            ) : (
              <div
                style={{ gap: `${OFFICE_PAGE_GAP_PX}px` }}
                className="w-full flex flex-col pb-12"
              >
                {Array.from({ length: deck.slideCount }, (_, i) => i + 1).map((slideNum) => (
                  <div
                    key={slideNum}
                    data-slide-number={slideNum}
                    ref={(el) => {
                      if (el) slideRefs.current.set(slideNum, el);
                      else slideRefs.current.delete(slideNum);
                    }}
                  >
                    <PptxSlideCard
                      deck={deck}
                      slideNumber={slideNum}
                      isVisible={visibleSlides.has(slideNum)}
                      slideWidth={deck.slideWidth}
                      slideHeight={deck.slideHeight}
                      targetWidthPx={displayWidth}
                      paperToneClass={paperToneClass}
                      searchQuery={searchQuery}
                    />
                  </div>
                ))}
              </div>
            );
          }}
        </OfficePinchZoomViewport>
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
