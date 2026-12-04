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
import { clampZoom, PINCH_RERENDER_DEBOUNCE_MS } from '../../utils/readerViewportEngine.js';
import { LaserOverlayCanvas, LASER_GLOW_COLORS } from './LaserOverlayCanvas.jsx';

const TONE_CLASS_MAP = {
  original: 'reader-tone-original',
  'smart-dark': 'reader-tone-smart-dark',
  sepia: 'reader-tone-sepia',
  dim: 'reader-tone-dim',
  'oled-dark': 'reader-tone-smart-dark',
};

/**
 * Ahmed's Paper V3.0 — Fast, Fault-Tolerant Client-Side DOCX Viewer
 * - Primary engine: `docx-preview` preserving Word pages, tables, RTL Arabic, images, and typography
 * - Automatic safe fallback: `mammoth` -> `DOMPurify.sanitize()` clean HTML
 * - Supports 60fps CSS pinch-to-zoom, in-document search, paper reading tones, Laser Pen presentation mode,
 *   and optional 1-click "حفظ كـ PDF" export
 */
export function DocxDocumentViewer({
  bytes,
  fileName = 'document.docx',
  paperTone = 'original',
  searchQuery = '',
  laserActive = false,
  laserColor = '#E11D48',
  stylusOnly = false,
  onExportAsPdf,
  onToggleLaser,
  onSelectLaserColor,
}) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const mountRef = useRef(null);
  const scrollRef = useRef(null);
  const pinchWrapperRef = useRef(null);

  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'fallback' | 'error'
  const [fallbackHtml, setFallbackHtml] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [zoom, setZoom] = useState(1);
  const [matchCount, setMatchCount] = useState(0);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const pinchRef = useRef(null);
  const pinchTimerRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setFallbackHtml('');
    setErrorMsg('');

    const runRender = async () => {
      if (!bytes || bytes.byteLength === 0) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(isEn ? 'Empty DOCX file.' : 'ملف Word فارغ أو تالف.');
        }
        return;
      }

      const safeBuf = bytes instanceof Uint8Array
        ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        : bytes instanceof ArrayBuffer
          ? bytes.slice(0)
          : new Uint8Array(bytes).buffer;

      // Primary: docx-preview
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
            // Apply dir="auto" on rendered paragraphs for clean Arabic RTL shaping
            mountRef.current.querySelectorAll('p, li, td, th, h1, h2, h3, h4').forEach((el) => {
              if (!el.getAttribute('dir')) el.setAttribute('dir', 'auto');
            });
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

  // Lightweight live search highlight inside rendered DOCX DOM
  useEffect(() => {
    const container = mountRef.current;
    if (!container || (status !== 'ready' && status !== 'fallback')) return;

    // Clear previous <mark> tags cleanly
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

  const toneClass = useMemo(
    () => TONE_CLASS_MAP[paperTone] || TONE_CLASS_MAP.original,
    [paperTone]
  );

  const handleSaveAsPdf = async () => {
    if (!onExportAsPdf || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      await onExportAsPdf();
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div
      data-testid="docx-document-viewer"
      className="relative flex-1 min-h-0 flex flex-col bg-[#E5E7EB] dark:bg-[#08080A] overflow-hidden"
    >
      {/* Compact DOCX Floating Action Bar */}
      <div className="shrink-0 relative z-20 isolate pointer-events-auto flex items-center justify-between gap-2 px-3 py-1.5 border-b border-black/10 dark:border-white/10 bg-[#FFFFFF] dark:bg-[#111114]">
        <div className="flex items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-extrabold tracking-wide">
            DOCX
          </span>
          {searchQuery && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#52525B] dark:text-[#A1A1AA]">
              <Search className="w-3 h-3 text-[#E52521]" />
              {matchCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z - 0.15))}
            aria-label={isEn ? 'Zoom Out' : 'تصغير'}
            className="w-8 h-8 rounded-lg border border-black/10 dark:border-white/10 inline-flex items-center justify-center text-[#09090B] dark:text-white"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span dir="ltr" className="text-[11px] font-mono font-bold tabular-nums min-w-[3rem] text-center text-[#09090B] dark:text-white">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z + 0.15))}
            aria-label={isEn ? 'Zoom In' : 'تكبير'}
            className="w-8 h-8 rounded-lg border border-black/10 dark:border-white/10 inline-flex items-center justify-center text-[#09090B] dark:text-white"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {typeof onToggleLaser === 'function' && (
            <button
              type="button"
              onClick={onToggleLaser}
              data-testid="docx-laser-toggle"
              className={`h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-extrabold transition-colors ${
                laserActive
                  ? 'bg-[#E52521] text-white shadow-sm'
                  : 'border border-black/10 dark:border-white/10 text-[#09090B] dark:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Laser' : 'ليزر'}</span>
            </button>
          )}

          {typeof onExportAsPdf === 'function' && (
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={handleSaveAsPdf}
              data-testid="docx-export-pdf-btn"
              className="h-8 px-2.5 rounded-lg bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              {isExportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              <span>{isEn ? 'Save as PDF' : 'حفظ كـ PDF'}</span>
            </button>
          )}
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

      {/* Main Scrollable DOCX Content */}
      <div
        ref={scrollRef}
        data-pdf-scroll-container="true"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ touchAction: 'pan-x pan-y', WebkitOverflowScrolling: 'touch' }}
        className="relative flex-1 min-h-0 overflow-auto no-scrollbar overscroll-y-contain px-2 sm:px-6 py-4"
      >
        {status === 'loading' && (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#52525B] dark:text-[#A1A1AA]">
            <Loader2 className="w-7 h-7 animate-spin text-[#E52521]" />
            <p className="text-xs font-bold">
              {isEn ? `Opening ${fileName}…` : `جاري فتح ${fileName}...`}
            </p>
          </div>
        )}

        {status === 'error' && (
          <div className="max-w-md mx-auto my-14 p-5 rounded-2xl border border-[#E52521]/30 bg-white dark:bg-[#141416] text-center space-y-2.5">
            <AlertTriangle className="w-8 h-8 text-[#E52521] mx-auto" />
            <p className="text-sm font-extrabold text-[#09090B] dark:text-white">{errorMsg}</p>
          </div>
        )}

        <div
          ref={pinchWrapperRef}
          style={{
            transformOrigin: 'top center',
            zoom: zoom,
          }}
          className={`mx-auto w-[794px] transition-opacity ${toneClass} ${
            status === 'loading' || status === 'error' ? 'opacity-0 pointer-events-none h-0 overflow-hidden' : 'opacity-100'
          }`}
        >
          {/* Primary docx-preview mount */}
          <div
            ref={mountRef}
            className={
              status === 'fallback'
                ? 'hidden'
                : 'ap-docx-host [&_.ap-docx-wrapper]:!bg-transparent [&_.ap-docx-wrapper]:!p-0 [&_section.ap-docx]:!w-[794px] [&_section.ap-docx]:!min-h-[1123px] [&_section.ap-docx]:!mx-auto [&_section.ap-docx]:!mb-6 [&_section.ap-docx]:!bg-white [&_section.ap-docx]:!text-[#111827] [&_section.ap-docx]:!rounded-2xl [&_section.ap-docx]:!shadow-2xl [&_section.ap-docx]:!p-[64px] [&_section.ap-docx]:!box-border [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-zinc-300 [&_td]:p-2'
            }
          />

          {/* Secondary mammoth + DOMPurify sanitized HTML fallback */}
          {status === 'fallback' && (
            <article
              dir="auto"
              className="w-[794px] min-h-[1123px] mx-auto bg-white text-[#111827] rounded-2xl shadow-2xl p-[64px] box-border leading-relaxed space-y-4 [&_h1]:text-2xl [&_h1]:font-extrabold [&_h2]:text-xl [&_h2]:font-bold [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-zinc-300 [&_td]:p-2 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg"
              dangerouslySetInnerHTML={{ __html: fallbackHtml }}
            />
          )}
        </div>
      </div>

      {/* Ephemeral Vanishing Presentation Laser Pen Overlay */}
      <LaserOverlayCanvas active={laserActive} color={laserColor} stylusOnly={stylusOnly} scrollContainerRef={scrollRef} />
    </div>
  );
}
