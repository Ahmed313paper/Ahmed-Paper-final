import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  FileDown,
  Loader2,
  Search,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import { useI18n } from '../../utils/i18n.js';
import {
  OFFICE_MAX_ZOOM,
  OFFICE_MIN_ZOOM,
  VIRTUAL_A4_HEIGHT_PX,
  VIRTUAL_A4_WIDTH_PX,
  computeOfficeFitMetrics,
} from '../../utils/officeViewportMath.js';
import {
  DOCX_A4_NORMALIZED_CSS,
  exportDocxToVisualPdf,
  normalizeDocxDomElement,
} from '../../utils/officePdfExport.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';
import { OfficePinchZoomViewport } from './OfficePinchZoomViewport.jsx';
import { LaserOverlayCanvas, LASER_GLOW_COLORS } from './LaserOverlayCanvas.jsx';

const TONE_CLASS_MAP = {
  original: 'reader-tone-original',
  'smart-dark': 'reader-tone-smart-dark',
  sepia: 'reader-tone-sepia',
  dim: 'reader-tone-dim',
  'oled-dark': 'reader-tone-smart-dark',
};

/**
 * Ahmed's Paper V3.2 — Xodo-Style Auto-Fit Virtual A4 DOCX Viewer & Clean A4 PDF Export
 * - Renders inside a fixed 794px virtual A4 canvas (padding 40px 44px, uncropped tables)
 * - Auto-scales via ResizeObserver (`fitScale = availableWidth / 794`) with accurate height (`rawHeight * effectiveScale`)
 * - Uses Unified Xodo Pinch-Zoom Viewport (minZoom = 1.0, maxZoom = 3.5, double-tap 1.0x <-> 2.0x)
 * - Direct clean A4 visual PDF export saved to المكتبتي and opened immediately in PDF viewer
 */
