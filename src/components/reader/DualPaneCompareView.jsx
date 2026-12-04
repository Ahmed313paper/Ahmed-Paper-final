import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Link2,
  Link2Off,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  FileText,
  Upload,
  Columns2,
  ArrowLeftRight,
  Loader2,
  Copy,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { openPdfJsDocument } from '../../utils/pdfWorker.js';
import { getVaultFileBytes } from '../../utils/fileVault.js';
import { formatDisplayFilename } from '../../utils/format.js';
import { useI18n } from '../../utils/i18n.js';
import { computeSafeCanvasBudget, isMobileViewport } from '../../utils/readerViewportEngine.js';

function ComparePane({
  paneId,
  label,
  docState,
  pageNumber,
  zoom,
  isDark,
  onPrevPage,
  onNextPage,
  onZoomIn,
  onZoomOut,
  onScrollRatio,
  externalScrollRatio,
  onPickAnother,
  t,
}) {
  const scrollRef = useRef(null);
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const suppressSyncRef = useRef(false);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [retryTick, setRetryTick] = useState(0);
  const [paneSize, setPaneSize] = useState({ width: 0, height: 0 });

  // Wait for non-zero layout dimensions & track pane resize reactively
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    let rafId = null;

    const measure = () => {
      const nextW = Math.floor(el.clientWidth || el.getBoundingClientRect?.().width || 0);
      const nextH = Math.floor(el.clientHeight || el.getBoundingClientRect?.().height || 0);
      if (nextW > 0 && nextH > 0) {
        setPaneSize((prev) =>
          Math.abs(prev.width - nextW) >= 4 || prev.height === 0
            ? { width: nextW, height: nextH }
            : prev
        );
      }
    };

    measure();
    rafId = window.requestAnimationFrame(measure);

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
        ro.disconnect();
      };
    }
    window.addEventListener('resize', measure);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
    };
  }, [docState?.loading]);

  // Sync external scroll ratio from partner pane when Sync Scroll is active
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || externalScrollRatio == null) return;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    if (maxScroll <= 0) return;
    suppressSyncRef.current = true;
    el.scrollTop = Math.round(externalScrollRatio * maxScroll);
    window.requestAnimationFrame(() => {
      suppressSyncRef.current = false;
    });
  }, [externalScrollRatio]);

  // Render active page cleanly with non-zero layout check, awaited cancellation, clamped DPR <= 2, safe pixel budget & white fill
  useEffect(() => {
    const pdfDoc = docState?.pdfDoc;
    const canvas = canvasRef.current;
    if (!pdfDoc || !canvas || docState?.loading) return undefined;

    const measuredW = paneSize.width || Math.floor(scrollRef.current?.clientWidth || 0);
    const measuredH = paneSize.height || Math.floor(scrollRef.current?.clientHeight || 0);
    if (measuredW <= 0 || measuredH <= 0) {
      return undefined;
    }

    let cancelled = false;
    setRendering(true);
    setRenderError('');

    const renderPage = async () => {
      try {
        // Properly cancel AND await any active renderTask before starting a new render
        if (renderTaskRef.current) {
          const prevTask = renderTaskRef.current;
          renderTaskRef.current = null;
          try {
            prevTask.cancel();
            await prevTask.promise;
          } catch {
            // expected RenderingCancelledException
          }
        }
        if (cancelled) return;

        const safePage = Math.max(1, Math.min(pdfDoc.numPages || 1, pageNumber));
        const page = await pdfDoc.getPage(safePage);
        if (cancelled) return;

        const baseVp = page.getViewport({ scale: 1, rotation: page.rotate || 0 });
        const containerW = Math.max(180, measuredW - 24);
        const fitScale = Math.min(1.6, containerW / Math.max(1, baseVp.width));
        const effScale = Math.max(0.35, fitScale * zoom);
        const viewport = page.getViewport({ scale: effScale, rotation: page.rotate || 0 });

        // Clamp DPR strictly to max 2 and apply safe GPU canvas pixel budget (mobile & desktop)
        const mobile = isMobileViewport();
        const clampedDpr = Math.max(1, Math.min(2, Number(window.devicePixelRatio) || 1));
        const safeBudget = computeSafeCanvasBudget({
          baseWidth: baseVp.width,
          baseHeight: baseVp.height,
          desiredScale: effScale * clampedDpr,
          isMobile: mobile,
        });
        const renderScale = Math.max(0.1, safeBudget.renderScale);
        const renderVp = page.getViewport({
          scale: renderScale,
          rotation: page.rotate || 0,
        });

        const pixelW = Math.max(1, Math.min(safeBudget.pixelWidth, Math.round(renderVp.width)));
        const pixelH = Math.max(1, Math.min(safeBudget.pixelHeight, Math.round(renderVp.height)));

        canvas.setAttribute('dir', 'ltr');
        canvas.width = pixelW;
        canvas.height = pixelH;
        canvas.style.width = `${Math.max(1, Math.round(viewport.width))}px`;
        canvas.style.height = `${Math.max(1, Math.round(viewport.height))}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) {
          throw new Error('Canvas 2D context unavailable');
        }
        ctx.direction = 'ltr';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = page.render({ canvasContext: ctx, viewport: renderVp });
        renderTaskRef.current = task;
        await task.promise;
        if (renderTaskRef.current === task) {
          renderTaskRef.current = null;
        }
        if (!cancelled) {
          setRendering(false);
          setRenderError('');
        }
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          setRendering(false);
          setRenderError(t('compareRenderErrorTitle'));
        }
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [docState?.pdfDoc, docState?.loading, pageNumber, zoom, paneSize.width, paneSize.height, retryTick, t]);

  const handleScroll = () => {
    if (suppressSyncRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
    onScrollRatio?.(el.scrollTop / maxScroll);
  };

  return (
    <div
      data-testid={`compare-pane-${paneId}`}
      className={`flex flex-col min-w-0 min-h-0 flex-1 overflow-hidden ${
        isDark ? 'bg-[#050507]' : 'bg-[#ECEAE4]'
      }`}
    >
      {/* Compact Pane Mini-Header */}
      <div
        className={`flex-none h-10 px-2.5 border-b flex items-center justify-between gap-2 text-xs ${
          isDark
            ? 'bg-[#0E0E12] border-white/10 text-white'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-1.5 py-0.5 rounded-md bg-[#E52521] text-white text-[10px] font-black shrink-0">
            {label}
          </span>
          <span className="font-bold truncate max-w-[140px] sm:max-w-[200px]" title={docState?.name}>
            <bdi>{formatDisplayFilename(docState?.name || '---', 22)}</bdi>
          </span>
          {onPickAnother && (
            <button
              type="button"
              onClick={onPickAnother}
              className="text-[10px] font-extrabold text-[#E52521] hover:underline shrink-0"
            >
              {t('compareChangeDocB')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0" dir="ltr">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={onPrevPage}
            data-testid={`compare-prev-${paneId}`}
            className="w-6 h-6 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 flex items-center justify-center"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span
            data-testid={`compare-page-indicator-${paneId}`}
            className="text-[11px] font-mono font-extrabold tabular-nums px-1"
          >
            {pageNumber} / {docState?.pageCount || 1}
          </span>
          <button
            type="button"
            disabled={pageNumber >= (docState?.pageCount || 1)}
            onClick={onNextPage}
            data-testid={`compare-next-${paneId}`}
            className="w-6 h-6 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 flex items-center justify-center"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-3.5 bg-current opacity-15 mx-0.5" />

          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Zoom out"
            className="w-6 h-6 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono font-bold tabular-nums w-8 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Zoom in"
            className="w-6 h-6 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 flex items-center justify-center"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Page Canvas */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-auto p-3 flex justify-center items-start relative"
      >
        {docState?.loading ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center gap-2 text-xs font-bold opacity-75">
            <Loader2 className="w-6 h-6 animate-spin text-[#E52521]" />
            <span>{t('compareRenderingPage')}</span>
          </div>
        ) : renderError ? (
          <div
            data-testid={`compare-error-${paneId}`}
            className="my-auto max-w-xs rounded-2xl border border-[#E52521]/40 bg-[#141418] text-white p-5 text-center space-y-3 shadow-xl"
          >
            <AlertCircle className="w-7 h-7 text-[#E52521] mx-auto" />
            <p className="text-xs font-bold">{renderError}</p>
            <button
              type="button"
              onClick={() => setRetryTick((n) => n + 1)}
              className="px-3.5 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('compareRenderErrorRetry')}</span>
            </button>
          </div>
        ) : (
          <div
            style={{ backgroundColor: '#ffffff', filter: 'none' }}
            className="relative shadow-2xl rounded-sm overflow-hidden bg-white my-auto min-w-[160px] min-h-[200px]"
          >
            <canvas
              ref={canvasRef}
              dir="ltr"
              style={{ backgroundColor: '#ffffff', filter: 'none' }}
              className="block bg-white"
            />
            {rendering && (
              <div className="absolute inset-0 bg-white/75 flex flex-col items-center justify-center gap-1.5 text-slate-800">
                <Loader2 className="w-5 h-5 animate-spin text-[#E52521]" />
                <span className="text-[11px] font-bold">{t('compareRenderingPage')}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function DualPaneCompareView({
  initialDocA = null, // { id, name, bytes }
  vaultFiles = [],
  openTabs = [],
  resolvedTheme = 'dark',
  onClose,
  onNotify,
}) {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const isDark = resolvedTheme === 'dark';

  const [docA, setDocA] = useState(null); // { id, name, bytes, pdfDoc, pageCount, loading }
  const [docB, setDocB] = useState(null);
  const [pickingSlot, setPickingSlot] = useState(initialDocA ? 'B' : 'A'); // null | 'A' | 'B'

  const [pageA, setPageA] = useState(1);
  const [pageB, setPageB] = useState(1);
  const [zoomA, setZoomA] = useState(1);
  const [zoomB, setZoomB] = useState(1);
  const [syncScroll, setSyncScroll] = useState(true);
  const [scrollRatioFromA, setScrollRatioFromA] = useState(null);
  const [scrollRatioFromB, setScrollRatioFromB] = useState(null);

  // Desktop draggable divider percent (25..75) & reactive viewport breakpoint
  const [splitPercent, setSplitPercent] = useState(50);
  const checkSideBySide = () => {
    if (typeof window === 'undefined') return true;
    const w = window.innerWidth;
    const h = window.innerHeight;
    return w >= 768 || (w >= 540 && w > h);
  };

  const [isDesktopSplit, setIsDesktopSplit] = useState(checkSideBySide);
  const draggingDividerRef = useRef(false);
  const containerRef = useRef(null);

  // Mobile portrait quick-flip view mode: 'split' | 'full-a' | 'full-b'
  const [mobileViewMode, setMobileViewMode] = useState('split');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const sync = () => setIsDesktopSplit(checkSideBySide());
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  const openDocumentIntoSlot = useCallback(
    async (slot, { id, name, bytes, password }) => {
      if (!bytes) return;
      const setter = slot === 'A' ? setDocA : setDocB;
      setter((prev) => {
        try {
          prev?.pdfDoc?.destroy?.();
        } catch {
          // ignore
        }
        return { id, name, bytes, password, pdfDoc: null, pageCount: 1, loading: true };
      });
      try {
        const pdfDoc = await openPdfJsDocument(
          new Uint8Array(bytes),
          password ? { password } : {}
        );
        const pageCount = pdfDoc.numPages || 1;
        setter({ id, name, bytes, password, pdfDoc, pageCount, loading: false });
        if (slot === 'A') {
          setPageA(1);
          setPickingSlot((curr) => (curr === 'A' ? 'B' : curr));
        } else {
          setPageB(id === docA?.id && pageCount > 1 ? 2 : 1);
          setPickingSlot(null);
        }
      } catch {
        setter(null);
        onNotify?.(isEn ? 'Could not open PDF for comparison.' : 'تعذّر فتح ملف PDF للمقارنة.', 'error');
      }
    },
    [docA?.id, isEn, onNotify]
  );

  // Hydrate initialDocA on mount
  useEffect(() => {
    if (initialDocA?.bytes) {
      openDocumentIntoSlot('A', initialDocA);
    }
    return () => {
      // Cleanup handled on unmount below
    };
  }, [initialDocA]);

  const docARef = useRef(null);
  const docBRef = useRef(null);
  useEffect(() => {
    docARef.current = docA;
  }, [docA]);
  useEffect(() => {
    docBRef.current = docB;
  }, [docB]);

  // Cleanup latest pdf.js instances on unmount
  useEffect(
    () => () => {
      try {
        docARef.current?.pdfDoc?.destroy?.();
      } catch {
        // ignore
      }
      try {
        docBRef.current?.pdfDoc?.destroy?.();
      } catch {
        // ignore
      }
    },
    []
  );

  // Escape key closes Compare Mode
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (pickingSlot && docA && docB) setPickingSlot(null);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickingSlot, docA, docB, onClose]);

  // Draggable divider pointer tracking (Desktop side-by-side, RTL-aware)
  useEffect(() => {
    const onMove = (e) => {
      if (!draggingDividerRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const isRtlContainer =
        window.getComputedStyle(containerRef.current).direction === 'rtl';
      const rawRatio = isRtlContainer
        ? ((rect.right - e.clientX) / rect.width) * 100
        : ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.max(25, Math.min(75, rawRatio)));
    };
    const onUp = () => {
      draggingDividerRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleSelectVaultFile = async (slot, fileMeta) => {
    const bytes = await getVaultFileBytes(fileMeta.id);
    if (!bytes) {
      onNotify?.(isEn ? 'File bytes unavailable.' : 'تعذّر قراءة بيانات الملف.', 'error');
      return;
    }
    await openDocumentIntoSlot(slot, { id: fileMeta.id, name: fileMeta.name, bytes });
  };

  const handleUploadDeviceFile = async (slot, file) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await openDocumentIntoSlot(slot, {
      id: `compare-upload-${Date.now()}`,
      name: file.name,
      bytes,
    });
  };

  const stepPageA = (delta) => {
    const nextA = Math.max(1, Math.min(docA?.pageCount || 1, pageA + delta));
    setPageA(nextA);
    if (syncScroll && docB) {
      setPageB((currB) => Math.max(1, Math.min(docB.pageCount || 1, currB + delta)));
    }
  };

  const stepPageB = (delta) => {
    const nextB = Math.max(1, Math.min(docB?.pageCount || 1, pageB + delta));
    setPageB(nextB);
    if (syncScroll && docA) {
      setPageA((currA) => Math.max(1, Math.min(docA.pageCount || 1, currA + delta)));
    }
  };

  const cycleMobileFlip = () => {
    setMobileViewMode((m) => (m === 'split' ? 'full-a' : m === 'full-a' ? 'full-b' : 'split'));
  };

  const showPicker = Boolean(pickingSlot) || !docA || !docB;
  const activePickSlot = pickingSlot || (!docA ? 'A' : 'B');

  return (
    <div
      data-testid="dual-pane-compare"
      data-no-ptr="true"
      className={`fixed inset-0 h-[100vh] h-[100dvh] z-[85] flex flex-col overflow-hidden ${
        isDark ? 'bg-[#000000] text-white' : 'bg-[#F8F9FA] text-[#09090B]'
      }`}
    >
      {/* TOP COMPARE CONTROLS BAR */}
      <header
        style={{ paddingTop: 'var(--ap-safe-top-pad)' }}
        className={`flex-none sticky top-0 z-[100] isolate pointer-events-auto box-border h-auto min-h-[52px] pb-2 px-3 border-b flex items-center justify-between gap-2 ${
          isDark
            ? 'bg-[#0B0B0D] border-white/10 text-white'
            : 'bg-[#FFFFFF] border-slate-200 text-slate-900'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#E52521]/15 text-[#E52521] flex items-center justify-center shrink-0">
            <Columns2 className="w-4 h-4" />
          </span>
          <h2 className="text-xs sm:text-sm font-black truncate">{t('compareTitle')}</h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Sync Scroll Toggle */}
          <button
            type="button"
            data-testid="compare-sync-toggle"
            aria-pressed={syncScroll}
            onClick={() => setSyncScroll((v) => !v)}
            className={`h-8 px-2.5 sm:px-3 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1.5 transition-colors ${
              syncScroll
                ? 'bg-[#E52521] text-white shadow-sm'
                : isDark
                  ? 'bg-white/[0.08] text-white/75 hover:text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {syncScroll ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{t('compareSyncScroll')}</span>
          </button>

          {/* Mobile Portrait 1-Tap A ⇄ B Quick-Flip Pill */}
          {docA && docB && (
            <button
              type="button"
              data-testid="compare-mobile-flip-btn"
              onClick={cycleMobileFlip}
              dir="ltr"
              className={`md:hidden h-8 px-2.5 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors ${
                mobileViewMode !== 'split'
                  ? 'bg-[#E52521]/20 text-[#E52521] border border-[#E52521]/40'
                  : isDark
                    ? 'bg-white/[0.08] text-white'
                    : 'bg-slate-100 text-slate-800'
              }`}
            >
              {mobileViewMode === 'split' ? (
                <span>A ⇄ B</span>
              ) : (
                <>
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{mobileViewMode === 'full-a' ? 'A' : 'B'}</span>
                </>
              )}
            </button>
          )}

          {/* Exit Compare */}
          <button
            type="button"
            data-testid="compare-exit-btn"
            onClick={onClose}
            aria-label={t('compareExit')}
            className={`h-8 px-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 transition-colors ${
              isDark
                ? 'bg-white/[0.08] hover:bg-white/15 text-white'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-900'
            }`}
          >
            <X className="w-4 h-4" />
            <span className="hidden sm:inline">{t('compareExit')}</span>
          </button>
        </div>
      </header>

      {/* DOCUMENT PICKER OVERLAY (When Doc A or Doc B still needs selection) */}
      {showPicker ? (
        <div
          data-testid="compare-doc-picker"
          className="flex-1 overflow-y-auto p-4 sm:p-6 flex items-start justify-center"
        >
          <div
            className={`w-full max-w-xl rounded-3xl border p-5 sm:p-6 space-y-5 shadow-2xl ${
              isDark
                ? 'bg-[#0E0E12] border-white/12 text-white'
                : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-black">
                  {activePickSlot === 'A' ? t('comparePickDocA') : t('compareChooseSecondDoc')}
                </h3>
                {docA && activePickSlot === 'B' && (
                  <p className="text-xs opacity-65 mt-0.5 truncate">
                    {t('compareDocA')}: <bdi>{docA.name}</bdi>
                  </p>
                )}
              </div>
              {docA && docB && (
                <button
                  type="button"
                  onClick={() => setPickingSlot(null)}
                  className="w-8 h-8 rounded-xl bg-white/[0.08] flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quick Option: Compare Two Pages of Same Document */}
            {activePickSlot === 'B' && docA && (
              <button
                type="button"
                data-testid="compare-same-doc-btn"
                onClick={() =>
                  openDocumentIntoSlot('B', {
                    id: docA.id,
                    name: docA.name,
                    bytes: docA.bytes,
                    password: docA.password,
                  })
                }
                className="w-full p-3.5 rounded-2xl border border-[#E52521]/50 bg-[#E52521]/10 hover:bg-[#E52521]/18 text-start flex items-center gap-3 transition-colors"
              >
                <span className="w-9 h-9 rounded-xl bg-[#E52521] text-white flex items-center justify-center shrink-0">
                  <Copy className="w-4 h-4" />
                </span>
                <span className="text-xs sm:text-sm font-extrabold">{t('compareSameDoc')}</span>
              </button>
            )}

            {/* Pick from Device Storage */}
            <label className="block w-full p-4 rounded-2xl border-2 border-dashed border-[#E52521]/45 hover:border-[#E52521] bg-[#E52521]/5 text-center cursor-pointer transition-colors">
              <input
                type="file"
                accept="application/pdf,.pdf"
                data-testid="compare-device-upload"
                onChange={(e) => {
                  handleUploadDeviceFile(activePickSlot, e.target.files?.[0]);
                  e.target.value = '';
                }}
                className="sr-only"
              />
              <Upload className="w-5 h-5 text-[#E52521] mx-auto mb-1.5" />
              <span className="text-xs sm:text-sm font-extrabold">{t('compareFromDevice')}</span>
            </label>

            {/* Open Reader Tabs */}
            {openTabs.length > 0 && (
              <div className="space-y-2">
                <span className="text-[11px] font-extrabold opacity-60">
                  {t('compareFromTabs')}
                </span>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {openTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`compare-pick-tab-${tab.id}`}
                      onClick={() =>
                        openDocumentIntoSlot(activePickSlot, {
                          id: tab.id,
                          name: tab.name,
                          bytes: tab.bytes,
                        })
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-start flex items-center gap-2.5 text-xs font-bold transition-colors ${
                        isDark
                          ? 'border-white/10 bg-white/[0.04] hover:border-[#E52521]/60'
                          : 'border-slate-200 bg-slate-50 hover:border-[#E52521]/60'
                      }`}
                    >
                      <FileText className="w-4 h-4 text-[#E52521] shrink-0" />
                      <span className="truncate flex-1">
                        <bdi>{tab.name}</bdi>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* IndexedDB File Vault */}
            <div className="space-y-2">
              <span className="text-[11px] font-extrabold opacity-60">
                {t('compareFromVault')}
              </span>
              {vaultFiles.length === 0 ? (
                <p className="text-xs opacity-60 py-2">{t('compareNoVaultFiles')}</p>
              ) : (
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {vaultFiles.map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      data-testid={`compare-pick-vault-${file.id}`}
                      onClick={() => handleSelectVaultFile(activePickSlot, file)}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-start flex items-center justify-between gap-2 text-xs font-bold transition-colors ${
                        isDark
                          ? 'border-white/10 bg-white/[0.04] hover:border-[#E52521]/60'
                          : 'border-slate-200 bg-slate-50 hover:border-[#E52521]/60'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-[#E52521] shrink-0" />
                        <span className="truncate">
                          <bdi>{file.name}</bdi>
                        </span>
                      </span>
                      <span dir="ltr" className="text-[10px] font-mono opacity-60 shrink-0">
                        {file.pageCount || 1}p
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ADAPTIVE DUAL-PANE VIEWPORT (Desktop & Landscape Mobile: Side-by-Side w/ Draggable Divider | Portrait Mobile: Top/Bottom + Full Flip) */
        <div
          ref={containerRef}
          data-compare-layout={isDesktopSplit ? 'side-by-side' : 'stacked'}
          className={`flex-1 min-h-0 flex ${
            isDesktopSplit ? 'flex-row' : 'flex-col'
          } overflow-hidden relative`}
        >
          {/* PANE A */}
          <div
            style={{
              flexBasis: isDesktopSplit ? `${splitPercent}%` : undefined,
            }}
            className={`min-w-0 min-h-0 flex flex-col ${
              !isDesktopSplit && mobileViewMode === 'full-b'
                ? 'hidden'
                : isDesktopSplit
                  ? 'flex-none'
                  : 'flex-1'
            }`}
          >
            <ComparePane
              paneId="a"
              label="A"
              docState={docA}
              pageNumber={pageA}
              zoom={zoomA}
              isDark={isDark}
              onPrevPage={() => stepPageA(-1)}
              onNextPage={() => stepPageA(1)}
              onZoomIn={() => setZoomA((z) => Math.min(2.5, Number((z + 0.2).toFixed(2))))}
              onZoomOut={() => setZoomA((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
              onScrollRatio={(ratio) => {
                if (syncScroll) setScrollRatioFromA(ratio);
              }}
              externalScrollRatio={syncScroll ? scrollRatioFromB : null}
              t={t}
            />
          </div>

          {/* CENTER DIVIDER (Draggable in Side-by-Side; Thin Hairline in Portrait Split) */}
          <div
            role="separator"
            aria-orientation={isDesktopSplit ? 'vertical' : 'horizontal'}
            onPointerDown={() => {
              draggingDividerRef.current = true;
            }}
            className={`flex-none ${
              isDesktopSplit
                ? 'w-2 cursor-col-resize'
                : mobileViewMode === 'split'
                  ? 'h-1.5 cursor-row-resize'
                  : 'hidden'
            } ${
              isDark ? 'bg-white/10 hover:bg-[#E52521]/60' : 'bg-slate-300 hover:bg-[#E52521]/60'
            } transition-colors flex items-center justify-center`}
          >
            {isDesktopSplit && <span className="w-0.5 h-8 rounded-full bg-white/40" />}
          </div>

          {/* PANE B */}
          <div
            style={{
              flexBasis: isDesktopSplit ? `${100 - splitPercent}%` : undefined,
            }}
            className={`min-w-0 min-h-0 flex flex-col ${
              !isDesktopSplit && mobileViewMode === 'full-a'
                ? 'hidden'
                : isDesktopSplit
                  ? 'flex-none'
                  : 'flex-1'
            }`}
          >
            <ComparePane
              paneId="b"
              label="B"
              docState={docB}
              pageNumber={pageB}
              zoom={zoomB}
              isDark={isDark}
              onPrevPage={() => stepPageB(-1)}
              onNextPage={() => stepPageB(1)}
              onZoomIn={() => setZoomB((z) => Math.min(2.5, Number((z + 0.2).toFixed(2))))}
              onZoomOut={() => setZoomB((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
              onScrollRatio={(ratio) => {
                if (syncScroll) setScrollRatioFromB(ratio);
              }}
              externalScrollRatio={syncScroll ? scrollRatioFromA : null}
              onPickAnother={() => setPickingSlot('B')}
              t={t}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default DualPaneCompareView;
