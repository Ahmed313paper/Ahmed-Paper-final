import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Trash2, StickyNote, X } from 'lucide-react';
import { normalizeSearchString } from '../../utils/fileVault.js';
import { findExactMatchRanges } from '../../utils/annotationEngine.js';
import {
  PDF_ZOOM_MODES,
  READER_PAGE_RENDER_DEBOUNCE_MS,
  computeHighDpiRenderScale,
  computeSafeCanvasBudget,
  computeXodoTileCrop,
  getAdaptiveDevicePixelRatio,
  isMobileViewport,
} from '../../utils/readerViewportEngine.js';
import { sanitizeTextInput } from '../../utils/fileSecurityValidator.js';
import {
  computeVisualAutoCropLayout,
  detectCanvasWhiteMargins,
} from '../../utils/marginAutoCropEngine.js';
import { useI18n } from '../../utils/i18n.js';
import { isNativeAndroid, renderPdfPageNative } from '../../utils/ahmedPaperNative.ts';
import AnnotationOverlay from './AnnotationOverlay.jsx';

const TONE_CLASS = {
  normal: 'reader-tone-original',
  original: 'reader-tone-original',
  'smart-dark': 'reader-tone-smart-dark',
  sepia: 'reader-tone-sepia',
  dim: 'reader-tone-dim',
  'oled-dark': 'reader-tone-smart-dark',
};

