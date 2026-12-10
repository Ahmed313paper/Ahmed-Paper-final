import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, X, FileWarning, Eye } from 'lucide-react';
import { openPdfJsDocument } from '../utils/pdfWorker.js';
import { triggerCleanPdfDownload } from '../utils/pdfOpenFlow.js';
import { formatArabicPages, formatDisplayFilename, yieldToMain } from '../utils/format.js';
import { useI18n } from '../utils/i18n.js';

function canvasToPngUrl(canvas) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve({ url: URL.createObjectURL(blob), isBlobUrl: true });
          } else {
            resolve({ url: canvas.toDataURL('image/png'), isBlobUrl: false });
          }
        },
        'image/png',
        1
      );
      return;
    }
    resolve({ url: canvas.toDataURL('image/png'), isBlobUrl: false });
  });
}

async function renderPageToHighDpiPng(pdfDoc, pageNumber) {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(String(navigator.userAgent || '')) ||
    (typeof navigator !== 'undefined' &&
      navigator.platform === 'MacIntel' &&
      Number(navigator.maxTouchPoints || 0) > 1);

  const targetDisplayWidth = isMobile ? 760 : 980;
  const scale = targetDisplayWidth / Math.max(1, baseViewport.width);
  const dpr = Math.min(Math.max(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2, 2), 3);
  let renderScale = scale * dpr;

  const maxEdge = isMobile ? 2200 : 3400;
  const maxArea = isMobile ? 3_400_000 : 9_500_000;
  const maxEdgeScale = maxEdge / Math.max(1, baseViewport.width, baseViewport.height);
  if (renderScale > maxEdgeScale) renderScale = maxEdgeScale;
  const area = baseViewport.width * renderScale * (baseViewport.height * renderScale);
  if (area > maxArea) renderScale *= Math.sqrt(maxArea / area);

  const viewport = page.getViewport({ scale: Math.max(0.2, renderScale) });
  const canvas = document.createElement('canvas');
  canvas.setAttribute('dir', 'ltr');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.direction = 'ltr';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  }).promise;

  const { url, isBlobUrl } = await canvasToPngUrl(canvas);
  const pixelWidth = canvas.width;
  const pixelHeight = canvas.height;
  canvas.width = 0;
  canvas.height = 0;

  return {
    pageNumber,
    url,
    isBlobUrl,
    width: pixelWidth,
    height: pixelHeight,
  };
}