export function DocxDocumentViewer({
  bytes,
  fileName = 'document.docx',
  paperTone = 'original',
  searchQuery = '',
  laserActive = false,
  laserColor = '#E11D48',
  stylusOnly = false,
  onToggleLaser,
  onSelectLaserColor,
  onNotify,
}) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const mountRef = useRef(null);
  const a4RootRef = useRef(null);
  const viewportRef = useRef(null);
  const scrollElRef = useRef(null);

  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'fallback' | 'error'
  const [fallbackHtml, setFallbackHtml] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [zoom, setZoom] = useState(OFFICE_MIN_ZOOM);
  const [rawHeight, setRawHeight] = useState(VIRTUAL_A4_HEIGHT_PX);
  const [matchCount, setMatchCount] = useState(0);
  const [exportProgress, setExportProgress] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setFallbackHtml('');
    setErrorMsg('');
    setZoom(OFFICE_MIN_ZOOM);
    setRawHeight(VIRTUAL_A4_HEIGHT_PX);

    const runRender = async () => {
      if (!bytes || bytes.byteLength === 0) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(isEn ? 'Empty DOCX file.' : 'ملف Word فارغ أو تالف.');
        }
        return;
      }

      const safeBuf =
        bytes instanceof Uint8Array
          ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          : bytes instanceof ArrayBuffer
            ? bytes.slice(0)
            : new Uint8Array(bytes).buffer;

      // Primary: docx-preview inside fixed 794px virtual A4 canvas
      try {
        const docxPreview = await import('docx-preview');
        const renderAsync = docxPreview?.renderAsync || docxPreview?.default?.renderAsync;
        if (typeof renderAsync === 'function' && mountRef.current) {
          mountRef.current.innerHTML = '';
          await renderAsync(safeBuf, mountRef.current, undefined, {
            className: 'ap-docx',
            inWrapper: true,
            ignoreWidth: false,
            ignoreHeight: false,
            ignoreFonts: false,
            breakPages: true,
            useBase64URL: true,
          });
          if (!cancelled) {
            normalizeDocxDomElement(mountRef.current);
            setStatus('ready');
            return;
          }
        }
      } catch {
        // Fall through cleanly to mammoth + DOMPurify fallback
      }

      if (cancelled) return;

      // Secondary fault-tolerant fallback: mammoth -> DOMPurify
      try {
        const mammothMod = await import('mammoth');
        const mammoth = mammothMod?.default || mammothMod;
        const result = await mammoth.convertToHtml({ arrayBuffer: safeBuf });
        const cleanHtml = DOMPurify.sanitize(result?.value || '', {
          USE_PROFILES: { html: true },
        });
        if (!cancelled) {
          if (!cleanHtml.trim()) {
            setStatus('error');
            setErrorMsg(
              isEn
                ? 'Could not extract readable content from this Word document.'
                : 'تعذّر استخراج محتوى مقروء من ملف Word هذا.'
            );
          } else {
            setFallbackHtml(cleanHtml);
            setStatus('fallback');
          }
        }
      } catch {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            isEn
              ? 'This Word file could not be opened. It may be corrupted or encrypted.'
              : 'تعذّر فتح ملف Word هذا — قد يكون تالفاً أو محمياً بكلمة مرور.'
          );
        }
      }
    };

    runRender();
    return () => {
      cancelled = true;
    };
  }, [bytes, isEn]);

  // Measure raw unscaled height of the 794px virtual A4 container so outer wrapper height matches scaled height cleanly
  useEffect(() => {
    const el = a4RootRef.current;
    if (!el || (status !== 'ready' && status !== 'fallback')) return undefined;

    normalizeDocxDomElement(el);
    const updateH = () => {
      const h = Math.max(VIRTUAL_A4_HEIGHT_PX, Math.ceil(el.scrollHeight || 0));
      if (h > 0) setRawHeight(h);
    };
    updateH();

    const observer = new ResizeObserver(updateH);
    observer.observe(el);
    return () => observer.disconnect();
  }, [status, fallbackHtml]);

  // Live search highlight inside rendered DOCX DOM
  useEffect(() => {
    const container = a4RootRef.current;
    if (!container || (status !== 'ready' && status !== 'fallback')) return;

    container.querySelectorAll('mark[data-ap-search="1"]').forEach((mark) => {
      const parent = mark.parentNode;
      if (parent) {
        parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
        parent.normalize();
      }
    });

    const q = String(searchQuery || '').trim().toLowerCase();
    if (!q) {
      setMatchCount(0);
      return;
    }

    let found = 0;
    let firstMark = null;
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.toLowerCase().includes(q)) {
        textNodes.push(node);
      }
    }

    for (const tNode of textNodes) {
      const text = tNode.nodeValue || '';
      const lower = text.toLowerCase();
      let idx = 0;
      const frag = document.createDocumentFragment();
      while (idx < text.length) {
        const hit = lower.indexOf(q, idx);
        if (hit === -1) {
          frag.appendChild(document.createTextNode(text.slice(idx)));
          break;
        }
        if (hit > idx) frag.appendChild(document.createTextNode(text.slice(idx, hit)));
        const mark = document.createElement('mark');
        mark.setAttribute('data-ap-search', '1');
        mark.style.backgroundColor = 'rgba(229, 37, 33, 0.38)';
        mark.style.color = 'inherit';
        mark.style.borderRadius = '3px';
        mark.style.padding = '0 1px';
        mark.textContent = text.slice(hit, hit + q.length);
        if (!firstMark) firstMark = mark;
        frag.appendChild(mark);
        found += 1;
        idx = hit + q.length;
      }
      tNode.parentNode?.replaceChild(frag, tNode);
    }

    setMatchCount(found);
    if (firstMark) {
      firstMark.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
  }, [searchQuery, status]);

  const toneClass = useMemo(
    () => TONE_CLASS_MAP[paperTone] || TONE_CLASS_MAP.original,
    [paperTone]
  );

  const handleSaveAsPdf = async () => {
    if (exportProgress || (status !== 'ready' && status !== 'fallback')) return;
    setExportProgress({
      percent: 5,
      label: isEn ? 'Preparing A4 PDF export…' : 'جاري تجهيز تصدير صفحات A4...',
    });
    try {
      const res = await exportDocxToVisualPdf({
        bytes,
        sourceElement: a4RootRef.current,
        onProgress: (p) => setExportProgress({ percent: p.percent, label: p.label }),
      });
      const base = String(fileName || 'document').replace(/\.[^.]+$/, '');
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
        isEn ? 'Failed to export Word document to PDF.' : 'تعذّر تحويل ملف Word إلى PDF.',
        'error'
      );
    } finally {
      setExportProgress(null);
    }
  };

  return (
    <div
      data-testid="docx-document-viewer"
      className="relative flex-1 min-h-0 flex flex-col bg-[#E5E7EB] dark:bg-[#08080A] overflow-hidden"
    >
      {/* Scoped A4 Virtual Page + Uncropped Table CSS */}
      <style>{`
        ${DOCX_A4_NORMALIZED_CSS}
        .ap-docx-a4-root section.ap-docx,
        .ap-docx-a4-root article.ap-docx-fallback {
          border-radius: 12px !important;
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18) !important;
          margin-bottom: 12px !important;
        }
      `}</style>

      {/* Compact DOCX Floating Action Bar */}
      <div className="shrink-0 relative z-20 isolate pointer-events-auto flex items-center justify-between gap-2 px-2.5 sm:px-3 py-1.5 border-b border-black/10 dark:border-white/10 bg-[#FFFFFF] dark:bg-[#111114]">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-extrabold tracking-wide whitespace-nowrap">
            DOCX
          </span>
          {searchQuery && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap text-[#52525B] dark:text-[#A1A1AA]">
              <Search className="w-3 h-3 text-[#E52521]" />
              {matchCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            disabled={zoom <= OFFICE_MIN_ZOOM + 0.01}
            onClick={() => viewportRef.current?.stepZoom(-0.25)}
            aria-label={isEn ? 'Zoom Out' : 'تصغير'}
            data-testid="docx-zoom-out-btn"
            className="w-8 h-8 rounded-lg border border-black/10 dark:border-white/10 inline-flex items-center justify-center text-[#09090B] dark:text-white shrink-0 disabled:opacity-35"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span
            dir="ltr"
            data-testid="docx-zoom-label"
            className="text-[11px] font-mono font-bold tabular-nums min-w-[2.5rem] sm:min-w-[3rem] whitespace-nowrap text-center text-[#09090B] dark:text-white"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={zoom >= OFFICE_MAX_ZOOM - 0.01}
            onClick={() => viewportRef.current?.stepZoom(0.25)}
            aria-label={isEn ? 'Zoom In' : 'تكبير'}
            data-testid="docx-zoom-in-btn"
            className="w-8 h-8 rounded-lg border border-black/10 dark:border-white/10 inline-flex items-center justify-center text-[#09090B] dark:text-white shrink-0 disabled:opacity-35"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {typeof onToggleLaser === 'function' && (
            <button
              type="button"
              onClick={onToggleLaser}
              data-testid="docx-laser-toggle"
              className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                laserActive
                  ? 'bg-[#E52521] text-white shadow-sm'
                  : 'border border-black/10 dark:border-white/10 text-[#09090B] dark:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Laser' : 'ليزر'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={(status !== 'ready' && status !== 'fallback') || Boolean(exportProgress)}
            onClick={handleSaveAsPdf}
            data-testid="docx-export-pdf-btn"
            className="h-8 px-2.5 rounded-lg bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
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

      {/* Laser Color Picker Strip when Laser Mode Active */}
      {laserActive && typeof onSelectLaserColor === 'function' && (
        <div className="shrink-0 flex items-center justify-center gap-2 py-1.5 px-3 bg-black/80 text-white border-b border-white/10">
          <span className="text-[11px] font-bold">
            {isEn ? 'Laser Pen Active (Temporary)' : 'قلم الليزر نشط (مؤقت للشرح)'}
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
          data-testid="docx-export-progress"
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

      {/* Loading & Error states */}
      {status === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[#52525B] dark:text-[#A1A1AA]">
          <Loader2 className="w-7 h-7 animate-spin text-[#E52521]" />
          <p className="text-xs font-bold">
            {isEn ? `Opening ${fileName}…` : `جاري فتح ${fileName}...`}
          </p>
        </div>
      )}

      {status === 'error' && (
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full p-5 rounded-2xl border border-[#E52521]/30 bg-white dark:bg-[#141416] text-center space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-[#E52521] mx-auto" />
            <p className="text-sm font-extrabold text-[#09090B] dark:text-white">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Unified Xodo-Style Auto-Fit Virtual A4 Stage */}
      <div
        className={
          status === 'loading' || status === 'error'
            ? 'h-0 overflow-hidden opacity-0 pointer-events-none'
            : 'flex-1 min-h-0 flex flex-col'
        }
      >
        <OfficePinchZoomViewport
          ref={viewportRef}
          scrollElementRef={scrollElRef}
          zoom={zoom}
          onZoomChange={setZoom}
          testId="docx-pinch-viewport"
        >
          {({ availableWidth, zoom: currentZoom }) => {
            const { displayWidth, effectiveScale } = computeOfficeFitMetrics({
              viewportWidth: availableWidth + 20,
              virtualWidth: VIRTUAL_A4_WIDTH_PX,
              zoom: currentZoom,
              sidePad: 10,
            });
            const scaledHeight = Math.max(200, Math.ceil(rawHeight * effectiveScale));

            return (
              <div
                data-testid="docx-scaled-box"
                data-fit-scale={effectiveScale.toFixed(4)}
                style={{
                  width: `${displayWidth}px`,
                  height: `${scaledHeight}px`,
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                <div
                  ref={a4RootRef}
                  data-testid="docx-a4-virtual-page"
                  style={{
                    width: `${VIRTUAL_A4_WIDTH_PX}px`,
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    transform: `scale(${effectiveScale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`ap-docx-a4-root ap-docx-host ${toneClass}`}
                >
                  <div
                    ref={mountRef}
                    className={status === 'fallback' ? 'hidden' : ''}
                  />
                  {status === 'fallback' && (
                    <article
                      dir="auto"
                      className="ap-docx-fallback leading-relaxed space-y-4 [&_h1]:text-2xl [&_h1]:font-extrabold [&_h2]:text-xl [&_h2]:font-bold [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-zinc-300 [&_td]:p-2 [&_th]:border [&_th]:border-zinc-300 [&_th]:p-2 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg"
                      dangerouslySetInnerHTML={{ __html: fallbackHtml }}
                    />
                  )}
                </div>
              </div>
            );
          }}
        </OfficePinchZoomViewport>
      </div>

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
