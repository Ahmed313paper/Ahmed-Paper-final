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
import { SmartRightScrollbar } from '../SmartRightScrollbar.jsx';

const TONE_CLASS_MAP = {
  original: 'reader-tone-original',
  'smart-dark': 'reader-tone-smart-dark',
  sepia: 'reader-tone-sepia',
  dim: 'reader-tone-dim',
  'oled-dark': 'reader-tone-smart-dark',
};

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Tier 3A silent fallback: extracts <w:t> text grouped by <w:p> directly from word/document.xml
 * via JSZip when docx-preview and mammoth both fail on a malformed OOXML archive.
 */
async function extractDocxXmlParagraphsHtml(arrayBuffer) {
  try {
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(arrayBuffer);
    const docEntry = zip.file('word/document.xml');
    if (!docEntry) return '';
    const xml = await docEntry.async('string');
    if (!xml) return '';

    const paragraphs = [];
    if (typeof DOMParser !== 'undefined') {
      try {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        const pNodes = Array.from(doc.getElementsByTagName('*')).filter(
          (n) => n.localName === 'p'
        );
        for (const pNode of pNodes) {
          const tNodes = Array.from(pNode.getElementsByTagName('*')).filter(
            (n) => n.localName === 't'
          );
          const line = tNodes
            .map((t) => t.textContent || '')
            .join('')
            .trim();
          if (line) paragraphs.push(line);
        }
      } catch {
        // Fall through to regex extraction
      }
    }

    if (paragraphs.length === 0) {
      const pBlocks = xml.split(/<\/w:p>/i);
      for (const block of pBlocks) {
        const matches = [...block.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi)];
        const line = matches
          .map((m) => m[1] || '')
          .join('')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .trim();
        if (line) paragraphs.push(line);
      }
    }

    if (paragraphs.length === 0) return '';
    return paragraphs.map((p) => `<p dir="auto">${escapeHtmlText(p)}</p>`).join('\n');
  } catch {
    return '';
  }
}

/**
 * Tier 3B silent fallback for legacy binary .doc (OLE2) files:
 * extracts clean readable Arabic/Latin UTF-16LE or ASCII paragraph runs.
 */
function extractLegacyDocTextHtml(arrayBuffer) {
  try {
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 32) return '';
    const runs = [];
    let current = '';

    // Scan UTF-16LE streams (Word 97-2003 stores Arabic & Unicode text as UTF-16LE)
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = bytes[i] | (bytes[i + 1] << 8);
      const isArabic = code >= 0x0600 && code <= 0x06ff;
      const isPrintableLatin = code >= 0x20 && code <= 0x7e;
      const isNewline = code === 0x0d || code === 0x0a;
      if (isArabic || isPrintableLatin) {
        current += String.fromCharCode(code);
      } else if (isNewline) {
        const trimmed = current.trim();
        if (trimmed.length >= 4 && /[\u0600-\u06FFa-zA-Z]/.test(trimmed)) {
          runs.push(trimmed);
        }
        current = '';
      } else {
        const trimmed = current.trim();
        if (trimmed.length >= 8 && /[\u0600-\u06FFa-zA-Z]{3,}/.test(trimmed)) {
          runs.push(trimmed);
        }
        current = '';
      }
      if (runs.length >= 600) break;
    }

    const tail = current.trim();
    if (tail.length >= 4 && /[\u0600-\u06FFa-zA-Z]/.test(tail)) {
      runs.push(tail);
    }

    const unique = runs.filter(
      (line) => !/^(?:Root Entry|WordDocument|1Table|0Table|SummaryInformation|CompObj|Microsoft Word)/i.test(line)
    );
    if (unique.length === 0) return '';
    return unique.map((p) => `<p dir="auto">${escapeHtmlText(p)}</p>`).join('\n');
  } catch {
    return '';
  }
}

