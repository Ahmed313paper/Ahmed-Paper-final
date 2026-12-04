import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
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
import { clampZoom, PINCH_RERENDER_DEBOUNCE_MS } from '../../utils/readerViewportEngine.js';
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
  aspectRatio,
  paperToneClass,
  searchQuery,
}) {
  const [slide, setSlide] = useState(null);
  const cardRef = useRef(null);
  const [scale, setScale] = useState(1);

  const nativeW = 960;
  const nativeH = Math.round(960 / (aspectRatio || 16 / 9));

  useEffect(() => {
    if (!cardRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) {
          setScale(w / nativeW);
        }
      }
    });
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [nativeW]);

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

  const queryLower = String(searchQuery || '').trim().toLowerCase();

  const renderHighlightedText = (text) => {
    if (!queryLower || !text) return text;
    const lower = text.toLowerCase();
    if (!lower.includes(queryLower)) return text;
    const parts = [];
    let idx = 0;
    let key = 0;
    while (idx < text.length) {
      const hit = lower.indexOf(queryLower, idx);
      if (hit === -1) {
        parts.push(text.slice(idx));
        break;
      }
      if (hit > idx) parts.push(text.slice(idx, hit));
      parts.push(
        <mark
          key={key++}
          className="bg-[#E52521]/40 text-inherit rounded-xs px-0.5"
        >
          {text.slice(hit, hit + queryLower.length)}
        </mark>
      );
      idx = hit + queryLower.length;
    }
    return parts;
  };

  return (
    <div
      ref={cardRef}
      data-slide-number={slideNumber}
      data-testid={`pptx-slide-${slideNumber}`}
      style={{
        width: '100%',
        height: `${nativeH * scale}px`,
      }}
      className={`relative rounded-2xl overflow-hidden shadow-xl border border-black/10 dark:border-white/10 bg-white ${paperToneClass}`}
    >
      <div
        style={{
          width: `${nativeW}px`,
          height: `${nativeH}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
        className="absolute top-0 left-0 overflow-hidden bg-white"
      >
        {!isVisible || !slide ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-100 dark:bg-zinc-900 text-zinc-400">
            <span className="text-xs font-mono font-bold">Slide {slideNumber}</span>
          </div>
        ) : (
          <div
            className="absolute inset-0 overflow-hidden"
            style={{
              backgroundColor: slide.backgroundColor || '#FFFFFF',
              backgroundImage: slide.backgroundImageUrl
                ? `url(${slide.backgroundImageUrl})`
                : undefined,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            {slide.elements.map((el, idx) => {
              const boxStyle = {
                left: `${el.box.xPct}%`,
                top: `${el.box.yPct}%`,
                width: `${el.box.wPct}%`,
                height: `${el.box.hPct}%`,
                zIndex: idx, // Preserve exact XML p:spTree element order (z-index)
              };

              if (el.type === 'image') {
                return (
                  <img
                    key={`img-${idx}`}
                    src={el.src}
                    alt=""
                    draggable={false}
                    style={boxStyle}
                    className="absolute object-contain pointer-events-none select-none"
                  />
                );
              }

              if (el.type === 'table') {
                return (
                  <div
                    key={`tbl-${idx}`}
                    style={boxStyle}
                    className="absolute overflow-auto rounded-lg bg-white/95 border border-zinc-300 text-[#111827]"
                  >
                    <table className="w-full h-full border-collapse text-[12px]">
                      <tbody>
                        {el.rows.map((row, rIdx) => (
                          <tr key={rIdx} className={rIdx === 0 ? 'bg-zinc-100 font-bold' : ''}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                dir="auto"
                                className="border border-zinc-300 px-2 py-1.5 align-top"
                              >
                                {renderHighlightedText(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }

              if (el.type === 'text') {
                return (
                  <div
                    key={`txt-${idx}`}
                    style={{
                      ...boxStyle,
                      backgroundColor: el.fillColor || 'transparent',
                    }}
                    className="absolute overflow-hidden p-2 rounded-lg flex flex-col justify-start gap-1"
                  >
                    {el.paragraphs.map((para, pIdx) => (
                      <p
                        key={pIdx}
                        dir={para.isRtl ? 'rtl' : 'ltr'}
                        style={{ textAlign: para.align }}
                        className={`m-0 leading-snug break-words ${
                          el.isTitle
                            ? 'text-2xl font-extrabold text-[#111827]'
                            : 'text-base text-[#18181B]'
                        }`}
                      >
                        {para.hasBullet && <span className="me-2">•</span>}
                        {para.runs.map((run, rIdx) => (
                          <span
                            key={rIdx}
                            style={{
                              color: run.color || undefined,
                              fontWeight: run.bold ? 800 : undefined,
                              fontStyle: run.italic ? 'italic' : undefined,
                              fontSize: run.fontSizePt ? `${Math.max(10, Math.round(run.fontSizePt))}pt` : undefined,
                            }}
                          >
                            {renderHighlightedText(run.text)}
                          </span>
                        ))}
                      </p>
                    ))}
                  </div>
                );
              }

              return null;
            })}

            {/* Subtle Slide Number Chip */}
            <span
              dir="ltr"
              className="absolute bottom-2 end-2 px-2 py-0.5 rounded-md bg-black/55 text-white text-[10px] font-mono font-bold backdrop-blur-xs"
            >
              {slideNumber}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Ahmed's Paper V3.0 — Fast Virtualized Client-Side PPTX Viewer
 * - Preserves slide aspect ratio (16:9, 4:3, custom)
 * - Virtualizes slides via IntersectionObserver (only active slide + 1 adjacent slide parsed/rendered)
 * - Supports continuous & landscape single-slide presentation mode, pinch-to-zoom, and Laser Pen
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
}) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const scrollRef = useRef(null);
  const pinchWrapperRef = useRef(null);
  const slideRefs = useRef(new Map());

  const [deck, setDeck] = useState(null);
  const [status, setStatus] = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [currentSlide, setCurrentSlide] = useState(1);
  const [visibleSlides, setVisibleSlides] = useState(() => new Set([1, 2]));
  const [presentationMode, setPresentationMode] = useState(false);
  const [zoom, setZoom] = useState(1);

  const pinchRef = useRef(null);
  const pinchTimerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let openedDeck = null;
    setStatus('loading');
    setErrorMsg('');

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

  // Strict slide virtualization via IntersectionObserver (only visible + 1 adjacent slide)
  useEffect(() => {
    if (!deck || presentationMode || !scrollRef.current) return undefined;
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
      { root: scrollRef.current, rootMargin: '240px 0px', threshold: 0.05 }
    );

    for (const el of slideRefs.current.values()) {
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
  }, [deck, presentationMode]);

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

  // 2-phase 60fps CSS pinch-to-zoom
  const handleTouchStart = (e) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = {
        startDist: Math.max(10, Math.hypot(dx, dy)),
        startZoom: zoom,
        lastZoom: zoom,
      };
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length !== 2 || !pinchRef.current) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.max(10, Math.hypot(dx, dy));
    const targetZoom = clampZoom(
      pinchRef.current.startZoom * (dist / pinchRef.current.startDist)
    );
    pinchRef.current.lastZoom = targetZoom;
    if (pinchWrapperRef.current) {
      const rel = targetZoom / pinchRef.current.startZoom;
      pinchWrapperRef.current.style.transform = `scale(${rel.toFixed(4)})`;
    }
  };

  const handleTouchEnd = () => {
    if (!pinchRef.current) return;
    const finalZoom = pinchRef.current.lastZoom;
    pinchRef.current = null;
    window.clearTimeout(pinchTimerRef.current);
    pinchTimerRef.current = window.setTimeout(() => {
      if (pinchWrapperRef.current) {
        pinchWrapperRef.current.style.transform = '';
      }
      setZoom(finalZoom);
    }, PINCH_RERENDER_DEBOUNCE_MS);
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
      <div className="shrink-0 relative z-20 isolate pointer-events-auto flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#111114] text-white">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-400 text-[10px] font-extrabold tracking-wide">
            PPTX
          </span>
          {deck && (
            <span dir="ltr" className="text-xs font-mono font-bold tabular-nums text-white/85">
              {currentSlide} / {deck.slideCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {deck && (
            <>
              <button
                type="button"
                disabled={currentSlide <= 1}
                onClick={() => goToSlide(currentSlide - 1)}
                aria-label={isEn ? 'Previous Slide' : 'الشريحة السابقة'}
                className="w-8 h-8 rounded-lg border border-white/15 inline-flex items-center justify-center disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={currentSlide >= deck.slideCount}
                onClick={() => goToSlide(currentSlide + 1)}
                aria-label={isEn ? 'Next Slide' : 'الشريحة التالية'}
                className="w-8 h-8 rounded-lg border border-white/15 inline-flex items-center justify-center disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z - 0.15))}
            aria-label={isEn ? 'Zoom Out' : 'تصغير'}
            className="hidden sm:inline-flex w-8 h-8 rounded-lg border border-white/15 items-center justify-center"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z + 0.15))}
            aria-label={isEn ? 'Zoom In' : 'تكبير'}
            className="hidden sm:inline-flex w-8 h-8 rounded-lg border border-white/15 items-center justify-center"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setPresentationMode((v) => !v)}
            data-testid="pptx-presentation-toggle"
            className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-extrabold transition-colors ${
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
              className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-extrabold transition-colors ${
                laserActive
                  ? 'bg-[#E52521] text-white'
                  : 'border border-white/15 text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Laser' : 'ليزر'}</span>
            </button>
          )}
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

      {/* Slides Stage */}
      <div
        ref={scrollRef}
        data-pdf-scroll-container="true"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
        className="relative flex-1 min-h-0 overflow-auto no-scrollbar overscroll-y-contain px-3 sm:px-6 py-4"
      >
        {status === 'loading' && (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-white/70">
            <Loader2 className="w-7 h-7 animate-spin text-[#E52521]" />
            <p className="text-xs font-bold">
              {isEn ? `Opening ${fileName}…` : `جاري فتح ${fileName}...`}
            </p>
          </div>
        )}

        {status === 'error' && (
          <div className="max-w-md mx-auto my-14 p-5 rounded-2xl border border-[#E52521]/40 bg-[#141416] text-center space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-[#E52521] mx-auto" />
            <p className="text-sm font-extrabold text-white">{errorMsg}</p>
          </div>
        )}

        {status === 'ready' && deck && (
          <div
            ref={pinchWrapperRef}
            style={{
              transformOrigin: 'top center',
              zoom,
            }}
            className={
              presentationMode
                ? 'h-full flex items-center justify-center max-w-5xl mx-auto'
                : 'max-w-4xl mx-auto space-y-5 pb-12'
            }
          >
            {presentationMode ? (
              <PptxSlideCard
                deck={deck}
                slideNumber={currentSlide}
                isVisible
                aspectRatio={deck.aspectRatio}
                paperToneClass={paperToneClass}
                searchQuery={searchQuery}
              />
            ) : (
              Array.from({ length: deck.slideCount }, (_, i) => i + 1).map((slideNum) => (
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
                    aspectRatio={deck.aspectRatio}
                    paperToneClass={paperToneClass}
                    searchQuery={searchQuery}
                  />
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Ephemeral Vanishing Presentation Laser Pen Overlay */}
      <LaserOverlayCanvas active={laserActive} color={laserColor} stylusOnly={stylusOnly} scrollContainerRef={scrollRef} />
    </div>
  );
}
