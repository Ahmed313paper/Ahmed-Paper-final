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
  const hiResCanvasRef = useRef(null);
  const renderTaskRef = useRef(null);
  const hiResTaskRef = useRef(null);
  const cachedTextRef = useRef({ pdfDoc: null, pageNumber: 0, textContent: null, baseWidth: 0, effectiveRotation: 0 });
  const longPressTimerRef = useRef(null);
  const longPressOriginRef = useRef(null);
  const lockMenuUntilReleaseRef = useRef(false);

  const stableBaseWidth = Math.max(
    1,
    Math.round(baseTargetWidth > 0 ? baseTargetWidth : targetWidth / Math.max(0.1, zoomScale || 1))
  );

  const pageCacheKey = `${docKey || nativePath || 'pdf'}::p${pageNumber}::r${rotation}`;
  const [nativeFailed, setNativeFailed] = useState(false);
  const useNativeEngine = Boolean(isNativeAndroid() && nativePath && rotation === 0 && !nativeFailed);

  const [previewUrl, setPreviewUrl] = useState(() => pageCache?.getPreview(pageCacheKey)?.url || null);
  const [lruFullUrl, setLruFullUrl] = useState(() => pageCache?.getFull(pageCacheKey)?.url || null);
  const [nativeHiResUrl, setNativeHiResUrl] = useState(null);
  const [nativeHiResVisible, setNativeHiResVisible] = useState(false);
  const hiResTeardownTimerRef = useRef(null);
  const canvasHiResTeardownTimerRef = useRef(null);

  // Sync instant 0ms LRU snapshots whenever document/page/rotation key changes
  useEffect(() => {
    setNativeFailed(false);
    setNativeHiResUrl(null);
    setNativeHiResVisible(false);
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

  // V3.0 Part 3B — Aggressive off-screen & unmount Canvas RAM/GPU backing-store release
  const releaseCanvasMemory = () => {
    if (renderTaskRef.current) {
      try {
        renderTaskRef.current.cancel();
      } catch {
        // ignore
      }
      renderTaskRef.current = null;
    }
    if (hiResTaskRef.current) {
      try {
        hiResTaskRef.current.cancel();
      } catch {
        // ignore
      }
      hiResTaskRef.current = null;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    const hiResCanvas = hiResCanvasRef.current;
    if (hiResCanvas) {
      hiResCanvas.style.opacity = '0';
      hiResCanvas.width = 0;
      hiResCanvas.height = 0;
    }
  };

  useEffect(() => {
    return () => {
      if (hiResTeardownTimerRef.current) window.clearTimeout(hiResTeardownTimerRef.current);
      if (canvasHiResTeardownTimerRef.current) window.clearTimeout(canvasHiResTeardownTimerRef.current);
      releaseCanvasMemory();
    };
  }, []);

  const renderedRef = useRef(false);
  renderedRef.current = rendered;

  // LAYER 0 (Native Android C++ PDFium): Instant 220px Low-Res Preview Underlay (zero blank gray boxes)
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
      if (cancelled) return;
      if (!res?.pageUrl) return;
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

  // LAYER A (Native Android C++ PDFium): Full 1.0x Base Page Image backed by 25-Page LRU Cache
  // Permanently mounted and NEVER resized or wiped during zoom transitions.
  useEffect(() => {
    if (!useNativeEngine || !shouldRender) return undefined;
    const cachedFull = pageCache?.getFull(pageCacheKey);
    if (cachedFull?.url) {
      setLruFullUrl((curr) => (curr === cachedFull.url ? curr : cachedFull.url));
      setRendered(true);
      return undefined;
    }

    let cancelled = false;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5, 2.2);
    const nativeBaseWidth = Math.max(480, Math.min(1440, Math.round(stableBaseWidth * dpr)));

    const runBase = async () => {
      const res = await renderPdfPageNative({
        path: nativePath,
        pageIndex: pageNumber - 1,
        width: nativeBaseWidth,
        quality: 85,
      });
      if (cancelled) return;
      if (!res?.pageUrl) {
        // Fallback seamlessly to PDF.js canvas (e.g. password-protected PDF)
        setNativeFailed(true);
        return;
      }
      // Pre-decode off main paint path so there is zero partial-scanline flash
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
        width: nativeBaseWidth,
        isObjectUrl: false,
      });
      setLruFullUrl(res.pageUrl);
      setRendered(true);
      setRenderSeq((s) => s + 1);
    };

    if (renderQueue) {
      renderQueue.enqueue({
        key: `${pageCacheKey}::base::${nativeBaseWidth}`,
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
  }, [useNativeEngine, nativePath, pageNumber, stableBaseWidth, pageCacheKey, pageCache, renderQueue, shouldRender, renderEpoch]);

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

  // LAYER B (Native Android C++ PDFium): High-Res 2.2x Overlay with Zero-Flicker Reverse-Order Teardown
  useEffect(() => {
    if (hiResTeardownTimerRef.current) {
      window.clearTimeout(hiResTeardownTimerRef.current);
      hiResTeardownTimerRef.current = null;
    }

    if (!useNativeEngine) return undefined;

    if (!shouldRender || zoomScale <= 1.05) {
      // Reverse-order teardown: wait 1 frame so already-painted 1.0x Layer A is composited underneath,
      // smoothly fade out Layer B over 140ms, and ONLY THEN release Layer B URL (zero flicker!)
      if (nativeHiResUrl) {
        const rafId = window.requestAnimationFrame(() => {
          setNativeHiResVisible(false);
          hiResTeardownTimerRef.current = window.setTimeout(() => {
            hiResTeardownTimerRef.current = null;
            setNativeHiResUrl(null);
          }, 160);
        });
        return () => window.cancelAnimationFrame(rafId);
      }
      return undefined;
    }

    let cancelled = false;
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5, 2.2);
    const targetHiResWidth = Math.max(
      960,
      Math.min(2800, Math.round(stableBaseWidth * dpr * Math.min(zoomScale, 2.2)))
    );

    const timer = window.setTimeout(() => {
      const runHiRes = async () => {
        const res = await renderPdfPageNative({
          path: nativePath,
          pageIndex: pageNumber - 1,
          width: targetHiResWidth,
          quality: 85,
        });
        if (cancelled || !res?.pageUrl || zoomScale <= 1.05) return;
        try {
          const pre = new Image();
          pre.src = res.pageUrl;
          if (typeof pre.decode === 'function') {
            await pre.decode();
          }
        } catch {
          // ignore
        }
        if (cancelled || zoomScale <= 1.05) return;
        setNativeHiResUrl(res.pageUrl);
        window.requestAnimationFrame(() => {
          if (!cancelled && zoomScale > 1.05) {
            setNativeHiResVisible(true);
          }
        });
      };

      if (renderQueue) {
        renderQueue.enqueue({
          key: `${pageCacheKey}::hires::${targetHiResWidth}`,
          pageNumber,
          tier: 'hires',
          run: runHiRes,
        });
      } else {
        runHiRes();
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [useNativeEngine, nativePath, pageNumber, stableBaseWidth, zoomScale, shouldRender, pageCacheKey, renderQueue]);

  // LAYER A (Web / iOS / PDF.js Fallback) — Base 1.0x GPU-Scaled Canvas + 25-Page LRU Snapshot
  // Intentionally independent of `zoomScale` and `targetWidth` so the 1.0x canvas stays intact
  // and is NEVER cleared or resized while zooming.
  useEffect(() => {
    if (useNativeEngine) return undefined;
    if (!pdfDoc || !shouldRender) {
      releaseCanvasMemory();
      // Keep rendered=true if we have a cached 25-page LRU snapshot so scrolling back shows 0ms image!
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
        const settledBaseDpr = Math.min(
          typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5,
          2.5
        );
        const chosenDpr = dprOverride !== null ? dprOverride : settledBaseDpr;
        const desiredScale = baseDisplayScale * chosenDpr;
        const maxEdge = mobile ? 2600 : 4096;
        const maxArea = mobile ? 5_500_000 : 12_000_000;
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
          // Save lightweight WebP/JPEG snapshot into 25-page LRU cache & 220px preview cache
          // so back-and-forth scrolling renders in 0ms with zero blank gray boxes even on Web/iOS
          if (extractText && pageCache && typeof targetVisible.toBlob === 'function') {
            try {
              targetVisible.toBlob(
                (blob) => {
                  if (!blob || cancelled) return;
                  const objUrl = URL.createObjectURL(blob);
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
                0.82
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

    const SETTLE_BASE_MS = 80;
    const settledBaseDpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5,
      2.5
    );

    if (!renderedRef.current && settledBaseDpr > 1.35) {
      renderBaseLayer({ dprOverride: 1.35, extractText: false });
    }

    debounceTimer = window.setTimeout(() => {
      debounceTimer = 0;
      if (!cancelled) {
        renderBaseLayer({ dprOverride: settledBaseDpr, extractText: true });
      }
    }, SETTLE_BASE_MS);

    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      cancelCurrentTask();
      unregisterCancel?.();
    };
  }, [useNativeEngine, pdfDoc, pageNumber, stableBaseWidth, rotation, shouldRender, renderEpoch, registerRenderCancel, pageCache, pageCacheKey]);

  // LAYER B (Web / iOS / PDF.js Fallback) — High-Resolution Sharp Overlay with Reverse-Order Teardown
  // Renders ONLY when `zoomScale > 1.05` for visible pages; stays `opacity: 0` until
  // `page.render().promise` resolves completely, then fades in smoothly with zero flicker.
  // On zoom-out back to 1.0x, keeps Layer B painted for 1 frame and fades it out smoothly over 140ms
  // BEFORE disposing its buffer, revealing the already-painted 1.0x Layer A underneath (zero flicker!).
  useEffect(() => {
    if (canvasHiResTeardownTimerRef.current) {
      window.clearTimeout(canvasHiResTeardownTimerRef.current);
      canvasHiResTeardownTimerRef.current = null;
    }

    if (useNativeEngine) return undefined;

    const clearHiResOverlayImmediate = () => {
      if (hiResTaskRef.current) {
        try {
          hiResTaskRef.current.cancel();
        } catch {
          // ignore
        }
        hiResTaskRef.current = null;
      }
      const hiResCanvas = hiResCanvasRef.current;
      if (hiResCanvas) {
        hiResCanvas.style.opacity = '0';
        hiResCanvas.width = 0;
        hiResCanvas.height = 0;
      }
    };

    if (!pdfDoc || !shouldRender || !rendered) {
      clearHiResOverlayImmediate();
      return undefined;
    }

    if (zoomScale <= 1.05) {
      if (hiResTaskRef.current) {
        try {
          hiResTaskRef.current.cancel();
        } catch {
          // ignore
        }
        hiResTaskRef.current = null;
      }
      const hiResCanvas = hiResCanvasRef.current;
      if (hiResCanvas && hiResCanvas.width > 0) {
        // Reverse-order teardown: keep Layer B visible until 1.0x layout is composited, then fade out & dispose
        const rafId = window.requestAnimationFrame(() => {
          if (hiResCanvasRef.current) {
            hiResCanvasRef.current.style.opacity = '0';
          }
          canvasHiResTeardownTimerRef.current = window.setTimeout(() => {
            canvasHiResTeardownTimerRef.current = null;
            if (hiResCanvasRef.current) {
              hiResCanvasRef.current.width = 0;
              hiResCanvasRef.current.height = 0;
            }
          }, 160);
        });
        return () => window.cancelAnimationFrame(rafId);
      }
      return undefined;
    }

    let cancelled = false;
    let hiResOffscreen = null;
    let settleTimer = 0;

    // Hide stale Layer B immediately so Layer A provides soft GPU-scaled preview during motion
    if (hiResCanvasRef.current) {
      hiResCanvasRef.current.style.opacity = '0';
    }

    const cancelHiRes = () => {
      cancelled = true;
      if (settleTimer) {
        window.clearTimeout(settleTimer);
        settleTimer = 0;
      }
      if (hiResTaskRef.current) {
        try {
          hiResTaskRef.current.cancel();
        } catch {
          // ignore
        }
        hiResTaskRef.current = null;
      }
    };
    const unregisterHiResCancel = registerTileCancel?.(cancelHiRes) || null;

    const renderHiResOverlay = async () => {
      try {
        if (hiResTaskRef.current) {
          const prevTask = hiResTaskRef.current;
          hiResTaskRef.current = null;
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
        const baseDisplayScale = Math.max(0.25, stableBaseWidth / nextBaseWidth);

        const mobile = isMobileViewport();
        // Crisp High-DPR formula: min(dpr || 1.5, 2.5) * min(zoom, 2.2) with safe mobile/desktop GPU ceilings
        const baseDpr = Math.min(
          typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5,
          2.5
        );
        const targetDPR = baseDpr * Math.min(zoomScale, 2.2);
        const desiredScale = baseDisplayScale * targetDPR;
        const maxEdge = mobile ? 3200 : 4096;
        const maxArea = mobile ? 7_500_000 : 12_000_000;
        let renderScale = Math.max(0.1, desiredScale);
        const maxEdgeScale = maxEdge / Math.max(baseViewport.width, baseViewport.height);
        if (renderScale > maxEdgeScale) renderScale = maxEdgeScale;
        const areaAtScale = baseViewport.width * renderScale * (baseViewport.height * renderScale);
        if (areaAtScale > maxArea) renderScale *= Math.sqrt(maxArea / areaAtScale);
        const pixelWidth = Math.max(1, Math.floor(baseViewport.width * renderScale));
        const pixelHeight = Math.max(1, Math.floor(baseViewport.height * renderScale));
        const renderViewport = page.getViewport({ scale: renderScale, rotation: effectiveRotation });

        hiResOffscreen = document.createElement('canvas');
        hiResOffscreen.width = Math.max(1, Math.min(pixelWidth, Math.round(renderViewport.width)));
        hiResOffscreen.height = Math.max(1, Math.min(pixelHeight, Math.round(renderViewport.height)));

        const hiCtx = hiResOffscreen.getContext('2d', { alpha: false });
        if (!hiCtx) return;
        hiCtx.direction = 'ltr';
        hiCtx.fillStyle = '#FFFFFF';
        hiCtx.fillRect(0, 0, hiResOffscreen.width, hiResOffscreen.height);

        const task = page.render({ canvasContext: hiCtx, viewport: renderViewport });
        hiResTaskRef.current = task;
        await task.promise;
        if (hiResTaskRef.current === task) {
          hiResTaskRef.current = null;
        }
        if (cancelled || zoomScale <= 1.05) return;

        const targetHiRes = hiResCanvasRef.current;
        if (targetHiRes) {
          targetHiRes.style.opacity = '0';
          targetHiRes.width = hiResOffscreen.width;
          targetHiRes.height = hiResOffscreen.height;
          const visibleHiCtx = targetHiRes.getContext('2d', { alpha: false });
          if (visibleHiCtx) {
            visibleHiCtx.drawImage(hiResOffscreen, 0, 0);
          }
          // Zero-flicker swap: fade Layer B in smoothly over intact Layer A
          window.requestAnimationFrame(() => {
            if (!cancelled && hiResCanvasRef.current && zoomScale > 1.05) {
              hiResCanvasRef.current.style.opacity = '1';
            }
          });
        }
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          // non-fatal high-res overlay interruption
        }
      } finally {
        if (hiResOffscreen) {
          hiResOffscreen.width = 0;
          hiResOffscreen.height = 0;
          hiResOffscreen = null;
        }
      }
    };

    const HIRES_DEBOUNCE_MS = 120;
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      if (!cancelled) {
        renderHiResOverlay();
      }
    }, HIRES_DEBOUNCE_MS);

    return () => {
      cancelHiRes();
      unregisterHiResCancel?.();
    };
  }, [
    useNativeEngine,
    pdfDoc,
    pageNumber,
    stableBaseWidth,
    zoomScale,
    rotation,
    shouldRender,
    rendered,
    renderEpoch,
    registerTileCancel,
  ]);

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
      {/* Clipped Page Surface (Layer 0 Preview + Layer A 1.0x Base + Layer B High-Res + Selectable Text) */}
      <div ref={surfaceRef} dir="ltr" className="absolute inset-0 rounded-[4px] overflow-hidden bg-white">
        {/* Layer 0: Instant 220px Preview Underlay (prevents blank gray boxes during rapid scrubbing) */}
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

        {/* Layer A (25-Page LRU Cached Base 1.0x Image — 0ms instant paint on Android C++ PdfRenderer & Web LRU hit) */}
        {lruFullUrl && (
          <img
            src={lruFullUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            data-testid={`reader-base-lru-${pageNumber}`}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', zIndex: 2 }}
            className={`pointer-events-none select-none transition-[filter] duration-200 ${
              TONE_CLASS[paperTone] || TONE_CLASS.original
            }`}
          />
        )}

        {/* Layer A (PDF.js Fallback 1.0x Canvas — permanently mounted & never resized during zoom) */}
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
            className={`block w-full h-full pointer-events-none transition-[filter] duration-200 ${
              TONE_CLASS[paperTone] || TONE_CLASS.original
            }`}
          />
        )}

        {/* Layer B (Native Android C++ PDFium High-Res 2.2x Overlay — Reverse-Order Zero-Flicker Teardown) */}
        {useNativeEngine && nativeHiResUrl && (
          <img
            src={nativeHiResUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            draggable={false}
            data-testid={`reader-native-hires-${pageNumber}`}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'fill',
              opacity: nativeHiResVisible ? 1 : 0,
              transition: 'opacity 140ms ease-out',
              zIndex: 10,
            }}
            className={`pointer-events-none select-none ${TONE_CLASS[paperTone] || TONE_CLASS.original}`}
          />
        )}

        {/* Layer B (PDF.js Fallback High-Res Overlay — Reverse-Order Zero-Flicker Teardown) */}
        {!useNativeEngine && (
          <canvas
            ref={hiResCanvasRef}
            dir="ltr"
            data-testid={`reader-hires-layer-${pageNumber}`}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              opacity: 0,
              transition: 'opacity 140ms ease-out',
              backgroundColor: 'transparent',
              zIndex: 10,
            }}
            className={`pointer-events-none ${TONE_CLASS[paperTone] || TONE_CLASS.original}`}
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