function applyBidiAutoToDocxDom(rootEl) {
  if (!rootEl) return;
  try {
    rootEl.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote').forEach((el) => {
      if (!el.getAttribute('dir')) {
        el.setAttribute('dir', 'auto');
      }
    });
  } catch {
    // ignore
  }
}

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
  chromeVisible = true,
  lockedTopInsetPx = 0,
  onScrollAutoHide,
  onSingleTapToggle,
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
  const onScrollAutoHideRef = useRef(onScrollAutoHide);
  onScrollAutoHideRef.current = onScrollAutoHide;
  const lastScrollTopRef = useRef(0);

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
            applyBidiAutoToDocxDom(mountRef.current);
            setStatus('ready');
            return;
          }
        }
      } catch {
        // Fall through silently to mammoth + DOMPurify fallback
      }

      if (cancelled) return;

      // Secondary silent fallback: mammoth -> DOMPurify
      try {
        const mammothMod = await import('mammoth');
        const mammoth = mammothMod?.default || mammothMod;
        const result = await mammoth.convertToHtml({ arrayBuffer: safeBuf });
        const cleanHtml = DOMPurify.sanitize(result?.value || '', {
          USE_PROFILES: { html: true },
        });
        if (!cancelled && cleanHtml.trim()) {
          setFallbackHtml(cleanHtml);
          setStatus('fallback');
          return;
        }
      } catch {
        // Fall through silently to JSZip word/document.xml & legacy .doc text extractor
      }

      if (cancelled) return;

      // Tertiary silent fallback: JSZip <w:t> XML extractor or legacy binary .doc text extractor
      const xmlHtml = await extractDocxXmlParagraphsHtml(safeBuf);
      const extractedHtml = xmlHtml || extractLegacyDocTextHtml(safeBuf);
      const safeFallback = DOMPurify.sanitize(extractedHtml, {
        USE_PROFILES: { html: true },
      });

      if (!cancelled) {
        if (safeFallback.trim()) {
          setFallbackHtml(safeFallback);
          setStatus('fallback');
        } else {
          setFallbackHtml(
            `<p dir="auto">${escapeHtmlText(
              isEn
                ? 'This document contains non-text or empty content.'
                : 'يحتوي هذا المستند على عناصر غير نصية أو صفحات فارغة.'
            )}</p>`
          );
          setStatus('fallback');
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

  // Trigger unified 2-stage full-screen auto-hide when user begins scrolling DOCX
  useEffect(() => {
    const el = scrollElRef.current;
    if (!el || (status !== 'ready' && status !== 'fallback')) return undefined;
    const onScroll = () => {
      const st = el.scrollTop || 0;
      const delta = Math.abs(st - lastScrollTopRef.current);
      lastScrollTopRef.current = st;
      if (delta > 6 && st > 12) {
        onScrollAutoHideRef.current?.();
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [status]);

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
          unicode-bidi: plaintext;
        }
        .ap-docx-a4-root p,
        .ap-docx-a4-root li,
        .ap-docx-a4-root td,
        .ap-docx-a4-root th {
          unicode-bidi: plaintext;
        }
      `}</style>

      {/* Compact DOCX Floating Action Bar (auto-hides smoothly in Stage 2 full-screen) */}
      <div
        data-reader-floating-ui="true"
        style={{
          top: `${lockedTopInsetPx + 58}px`,
          transform: chromeVisible ? 'translate3d(0, 0, 0)' : 'translate3d(0, -160%, 0)',
          opacity: chromeVisible ? 1 : 0,
          transition: 'transform 180ms ease-out, opacity 180ms ease-out',
          willChange: 'transform, opacity',
        }}
        className={`absolute inset-x-0 z-30 isolate py-1.5 px-2.5 sm:px-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2 bg-[#FFFFFF]/95 dark:bg-[#111114]/95 ${
          chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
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
          onSingleTap={() => onSingleTapToggle?.()}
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
              <div style={{ paddingTop: `${lockedTopInsetPx + 112}px` }}>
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
              </div>
            );
          }}
        </OfficePinchZoomViewport>

        {/* Fast vertical side scrubber */}
        <SmartRightScrollbar
          scrollContainerRef={scrollElRef}
          visible={status === 'ready' || status === 'fallback'}
        />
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