export function SheetPreviewModal({ isOpen, bytes, fileName, pageCount, onClose }) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const [renderedPages, setRenderedPages] = useState([]);
  const [totalPages, setTotalPages] = useState(Math.max(1, Number(pageCount) || 1));
  const [isLoading, setIsLoading] = useState(false);
  const [renderError, setRenderError] = useState('');
  const createdUrlsRef = useRef([]);

  const revokeCreatedUrls = () => {
    for (const url of createdUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked URLs
      }
    }
    createdUrlsRef.current = [];
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !bytes) {
      revokeCreatedUrls();
      setRenderedPages([]);
      setRenderError('');
      setIsLoading(false);
      return undefined;
    }

    let cancelled = false;
    let pdfDoc = null;

    const safeDestroyPdfDoc = (doc) => {
      if (doc && typeof doc.destroy === 'function') {
        try {
          Promise.resolve(doc.destroy()).catch(() => {});
        } catch {
          // Ignore PDF.js cleanup error
        }
      }
    };

    revokeCreatedUrls();
    setRenderedPages([]);
    setRenderError('');
    setIsLoading(true);
    setTotalPages(Math.max(1, Number(pageCount) || 1));

    const run = async () => {
      try {
        pdfDoc = await openPdfJsDocument(bytes);
        if (cancelled) {
          safeDestroyPdfDoc(pdfDoc);
          return;
        }
        const docPages = Math.max(1, Number(pdfDoc.numPages) || Number(pageCount) || 1);
        setTotalPages(docPages);

        for (let p = 1; p <= docPages; p += 1) {
          if (cancelled) break;
          const rendered = await renderPageToHighDpiPng(pdfDoc, p);
          if (cancelled) {
            if (rendered.isBlobUrl) {
              try {
                URL.revokeObjectURL(rendered.url);
              } catch {
                // ignore
              }
            }
            break;
          }
          if (rendered.isBlobUrl) {
            createdUrlsRef.current.push(rendered.url);
          }
          setRenderedPages((prev) => [...prev, rendered]);
          await yieldToMain();
        }
      } catch {
        if (!cancelled) {
          setRenderError(t('sheetPreviewRenderError'));
        }
      } finally {
        safeDestroyPdfDoc(pdfDoc);
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    run();

    return () => {
      cancelled = true;
      safeDestroyPdfDoc(pdfDoc);
      revokeCreatedUrls();
    };
  }, [isOpen, bytes, pageCount, t]);

  if (!isOpen || !bytes) return null;

  const safeName = fileName || 'document.pdf';
  const displayTitle = formatDisplayFilename(safeName, 32);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-preview-modal-title"
      data-testid="sheet-preview-modal"
      data-no-ptr="true"
      className="fixed inset-0 z-[120] flex flex-col bg-[#FAFAFA] dark:bg-[#000000] text-[#09090B] dark:text-[#FFFFFF] animate-tab-fade"
    >
      {/* Top Header with mandatory iOS standalone safe-area top padding */}
      <header
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 20px) + 12px)' }}
        className="flex-none border-b border-[#E5E7EB] dark:border-[#222226] bg-white/95 dark:bg-[#0B0B0D]/95 backdrop-blur-md px-3 sm:px-5 pb-3"
      >
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onClose}
            data-testid="sheet-preview-close-btn"
            aria-label={t('close')}
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141416] text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 active:scale-[0.97] transition-all shrink-0"
          >
            <X className="w-4 h-4 text-[#E52521] shrink-0" />
            <span>{t('close')}</span>
          </button>

          <div className="min-w-0 flex-1 text-center">
            <h2
              id="sheet-preview-modal-title"
              title={safeName}
              className="text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF] truncate"
            >
              <bdi>{displayTitle}</bdi>
            </h2>
            <p className="text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA] tabular-nums flex items-center justify-center gap-1.5">
              <Eye className="w-3 h-3 text-[#E52521] shrink-0" />
              <span>
                {isEn
                  ? `${totalPages} ${totalPages === 1 ? 'page' : 'pages'}`
                  : formatArabicPages(totalPages)}
              </span>
              {isLoading && (
                <span>
                  · {renderedPages.length}/{totalPages}
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={() => triggerCleanPdfDownload(bytes, safeName)}
            data-testid="sheet-preview-download-btn"
            className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs sm:text-sm font-extrabold active:scale-[0.97] transition-all shrink-0 whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{t('downloadPdfFileBtn')}</span>
          </button>
        </div>
      </header>

      {/* Scrollable High-DPI Page Preview Gallery */}
      <div
        data-ui-scroll="true"
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5 pb-[calc(28px+env(safe-area-inset-bottom,0px))]"
      >
        <div className="max-w-3xl mx-auto space-y-5">
          {renderError && renderedPages.length === 0 && (
            <div className="rounded-2xl border border-[#E52521]/30 bg-red-50/70 dark:bg-[#190C0C] p-6 text-center space-y-3">
              <FileWarning className="w-8 h-8 text-[#E52521] mx-auto" />
              <p className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">{renderError}</p>
              <button
                type="button"
                onClick={() => triggerCleanPdfDownload(bytes, safeName)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#E52521] text-white text-xs sm:text-sm font-bold hover:bg-[#C81E1A]"
              >
                <Download className="w-4 h-4" />
                <span>{t('downloadPdfFileBtn')}</span>
              </button>
            </div>
          )}

          {renderedPages.map((page) => (
            <figure
              key={page.pageNumber}
              data-testid={`sheet-preview-page-${page.pageNumber}`}
              className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-2.5 sm:p-4 shadow-sm space-y-2.5"
            >
              <figcaption className="flex items-center justify-between px-1 text-[11px] font-bold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                <span>
                  {isEn
                    ? `Page ${page.pageNumber} of ${totalPages}`
                    : `صفحة ${page.pageNumber} من ${totalPages}`}
                </span>
              </figcaption>
              <div className="overflow-hidden rounded-xl border border-[#E5E7EB]/80 dark:border-[#222226] bg-white">
                <img
                  src={page.url}
                  alt={isEn ? `Page ${page.pageNumber}` : `صفحة ${page.pageNumber}`}
                  width={page.width}
                  height={page.height}
                  className="block w-full h-auto select-none"
                />
              </div>
            </figure>
          ))}

          {isLoading && (
            <div
              data-testid="sheet-preview-loading"
              className="flex flex-col items-center justify-center gap-2.5 py-8 text-center"
            >
              <Loader2 className="w-6 h-6 animate-spin text-[#E52521]" />
              <p className="text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                {renderedPages.length > 0
                  ? isEn
                    ? `Rendering pages (${renderedPages.length} / ${totalPages})...`
                    : `جاري تجهيز معاينة الصفحات (${renderedPages.length} / ${totalPages})...`
                  : t('sheetPreviewLoading')}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