function multiplyPdfTransform(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

let sharedMeasureCtx = null;
function getTextMeasureContext() {
  if (sharedMeasureCtx) return sharedMeasureCtx;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  sharedMeasureCtx = c.getContext('2d');
  return sharedMeasureCtx;
}

const ReaderPageCanvas = React.memo(function ReaderPageCanvas({
  pdfDoc,
  docKey = '',
  nativePath = null,
  pageCache = null,
  renderQueue = null,
  pageNumber,
  targetWidth,
  baseTargetWidth = 0,
  defaultAspectRatio = 1.414,
  defaultBaseWidth = 595,
  zoomScale = 1,
  rotation = 0,
  paperTone = 'original',
  autoCropMargins = false,
  shouldRender = false,
  shouldPrefetchPreview = false,
  annotations = [],
  editMode = false,
  activeTool = 'select',
  penMode = 'pen',
  activeColor = '#E11D48',
  strokeWidth = 0.004,
  opacity = 0.95,
  textStyle,
  shapeStyle,
  angleSnap = false,
  snapEnabled = true,
  palmRejectionEnabled = false,
  renderEpoch = 0,
  customFonts = [],
  autoEditTextId = null,
  selectedId = null,
  searchQuery = '',
  isActiveSearchPage = false,
  onPageMeasured,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onDuplicateAnnotation,
  onCopyAnnotation,
  onReorderLayer,
  onToggleLock,
  onFlattenAnnotation,
  onPageContextMenu,
  onConsumedAutoEdit,
  zoomMode = PDF_ZOOM_MODES.XODO_SMOOTH,
  tileRenderSpec = null,
  registerPageRef,
  registerRenderCancel,
  registerTileCancel,
}) {
  const { lang, t } = useI18n();
  const wrapperRef = useRef(null);
  const surfaceRef = useRef(null);
  const canvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const cachedTextRef = useRef({ pdfDoc: null, pageNumber: 0, textContent: null, baseWidth: 0, effectiveRotation: 0 });
  const longPressTimerRef = useRef(null);
  const longPressOriginRef = useRef(null);
  const lockMenuUntilReleaseRef = useRef(false);

  const stableBaseWidth = Math.max(
    1,
    Math.round(baseTargetWidth > 0 ? baseTargetWidth : targetWidth / Math.max(0.1, zoomScale || 1))
  );

  // Unified crisp single-texture width (~85KB WebP, <3MB for 30-page LRU, sharp at both 100% and 220% zoom)
  const unifiedTextureWidth = Math.max(
    480,
    Math.min(
      Math.round(
        stableBaseWidth *
          Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5, 2.0) *
          1.35
      ),
      1500
    )
  );

  const pageCacheKey = `${docKey || nativePath || 'pdf'}::p${pageNumber}::r${rotation}`;
  const [nativeFailed, setNativeFailed] = useState(false);
  const useNativeEngine = Boolean(isNativeAndroid() && nativePath && rotation === 0 && !nativeFailed);

  const [previewUrl, setPreviewUrl] = useState(() => pageCache?.getPreview(pageCacheKey)?.url || null);
  const [lruFullUrl, setLruFullUrl] = useState(() => pageCache?.getFull(pageCacheKey)?.url || null);

  // Sync instant 0ms LRU snapshots whenever document/page/rotation key changes
  useEffect(() => {
    setNativeFailed(false);
    setPreviewUrl(pageCache?.getPreview(pageCacheKey)?.url || null);
    setLruFullUrl(pageCache?.getFull(pageCacheKey)?.url || null);
  }, [pageCacheKey, pageCache]);

  const [pageMetrics, setPageMetrics] = useState(() => ({
    aspectRatio: Math.max(0.2, Number(defaultAspectRatio) || 1.414),
    baseWidth: Math.max(1, Number(defaultBaseWidth) || 595),
  }));
  const [textItems, setTextItems] = useState([]);
  const [rendered, setRendered] = useState(() => Boolean(pageCache?.getFull(pageCacheKey)?.url));
  const [renderSeq, setRenderSeq] = useState(0);
  const [cropInsets, setCropInsets] = useState(null);
  const [activeNoteHighlight, setActiveNoteHighlight] = useState(null);
  const [isDraggingOverlayObject, setIsDraggingOverlayObject] = useState(false);

  const dimensions = useMemo(() => {
    const width = Math.max(1, targetWidth);
    const height = Math.max(1, Math.round(width * pageMetrics.aspectRatio));
    const scaleFactor = Math.max(0.1, width / Math.max(1, pageMetrics.baseWidth));
    return { width, height, scaleFactor };
  }, [targetWidth, pageMetrics.aspectRatio, pageMetrics.baseWidth]);

  useEffect(() => {
    if (rendered) return;
    setPageMetrics((prev) => {
      const nextAspect = Math.max(0.2, Number(defaultAspectRatio) || 1.414);
      const nextBase = Math.max(1, Number(defaultBaseWidth) || 595);
      if (Math.abs(prev.aspectRatio - nextAspect) < 0.001 && Math.abs(prev.baseWidth - nextBase) < 1) {
        return prev;
      }
      return { aspectRatio: nextAspect, baseWidth: nextBase };
    });
  }, [defaultAspectRatio, defaultBaseWidth, rendered]);

  useEffect(() => {
    onPageMeasured?.(pageNumber, dimensions.width, dimensions.height);
  }, [pageNumber, dimensions.width, dimensions.height, onPageMeasured]);

  useEffect(() => {
    registerPageRef?.(pageNumber, wrapperRef.current);
    return () => registerPageRef?.(pageNumber, null);
  }, [pageNumber, registerPageRef]);

  // Close Reading-Mode markup note popover if switching into Edit Mode
  useEffect(() => {
    if (editMode) setActiveNoteHighlight(null);
  }, [editMode]);

  // Release off-screen PDF.js canvas backing store cleanly (LRU snapshots stay alive in 30-page cache)
  const releaseCanvasMemory = () => {
    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore
      }
      renderTaskRef.current = null;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  useEffect(() => {
    return () => {
      releaseCanvasMemory();
    };
  }, []);

  const renderedRef = useRef(false);
  renderedRef.current = rendered;

  // LAYER 0 (Native Android C++ PDFium): Instant 220px GPU-predecoded Preview Underlay (zero gray boxes)
  useEffect(() => {
    if (!useNativeEngine || (!shouldPrefetchPreview && !shouldRender)) return undefined;
    const cachedPrev = pageCache?.getPreview(pageCacheKey);
    if (cachedPrev?.url) {
      setPreviewUrl((curr) => (curr === cachedPrev.url ? curr : cachedPrev.url));
      return undefined;
    }

    let cancelled = false;
    const runPreview = async () => {
      const res = await renderPdfPageNative({
        path: nativePath,
        pageIndex: pageNumber - 1,
        width: 220,
        quality: 60,
      });
      if (cancelled || !res?.pageUrl) return;
      try {
        const pre = new Image();
        pre.src = res.pageUrl;
        if (typeof pre.decode === 'function') await pre.decode();
      } catch {
        // ignore decode warning
      }
      if (cancelled) return;
      pageCache?.setPreview(pageCacheKey, { url: res.pageUrl, isObjectUrl: false });
      setPreviewUrl(res.pageUrl);
    };

    if (renderQueue) {
      renderQueue.enqueue({
        key: `${pageCacheKey}::preview`,
        pageNumber,
        tier: 'preview',
        run: runPreview,
      });
    } else {
      runPreview();
    }

    return () => {
      cancelled = true;
    };
  }, [useNativeEngine, nativePath, pageNumber, pageCacheKey, pageCache, renderQueue, shouldPrefetchPreview, shouldRender]);

  // SINGLE UNIFIED TEXTURE (Native Android C++ PDFium): 30-Page LRU Cached WebP (sharp at 100% & 220%, zero zoom swaps!)
  useEffect(() => {
    if (!useNativeEngine || !shouldRender) return undefined;
    const cachedFull = pageCache?.getFull(pageCacheKey);
    if (cachedFull?.url) {
      setLruFullUrl((curr) => (curr === cachedFull.url ? curr : cachedFull.url));
      setRendered(true);
      return undefined;
    }

    let cancelled = false;

    const runBase = async () => {
      const res = await renderPdfPageNative({
        path: nativePath,
        pageIndex: pageNumber - 1,
        width: unifiedTextureWidth,
        quality: 85,
      });
      if (cancelled) return;
      if (!res?.pageUrl) {
        setNativeFailed(true);
        return;
      }
      // GPU texture pre-decode off-screen before swapping into visible <img> (eliminates gray flashes)
      try {
        const pre = new Image();
        pre.src = res.pageUrl;
        if (typeof pre.decode === 'function') {
          await pre.decode();
        }
      } catch {
        // ignore decode warning
      }
      if (cancelled) return;
      if (res.width > 0 && res.height > 0) {
        const nextAspect = Math.max(0.2, res.height / res.width);
        setPageMetrics((prev) =>
          Math.abs(prev.aspectRatio - nextAspect) < 0.002 ? prev : { ...prev, aspectRatio: nextAspect }
        );
      }
      pageCache?.setFull(pageCacheKey, {
        url: res.pageUrl,
        width: unifiedTextureWidth,
        isObjectUrl: false,
      });
      setLruFullUrl(res.pageUrl);
      setRendered(true);
      setRenderSeq((s) => s + 1);
    };

    if (renderQueue) {
      renderQueue.enqueue({
        key: `${pageCacheKey}::base::${unifiedTextureWidth}`,
        pageNumber,
        tier: 'base',
        run: runBase,
      });
    } else {
      runBase();
    }

    return () => {
      cancelled = true;
    };
  }, [useNativeEngine, nativePath, pageNumber, unifiedTextureWidth, pageCacheKey, pageCache, renderQueue, shouldRender, renderEpoch]);

  // Native Android Selectable Text Layer & Search Extraction (lightweight, zero canvas pixel rendering)
  useEffect(() => {
    if (!useNativeEngine || !pdfDoc || !shouldRender) return undefined;
    let cancelled = false;
    const extractNativeText = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const effectiveRotation = (((page.rotate || 0) + (rotation || 0)) % 360 + 360) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
        const nextBaseWidth = Math.max(1, baseViewport.width);
        const nextAspect = Math.max(0.2, baseViewport.height / nextBaseWidth);
        setPageMetrics((prev) =>
          Math.abs(prev.aspectRatio - nextAspect) < 0.0005 && Math.abs(prev.baseWidth - nextBaseWidth) < 0.5
            ? prev
            : { aspectRatio: nextAspect, baseWidth: nextBaseWidth }
        );
        const baseDisplayScale = Math.max(0.25, stableBaseWidth / nextBaseWidth);
        const displayViewport = page.getViewport({ scale: baseDisplayScale, rotation: effectiveRotation });

        let textContent = null;
        if (
          cachedTextRef.current.pdfDoc === pdfDoc &&
          cachedTextRef.current.pageNumber === pageNumber &&
          cachedTextRef.current.textContent
        ) {
          textContent = cachedTextRef.current.textContent;
        } else {
          textContent = await page.getTextContent({ includeMarkedContent: false });
          if (cancelled) return;
          cachedTextRef.current = { pdfDoc, pageNumber, textContent, baseWidth: nextBaseWidth, effectiveRotation };
        }

        const styles = textContent?.styles || {};
        const measureCtx = getTextMeasureContext();
        const mapped = [];
        const items = Array.isArray(textContent?.items) ? textContent.items : [];
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
          const tx = multiplyPdfTransform(displayViewport.transform, item.transform);
          const fontHeight = Math.max(6, Math.hypot(tx[2], tx[3]));
          const styleObj = styles[item.fontName] || {};
          const fontFamily = styleObj.fontFamily || 'sans-serif';
          const ascentRatio = Number.isFinite(styleObj.ascent) ? styleObj.ascent : 0.85;
          const left = tx[4];
          const top = tx[5] - fontHeight * ascentRatio;
          const targetBoxWidth = item.width > 0 ? item.width * baseDisplayScale : 0;
          const angle = Math.atan2(tx[1], tx[0]);
          let scaleX = 1;
          if (measureCtx && targetBoxWidth > 0 && item.str.length > 0) {
            measureCtx.font = `${fontHeight}px ${fontFamily}`;
            const measured = measureCtx.measureText(item.str).width;
            if (measured > 0.5) scaleX = Math.max(0.55, Math.min(1.85, targetBoxWidth / measured));
          }
          const safeStr = sanitizeTextInput(item.str, { maxLength: 2000, stripBidi: false });
          mapped.push({
            id: `${pageNumber}-${i}`,
            str: safeStr,
            norm: normalizeSearchString(safeStr),
            left,
            top,
            fontSize: fontHeight,
            fontFamily,
            scaleX,
            angle,
            dir: item.dir || 'ltr',
          });
        }
        if (!cancelled) setTextItems(mapped);
      } catch {
        // non-fatal text extraction skip
      }
    };
    const timer = window.setTimeout(extractNativeText, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [useNativeEngine, pdfDoc, pageNumber, stableBaseWidth, rotation, shouldRender]);

  // SINGLE UNIFIED TEXTURE (Web / iOS / PDF.js Fallback) — Rendered ONCE at unified crisp resolution
  // Stored in 30-page WebP Blob LRU cache and NEVER re-rendered or resized during zoom!
  useEffect(() => {
    if (useNativeEngine) return undefined;
    if (!pdfDoc || !shouldRender) {
      releaseCanvasMemory();
      const hasCached = Boolean(pageCache?.getFull(pageCacheKey)?.url);
      setRendered(hasCached);
      setTextItems([]);
      return undefined;
    }
    let cancelled = false;
    let unregisterCancel = null;
    let offscreen = null;
    let debounceTimer = 0;

    const cancelCurrentTask = () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
    };
    unregisterCancel = registerRenderCancel?.(cancelCurrentTask) || null;

    const renderBaseLayer = async ({ dprOverride = null, extractText = true } = {}) => {
      try {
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

        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const effectiveRotation = (((page.rotate || 0) + (rotation || 0)) % 360 + 360) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
        const nextBaseWidth = Math.max(1, baseViewport.width);
        const nextAspect = Math.max(0.2, baseViewport.height / nextBaseWidth);

        setPageMetrics((prev) =>
          Math.abs(prev.aspectRatio - nextAspect) < 0.0005 &&
          Math.abs(prev.baseWidth - nextBaseWidth) < 0.5
            ? prev
            : { aspectRatio: nextAspect, baseWidth: nextBaseWidth }
        );

        const baseDisplayScale = Math.max(0.25, stableBaseWidth / nextBaseWidth);
        const displayViewport = page.getViewport({ scale: baseDisplayScale, rotation: effectiveRotation });

        const visibleCanvas = canvasRef.current;
        if (!visibleCanvas || cancelled) return;

        const mobile = isMobileViewport();
        // Unified single-texture pixel target (<= 1500px wide): sharp at both 100% and 220% zoom, zero re-render on zoom
        const targetPixelW = dprOverride !== null
          ? Math.max(360, Math.round(stableBaseWidth * dprOverride))
          : unifiedTextureWidth;
        const desiredScale = Math.max(0.25, targetPixelW / nextBaseWidth);
        const maxEdge = mobile ? 2400 : 3200;
        const maxArea = mobile ? 4_200_000 : 8_000_000;
        let renderScale = Math.max(0.1, desiredScale);
        const maxEdgeScale = maxEdge / Math.max(baseViewport.width, baseViewport.height);
        if (renderScale > maxEdgeScale) renderScale = maxEdgeScale;
        const areaAtScale = baseViewport.width * renderScale * (baseViewport.height * renderScale);
        if (areaAtScale > maxArea) renderScale *= Math.sqrt(maxArea / areaAtScale);
        const pixelWidth = Math.max(1, Math.floor(baseViewport.width * renderScale));
        const pixelHeight = Math.max(1, Math.floor(baseViewport.height * renderScale));
        const renderViewport = page.getViewport({ scale: renderScale, rotation: effectiveRotation });

        offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.min(pixelWidth, Math.round(renderViewport.width)));
        offscreen.height = Math.max(1, Math.min(pixelHeight, Math.round(renderViewport.height)));

        const offCtx = offscreen.getContext('2d', { alpha: false, willReadFrequently: true });
        if (!offCtx) return;
        offCtx.direction = 'ltr';
        offCtx.fillStyle = '#FFFFFF';
        offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

        const task = page.render({ canvasContext: offCtx, viewport: renderViewport });
        renderTaskRef.current = task;
        await task.promise;
        if (renderTaskRef.current === task) {
          renderTaskRef.current = null;
        }
        if (cancelled) return;

        const targetVisible = canvasRef.current;
        if (targetVisible) {
          targetVisible.width = offscreen.width;
          targetVisible.height = offscreen.height;
          const visibleCtx = targetVisible.getContext('2d', { alpha: false });
          if (visibleCtx) {
            visibleCtx.drawImage(offscreen, 0, 0);
          }
          // Save WebP Blob URL into 30-page LRU cache and pre-decode off-screen for 0ms repeat scrolling
          if (extractText && pageCache && typeof targetVisible.toBlob === 'function') {
            try {
              targetVisible.toBlob(
                async (blob) => {
                  if (!blob || cancelled) return;
                  const objUrl = URL.createObjectURL(blob);
                  try {
                    const pre = new Image();
                    pre.src = objUrl;
                    if (typeof pre.decode === 'function') await pre.decode();
                  } catch {
                    // ignore
                  }
                  if (cancelled) {
                    URL.revokeObjectURL(objUrl);
                    return;
                  }
                  pageCache.setFull(pageCacheKey, {
                    url: objUrl,
                    width: targetVisible.width,
                    isObjectUrl: true,
                  });
                  setLruFullUrl(objUrl);
                  if (!pageCache.getPreview(pageCacheKey)?.url) {
                    pageCache.setPreview(pageCacheKey, { url: objUrl, isObjectUrl: false });
                    setPreviewUrl(objUrl);
                  }
                },
                'image/webp',
                0.84
              );
            } catch {
              // ignore toBlob errors on restricted canvases
            }
          }
        }
        offscreen.width = 0;
        offscreen.height = 0;
        offscreen = null;

        setRendered(true);
        setRenderSeq((s) => s + 1);

        if (!extractText) return;

        let textContent = null;
        if (
          cachedTextRef.current.pdfDoc === pdfDoc &&
          cachedTextRef.current.pageNumber === pageNumber &&
          cachedTextRef.current.textContent
        ) {
          textContent = cachedTextRef.current.textContent;
        } else {
          textContent = await page.getTextContent({ includeMarkedContent: false });
          if (cancelled) return;
          cachedTextRef.current = {
            pdfDoc,
            pageNumber,
            textContent,
            baseWidth: nextBaseWidth,
            effectiveRotation,
          };
        }

        const styles = textContent?.styles || {};
        const measureCtx = getTextMeasureContext();
        const mapped = [];
        const items = Array.isArray(textContent?.items) ? textContent.items : [];

        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (!item || typeof item.str !== 'string' || !item.str.trim()) continue;
          const tx = multiplyPdfTransform(displayViewport.transform, item.transform);
          const fontHeight = Math.max(6, Math.hypot(tx[2], tx[3]));
          const styleObj = styles[item.fontName] || {};
          const fontFamily = styleObj.fontFamily || 'sans-serif';
          const ascentRatio = Number.isFinite(styleObj.ascent) ? styleObj.ascent : 0.85;
          const left = tx[4];
          const top = tx[5] - fontHeight * ascentRatio;
          const targetBoxWidth = item.width > 0 ? item.width * baseDisplayScale : 0;
          const angle = Math.atan2(tx[1], tx[0]);

          let scaleX = 1;
          if (measureCtx && targetBoxWidth > 0 && item.str.length > 0) {
            measureCtx.font = `${fontHeight}px ${fontFamily}`;
            const measured = measureCtx.measureText(item.str).width;
            if (measured > 0.5) {
              scaleX = Math.max(0.55, Math.min(1.85, targetBoxWidth / measured));
            }
          }

          const safeStr = sanitizeTextInput(item.str, { maxLength: 2000, stripBidi: false });
          mapped.push({
            id: `${pageNumber}-${i}`,
            str: safeStr,
            norm: normalizeSearchString(safeStr),
            left,
            top,
            fontSize: fontHeight,
            fontFamily,
            scaleX,
            angle,
            dir: item.dir || 'ltr',
          });
        }
        setTextItems(mapped);
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          // non-fatal page render interruption
        }
      } finally {
        if (offscreen) {
          offscreen.width = 0;
          offscreen.height = 0;
        }
      }
    };

    const SETTLE_BASE_MS = 60;
    const hasCachedImg = Boolean(pageCache?.getFull(pageCacheKey)?.url);

    if (!renderedRef.current && !hasCachedImg) {
      renderBaseLayer({ dprOverride: 1.0, extractText: false });
    }

    debounceTimer = window.setTimeout(() => {
      debounceTimer = 0;
      if (!cancelled) {
        renderBaseLayer({ dprOverride: null, extractText: true });
      }
    }, SETTLE_BASE_MS);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      cancelCurrentTask();
      unregisterCancel?.();
    };
  }, [useNativeEngine, pdfDoc, pageNumber, stableBaseWidth, unifiedTextureWidth, rotation, shouldRender, renderEpoch, registerRenderCancel, pageCache, pageCacheKey]);

  // Non-destructive visual Auto-Crop White Margins detection after canvas render
  useEffect(() => {
    if (!autoCropMargins || !rendered || !canvasRef.current) {
      setCropInsets(null);
      return;
    }
    const detected = detectCanvasWhiteMargins(canvasRef.current);
    const hasMargins = Boolean(detected?.hasSignificantMargins || detected?.hasMargins);
    setCropInsets(hasMargins ? detected : null);
  }, [autoCropMargins, rendered, renderSeq, rotation, renderEpoch, pageNumber, zoomScale]);

  const cropLayout = useMemo(() => {
    if (!autoCropMargins || !cropInsets) {
      return {
        active: false,
        viewportWidth: dimensions.width,
        viewportHeight: dimensions.height,
        scale: 1,
        translateX: 0,
        translateY: 0,
      };
    }
    return computeVisualAutoCropLayout(cropInsets, dimensions.width, dimensions.height);
  }, [autoCropMargins, cropInsets, dimensions.width, dimensions.height]);

  const normalizedQuery = useMemo(() => normalizeSearchString(searchQuery), [searchQuery]);
  const isOledTone = paperTone === 'smart-dark' || paperTone === 'oled-dark';
  const textLayerInteractive = !editMode || activeTool === 'markup';

  const clearPageLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => clearPageLongPress, []);

  const isEmptyPageAreaTarget = (target) => {
    if (!target || typeof target.closest !== 'function') return true;
    // Preserve normal text selection on PDF text spans and interactive UI controls
    if (target.closest('.reader-text-layer span')) return false;
    if (target.closest('[data-reader-floating-ui="true"]')) return false;
    if (target.closest('[data-reader-highlight="true"]')) return false;
    if (target.closest('button, input, textarea, select')) return false;
    return true;
  };

  const emitContextMenuAtPoint = (clientX, clientY) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const nx = Math.max(0.03, Math.min(0.97, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.03, Math.min(0.97, (clientY - rect.top) / rect.height));
    try {
      navigator.vibrate?.(12);
    } catch {
      // ignore
    }
    onPageContextMenu?.({
      pageNumber,
      nx,
      ny,
      clientX,
      clientY,
    });
  };

  const handlePagePointerDown = (e) => {
    // Only trigger touch/mouse long-press on empty page areas (not during drawing/erasing)
    if (e.button && e.button !== 0) return;
    if (editMode && (activeTool === 'pen' || activeTool === 'eraser' || activeTool === 'shape')) {
      return;
    }
    if (!isEmptyPageAreaTarget(e.target)) return;
    clearPageLongPress();
    const startX = e.clientX;
    const startY = e.clientY;
    longPressOriginRef.current = { x: startX, y: startY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      lockMenuUntilReleaseRef.current = true;
      emitContextMenuAtPoint(startX, startY);
    }, 400);
  };

  const handlePagePointerMove = (e) => {
    if (lockMenuUntilReleaseRef.current) return;
    if (!longPressOriginRef.current || !longPressTimerRef.current) return;
    if (Math.hypot(e.clientX - longPressOriginRef.current.x, e.clientY - longPressOriginRef.current.y) > 18) {
      clearPageLongPress();
    }
  };

  const handlePagePointerUp = (e) => {
    clearPageLongPress();
    if (lockMenuUntilReleaseRef.current) {
      window.setTimeout(() => {
        lockMenuUntilReleaseRef.current = false;
      }, 150);
    }
  };

  const handlePageContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (lockMenuUntilReleaseRef.current) return;
    if (!isEmptyPageAreaTarget(e.target)) return;
    clearPageLongPress();
    lockMenuUntilReleaseRef.current = true;
    emitContextMenuAtPoint(e.clientX, e.clientY);
  };

  return (
    <div
      ref={wrapperRef}
      data-reader-page={pageNumber}
      data-page-number={pageNumber}
      data-page-rendered={rendered ? 'true' : 'false'}
      data-auto-cropped={cropLayout.active ? 'true' : 'false'}
      onPointerDown={handlePagePointerDown}
      onPointerMove={handlePagePointerMove}
      onPointerUp={handlePagePointerUp}
      onPointerCancel={handlePagePointerUp}
      onContextMenu={handlePageContextMenu}
      style={{
        width: `${cropLayout.viewportWidth}px`,
        height: `${cropLayout.viewportHeight}px`,
        userSelect: 'none',
        WebkitTouchCallout: 'none',
        overflow: isDraggingOverlayObject ? 'visible' : undefined,
        zIndex: isDraggingOverlayObject ? 60 : undefined,
      }}
      className={`relative mx-auto shrink-0 rounded-[4px] select-none transition-shadow duration-200 ${
        cropLayout.active && !isDraggingOverlayObject ? 'overflow-hidden' : ''
      } ${
        isOledTone
          ? 'bg-[#0F0F12] shadow-[0_14px_48px_rgba(0,0,0,0.85)] ring-1 ring-white/10'
          : 'bg-white shadow-[0_14px_44px_rgba(0,0,0,0.45)]'
      }`}
    >
      {/* Inner Coordinate Plane (scales & translates cleanly together when Auto-Crop is active) */}
      <div
        style={{
          width: `${dimensions.width}px`,
          height: `${dimensions.height}px`,
          transform: cropLayout.active
            ? `translate3d(${cropLayout.translateX}px, ${cropLayout.translateY}px, 0) scale(${cropLayout.scale})`
            : undefined,
          transformOrigin: '0 0',
        }}
        className="relative transition-transform duration-200"
      >
      {/* Clipped Page Surface (Layer 0 Instant Preview + Single Unified Crisp Texture + Selectable Text) */}
      <div ref={surfaceRef} dir="ltr" className="absolute inset-0 rounded-[4px] overflow-hidden bg-white">
        {/* Layer 0: Instant 220px GPU-predecoded Preview Underlay (prevents blank gray boxes during rapid scrubbing) */}
        {previewUrl && (
          <img
            src={previewUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 0 }}
            className={`pointer-events-none select-none ${TONE_CLASS[paperTone] || TONE_CLASS.original}`}
          />
        )}

        {/* Single Unified Crisp Page Texture (30-Page LRU cached; NEVER swapped or resized during zoom!) */}
        {lruFullUrl && (
          <img
            src={lruFullUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            data-testid={`reader-base-lru-${pageNumber}`}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 2 }}
            className={`pointer-events-none select-none ${TONE_CLASS[paperTone] || TONE_CLASS.original}`}
          />
        )}

        {/* PDF.js Fallback Unified Canvas (Web / iOS / Password PDF — permanently mounted, never resized during zoom) */}
        {!useNativeEngine && (
          <canvas
            ref={canvasRef}
            dir="ltr"
            style={{
              position: 'relative',
              zIndex: 3,
              width: '100%',
              height: '100%',
              backgroundColor: lruFullUrl || previewUrl ? 'transparent' : '#FFFFFF',
            }}
            className={`block w-full h-full pointer-events-none ${TONE_CLASS[paperTone] || TONE_CLASS.original}`}
          />
        )}

        {!rendered && !previewUrl && !lruFullUrl && (
          <div className="absolute inset-0 z-[4] flex items-center justify-center bg-[#121214]/90 text-white/40 text-xs font-mono">
            {pageNumber}
          </div>
        )}

        {/* Selectable PDF Text Layer scaled smoothly from 1.0x base metrics with zero worker re-fetch */}
        {shouldRender && textItems.length > 0 && (
          <div
            className={`reader-text-layer absolute top-0 left-0 z-20 overflow-hidden ${
              textLayerInteractive ? '' : 'pointer-events-none select-none'
            }`}
            data-reader-text-layer={pageNumber}
            style={{
              '--scale-factor': String(dimensions.scaleFactor),
              '--total-scale-factor': String(dimensions.scaleFactor),
              width: `${stableBaseWidth}px`,
              height: `${Math.max(1, Math.round(stableBaseWidth * pageMetrics.aspectRatio))}px`,
              transformOrigin: '0 0',
              transform:
                Math.abs(dimensions.width / stableBaseWidth - 1) > 0.002
                  ? `scale(${(dimensions.width / stableBaseWidth).toFixed(5)})`
                  : undefined,
            }}
          >
            {textItems.map((item) => {
              const hasSearchMatch = normalizedQuery.length >= 1 && item.norm.includes(normalizedQuery);
              const matchRanges = hasSearchMatch
                ? findExactMatchRanges(item.str, normalizedQuery)
                : [];
              const transforms = [];
              if (item.angle) transforms.push(`rotate(${item.angle}rad)`);
              if (Math.abs(item.scaleX - 1) > 0.005) {
                transforms.push(`scaleX(${item.scaleX.toFixed(4)})`);
              }

              let content = item.str;
              if (matchRanges.length > 0) {
                const pieces = [];
                let cursor = 0;
                for (let rIdx = 0; rIdx < matchRanges.length; rIdx += 1) {
                  const { start, end } = matchRanges[rIdx];
                  if (start > cursor) {
                    pieces.push(item.str.slice(cursor, start));
                  }
                  pieces.push(
                    <mark
                      key={`${item.id}-m-${rIdx}`}
                      data-search-match="true"
                      className={
                        isActiveSearchPage
                          ? 'bg-[#E52521]/55 text-transparent ring-1 ring-[#E52521] rounded-[2px] px-[0.5px]'
                          : 'bg-[#FACC15]/45 text-transparent rounded-[2px] px-[0.5px]'
                      }
                    >
                      {item.str.slice(start, end)}
                    </mark>
                  );
                  cursor = end;
                }
                if (cursor < item.str.length) {
                  pieces.push(item.str.slice(cursor));
                }
                content = pieces;
              }

              return (
                <span
                  key={item.id}
                  dir={item.dir === 'rtl' ? 'rtl' : 'ltr'}
                  style={{
                    position: 'absolute',
                    left: `${item.left}px`,
                    top: `${item.top}px`,
                    fontSize: `${item.fontSize}px`,
                    fontFamily: item.fontFamily,
                    lineHeight: 1,
                    transform: transforms.length > 0 ? transforms.join(' ') : undefined,
                    transformOrigin: '0% 0%',
                    whiteSpace: 'pre',
                  }}
                >
                  {content}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* V2.7/V2.9 Zoom-Safe Normalized Annotation Overlay (virtualized offscreen unless page has annotations) */}
      {(shouldRender || annotations.length > 0) && (
        <AnnotationOverlay
          pageNumber={pageNumber}
          width={dimensions.width}
          height={dimensions.height}
          isOledTone={isOledTone}
          editMode={editMode}
          activeTool={activeTool}
          penMode={penMode}
          activeColor={activeColor}
          strokeWidth={strokeWidth}
          opacity={opacity}
          textStyle={textStyle}
          shapeStyle={shapeStyle}
          angleSnap={angleSnap}
          snapEnabled={snapEnabled}
          palmRejectionEnabled={palmRejectionEnabled}
          customFonts={customFonts}
          autoEditTextId={autoEditTextId}
          annotations={annotations}
          selectedId={selectedId}
          onSelectAnnotation={onSelectAnnotation}
          onAddAnnotation={onAddAnnotation}
          onUpdateAnnotation={onUpdateAnnotation}
          onDeleteAnnotation={onDeleteAnnotation}
          onDuplicateAnnotation={onDuplicateAnnotation}
          onCopyAnnotation={onCopyAnnotation}
          onReorderLayer={onReorderLayer}
          onToggleLock={onToggleLock}
          onFlattenAnnotation={onFlattenAnnotation}
          onConsumedAutoEdit={onConsumedAutoEdit}
          onDraggingStateChange={setIsDraggingOverlayObject}
          onInspectMarkupNote={(mk) =>
            setActiveNoteHighlight((curr) => (curr?.id === mk.id ? null : mk))
          }
        />
      )}
      </div>

      {/* Reading-Mode Markup Note Popover */}
      {!editMode && activeNoteHighlight && (
        <div
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          data-reader-floating-ui="true"
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-3 inset-x-3 z-40 rounded-xl bg-[#141416]/95 border border-white/15 p-3 text-white shadow-2xl backdrop-blur-xl flex items-start justify-between gap-2.5"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-white/70">
              <StickyNote className="w-3.5 h-3.5 text-[#E52521]" />
              <span>{t('readerNoteSaved')}</span>
            </div>
            {activeNoteHighlight.note && (
              <p className="text-xs font-medium text-white leading-relaxed">{activeNoteHighlight.note}</p>
            )}
            {activeNoteHighlight.text && (
              <p className="text-[11px] text-white/55 line-clamp-2 italic">“{activeNoteHighlight.text}”</p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onDeleteAnnotation?.(activeNoteHighlight.id);
                setActiveNoteHighlight(null);
              }}
              aria-label={t('readerDeleteHighlight')}
              className="w-8 h-8 rounded-lg bg-[#E52521]/20 text-[#F87171] hover:bg-[#E52521] hover:text-white flex items-center justify-center transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setActiveNoteHighlight(null)}
              aria-label={t('close')}
              className="w-8 h-8 rounded-lg text-white/60 hover:bg-white/10 flex items-center justify-center"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

export default ReaderPageCanvas;
