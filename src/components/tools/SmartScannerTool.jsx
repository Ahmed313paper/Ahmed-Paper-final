import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  RotateCw,
  Trash2,
  GripVertical,
  Sparkles,
  FileDown,
  Archive,
  Sliders,
  Crop,
  Eye,
  RotateCcw,
  ChevronUp,
  ChevronDown,
  Check,
  Loader2,
  AlertCircle,
  X,
} from 'lucide-react';
import { PDFDocument, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { ToolInfoAccordion } from '../ToolInfoAccordion.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import { getToolById } from '../../utils/toolsRegistry.js';
import { useI18n } from '../../utils/i18n.js';
import { renderProcessedScanCanvas } from '../../utils/scannerEngine.js';
import { computeHeaderMetrics, renderCalligraphicHeaderPng } from '../../utils/blankPdfEngine.js';
import { downloadBytesDirect, yieldToMain } from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';
import {
  captureScannerPhoto,
  fetchNativeDocumentAsFile,
  isNativeAndroid,
} from '../../utils/ahmedPaperNative.ts';

const DEFAULT_CORNERS = [
  { x: 0.06, y: 0.06 }, // TL
  { x: 0.94, y: 0.06 }, // TR
  { x: 0.94, y: 0.94 }, // BR
  { x: 0.06, y: 0.94 }, // BL
];

function cloneCorners(corners = DEFAULT_CORNERS) {
  return corners.map((c) => ({ x: c.x, y: c.y }));
}

const MAX_IMPORT_IMAGE_EDGE = 2048;
const IMAGE_DECODE_TIMEOUT_MS = 15000;

function loadImageElement(srcUrl, timeoutMs = IMAGE_DECODE_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      reject(new Error('IMAGE_DECODE_TIMEOUT'));
    }, timeoutMs);

    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      fn(arg);
    };

    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        finish(resolve, img);
      } else {
        finish(reject, new Error('EMPTY_IMAGE_DIMENSIONS'));
      }
    };
    img.onerror = () => finish(reject, new Error('IMAGE_DECODE_FAILED'));
    img.src = srcUrl;
  });
}

/**
 * Safely decodes a mobile/desktop image file via URL.createObjectURL and downscales
 * oversized camera photos (> 2048px) onto an offscreen canvas to prevent mobile WebView
 * memory stalls, always releasing temporary canvases and falling back cleanly if needed.
 */
async function decodeAndNormalizeScanImage(file, maxEdge = MAX_IMPORT_IMAGE_EDGE) {
  const rawUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(rawUrl, IMAGE_DECODE_TIMEOUT_MS);
    const maxDim = Math.max(img.naturalWidth, img.naturalHeight);
    if (maxDim <= maxEdge) {
      return { objectUrl: rawUrl, width: img.naturalWidth, height: img.naturalHeight };
    }

    const scale = maxEdge / maxDim;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    try {
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) {
        return { objectUrl: rawUrl, width: img.naturalWidth, height: img.naturalHeight };
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const blob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
      );
      if (blob && blob.size > 0) {
        URL.revokeObjectURL(rawUrl);
        return { objectUrl: URL.createObjectURL(blob), width: targetW, height: targetH };
      }
      return { objectUrl: rawUrl, width: img.naturalWidth, height: img.naturalHeight };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } catch (err) {
    URL.revokeObjectURL(rawUrl);
    throw err;
  }
}

function CornerCropEditor({ page, onChangeCorners, hintText }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const loupeCanvasRef = useRef(null);
  const [draggingIdx, setDraggingIdx] = useState(null);
  const [displaySize, setDisplaySize] = useState({ w: 1, h: 1 });

  const updateBounds = useCallback(() => {
    if (!imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setDisplaySize({ w: rect.width, h: rect.height });
    }
  }, []);

  useEffect(() => {
    updateBounds();
    window.addEventListener('resize', updateBounds);
    return () => window.removeEventListener('resize', updateBounds);
  }, [updateBounds, page?.id]);

  // Draw floating magnifier loupe whenever a corner handle is dragged
  useEffect(() => {
    if (draggingIdx === null || !loupeCanvasRef.current || !imgRef.current) return;
    const corner = page.corners[draggingIdx];
    const img = imgRef.current;
    const canvas = loupeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx || !img.naturalWidth) return;

    const size = 112;
    canvas.width = size;
    canvas.height = size;

    const srcX = corner.x * img.naturalWidth;
    const srcY = corner.y * img.naturalHeight;
    const zoom = 2.4;
    const sampleSize = size / zoom;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0D0D0F';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(
      img,
      srcX - sampleSize / 2,
      srcY - sampleSize / 2,
      sampleSize,
      sampleSize,
      0,
      0,
      size,
      size
    );

    // Crosshair inside magnifier loupe
    ctx.strokeStyle = '#E52521';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 5, 0, Math.PI * 2);
    ctx.stroke();
  }, [draggingIdx, page]);

  const updateCornerFromPointer = useCallback(
    (clientX, clientY, idx) => {
      if (!imgRef.current) return;
      const rect = imgRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(0.01, Math.min(0.99, (clientX - rect.left) / rect.width));
      const ny = Math.max(0.01, Math.min(0.99, (clientY - rect.top) / rect.height));
      const next = cloneCorners(page.corners);
      next[idx] = { x: nx, y: ny };
      onChangeCorners(next);
    },
    [page.corners, onChangeCorners]
  );

  const handlePointerMove = (e) => {
    if (draggingIdx === null) return;
    e.preventDefault();
    updateCornerFromPointer(e.clientX, e.clientY, draggingIdx);
  };

  const handlePointerUp = () => {
    setDraggingIdx(null);
  };

  const pointsAttr = page.corners
    .map((c) => `${(c.x * 100).toFixed(2)},${(c.y * 100).toFixed(2)}`)
    .join(' ');

  const activeCorner = draggingIdx !== null ? page.corners[draggingIdx] : null;

  return (
    <div className="space-y-2.5">
      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">{hintText}</p>
      <div
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        data-testid="scanner-crop-stage"
        className="relative mx-auto w-fit max-w-full select-none touch-none rounded-2xl overflow-visible bg-black/90 border border-[#222226]"
      >
        <img
          ref={imgRef}
          src={page.objectUrl}
          alt={page.name}
          onLoad={updateBounds}
          draggable={false}
          className="block max-h-[420px] max-w-full rounded-2xl object-contain"
        />

        {/* SVG Quad Overlay */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none rounded-2xl"
        >
          <polygon
            points={pointsAttr}
            fill="rgba(229, 37, 33, 0.14)"
            stroke="#E52521"
            strokeWidth="0.6"
            strokeDasharray="2 1.2"
          />
        </svg>

        {/* Floating Circular Magnifier Loupe above active dragged handle */}
        {activeCorner && (
          <div
            data-testid="scanner-magnifier-loupe"
            style={{
              left: `${Math.min(88, Math.max(12, activeCorner.x * 100))}%`,
              top: `${Math.max(8, activeCorner.y * 100 - 24)}%`,
            }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30 w-28 h-28 rounded-full border-3 border-[#E52521] shadow-2xl overflow-hidden bg-black"
          >
            <canvas ref={loupeCanvasRef} className="w-full h-full block" />
          </div>
        )}

        {/* 4 Draggable Corner Handles */}
        {page.corners.map((corner, idx) => (
          <button
            key={idx}
            type="button"
            data-testid={`scanner-corner-${idx}`}
            aria-label={`Corner ${idx + 1}`}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              setDraggingIdx(idx);
            }}
            style={{
              left: `${corner.x * displaySize.w}px`,
              top: `${corner.y * displaySize.h}px`,
            }}
            className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full border-2 border-white shadow-lg flex items-center justify-center transition-transform ${
              draggingIdx === idx
                ? 'bg-[#E52521] scale-125'
                : 'bg-[#E52521]/90 hover:scale-110'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-white" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function SmartScannerTool({
  incomingFile = null,
  onConsumeIncoming,
  onContinueInTool,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { saveGeneratedOutput } = useSaveGeneratedDocument();
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const tool = getToolById('smart-scanner');

  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const previewCanvasRef = useRef(null);

  const [pages, setPages] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [viewMode, setViewMode] = useState('crop'); // 'crop' | 'preview'
  const [includeHeader, setIncludeHeader] = useState(true);

  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  const [isExporting, setIsExporting] = useState(false);
  const [isImportingImages, setIsImportingImages] = useState(false);
  const [importError, setImportError] = useState('');
  const importRunIdRef = useRef(0);
  const consumedIncomingIdRef = useRef(null);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [outputPdf, setOutputPdf] = useState(null);

  const activePage = pages.find((p) => p.id === selectedId) || pages[0] || null;

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      pages.forEach((p) => {
        if (p.objectUrl) URL.revokeObjectURL(p.objectUrl);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render warped + filtered preview canvas whenever in preview mode or active page settings change
  useEffect(() => {
    if (!activePage || viewMode !== 'preview' || !previewCanvasRef.current) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const img = await loadImageElement(activePage.objectUrl);
        if (cancelled || !previewCanvasRef.current) return;
        const processed = renderProcessedScanCanvas(img, activePage, 900);
        const dest = previewCanvasRef.current;
        dest.width = processed.width;
        dest.height = processed.height;
        const ctx = dest.getContext('2d');
        ctx.drawImage(processed, 0, 0);
      } catch {
        // Ignore transient decode issues
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activePage, viewMode]);

  // Automatically ingest incoming shared image(s) from ACTION_SEND / ACTION_SEND_MULTIPLE
  useEffect(() => {
    if (!incomingFile || !incomingFile.id) return;
    if (consumedIncomingIdRef.current === incomingFile.id) return;
    const filesToLoad = Array.isArray(incomingFile.files)
      ? incomingFile.files
      : incomingFile.file
        ? [incomingFile.file]
        : [];
    if (filesToLoad.length === 0) return;
    consumedIncomingIdRef.current = incomingFile.id;
    handleFilesSelected(filesToLoad);
    onConsumeIncoming?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingFile]);

  const handleCancelImport = () => {
    importRunIdRef.current += 1;
    setIsImportingImages(false);
  };

  const handleCaptureCamera = async () => {
    if (!isNativeAndroid()) {
      cameraInputRef.current?.click();
      return;
    }
    try {
      const res = await captureScannerPhoto();
      if (!res || res.cancelled || !res.captured || !res.webUrl) return;
      const photoFile = await fetchNativeDocumentAsFile(
        res.webUrl,
        res.name || `scan_${Date.now()}.jpg`,
        'image/jpeg'
      );
      if (photoFile) {
        await handleFilesSelected([photoFile]);
      }
    } catch {
      onNotify?.(
        isEn
          ? 'Camera permission is required to scan documents. You can also import from Gallery.'
          : 'مطلوب صلاحية الكاميرا لمسح المستندات. يمكنك أيضاً الاستيراد من المعرض.',
        'error'
      );
    }
  };

  const handleFilesSelected = async (fileList) => {
    const picked = Array.from(fileList || []).filter(Boolean);
    if (picked.length === 0) return;

    const runId = ++importRunIdRef.current;
    setIsImportingImages(true);
    setImportError('');

    const created = [];
    let failedCount = 0;

    try {
      for (let idx = 0; idx < picked.length; idx += 1) {
        if (importRunIdRef.current !== runId) {
          // User cancelled import mid-flight: revoke any already-created URLs cleanly
          created.forEach((p) => {
            if (p.objectUrl) URL.revokeObjectURL(p.objectUrl);
          });
          return;
        }
        const file = picked[idx];
        try {
          const decoded = await decodeAndNormalizeScanImage(file);
          if (importRunIdRef.current !== runId) {
            URL.revokeObjectURL(decoded.objectUrl);
            created.forEach((p) => {
              if (p.objectUrl) URL.revokeObjectURL(p.objectUrl);
            });
            return;
          }
          created.push({
            id: `scan-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name || `scan_${idx + 1}.jpg`,
            objectUrl: decoded.objectUrl,
            corners: cloneCorners(DEFAULT_CORNERS),
            rotation: 0,
            filter: 'magic',
            brightness: 0,
            contrast: 0,
          });
        } catch {
          failedCount += 1;
        }
        await yieldToMain();
      }

      if (created.length > 0) {
        setPages((prev) => {
          const next = [...prev, ...created];
          if (!selectedId && next[0]) setSelectedId(next[0].id);
          return next;
        });
        if (!selectedId && created[0]) setSelectedId(created[0].id);
        setOutputPdf(null);
      }

      if (failedCount > 0) {
        const msg = isEn
          ? created.length > 0
            ? `Imported ${created.length} image(s); ${failedCount} unsupported or corrupted image(s) skipped.`
            : 'Could not load the selected image. Please try another photo (JPG, PNG, or WebP).'
          : created.length > 0
            ? `تم استيراد ${created.length} صورة وتخطي ${failedCount} صورة غير مدعومة أو تالفة.`
            : 'تعذّر فتح الصورة المختارة. يرجى تجربة صورة أخرى صالحة (JPG أو PNG أو WebP).';
        setImportError(msg);
        onNotify?.(msg, 'error');
      }
    } catch {
      const fallbackMsg = isEn
        ? 'Could not process the selected image. Please try again.'
        : 'حدث خطأ أثناء تحميل الصورة. يرجى المحاولة مرة أخرى.';
      setImportError(fallbackMsg);
      onNotify?.(fallbackMsg, 'error');
    } finally {
      if (importRunIdRef.current === runId) {
        setIsImportingImages(false);
      }
    }
  };

  const updateActivePage = (patch) => {
    if (!activePage) return;
    setPages((prev) => prev.map((p) => (p.id === activePage.id ? { ...p, ...patch } : p)));
    setOutputPdf(null);
  };

  const applyFilterToAll = () => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p) => ({
        ...p,
        filter: activePage.filter,
        brightness: activePage.brightness,
        contrast: activePage.contrast,
      }))
    );
    onNotify?.(
      isEn ? 'Applied current filter to all scanned pages!' : 'تم تطبيق الفلتر الحالي على جميع الصفحات!',
      'success'
    );
  };

  const removePage = (id) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      const next = prev.filter((p) => p.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id || null);
      return next;
    });
    setOutputPdf(null);
  };

  const movePage = (fromIdx, toIdx) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setOutputPdf(null);
  };

  const handleExportUnifiedPdf = async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    setOutputPdf(null);
    setProgress({ percent: 5, label: t('processing') });

    try {
      const pdfDoc = await PDFDocument.create();
      pdfDoc.setProducer("Ahmed's Paper V2.5 Smart Scanner");

      const A4_W = 595.28;
      const A4_H = 841.89;
      const metrics = computeHeaderMetrics(A4_W, A4_H, 'standard', includeHeader);

      let embeddedHeaderImg = null;
      let headerAspect = 360 / 64;
      if (includeHeader) {
        try {
          const rendered = await renderCalligraphicHeaderPng('white');
          if (rendered?.bytes) {
            embeddedHeaderImg = await pdfDoc.embedPng(rendered.bytes);
            headerAspect = rendered.aspectRatio || headerAspect;
          }
        } catch {
          embeddedHeaderImg = null;
        }
      }

      const headerImgH = Math.min(metrics.headerHeight * 0.72, metrics.titleFontPt * 1.48);
      const headerImgW = headerImgH * headerAspect;
      const headerImgX = (A4_W - headerImgW) / 2;
      const headerImgY = metrics.dividerY + (metrics.headerHeight - headerImgH) * 0.45;

      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        setProgress({
          percent: Math.round(((i + 0.4) / pages.length) * 90),
          label: isEn
            ? `Processing scanned page ${i + 1} of ${pages.length}...`
            : `جاري معالجة الصفحة ${i + 1} من ${pages.length}...`,
        });

        const imgEl = await loadImageElement(p.objectUrl);
        const canvas = renderProcessedScanCanvas(imgEl, p, 1650);
        const jpegBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
        const embedded = await pdfDoc.embedJpg(jpegBytes);

        const pdfPage = pdfDoc.addPage([A4_W, A4_H]);
        const padX = 24;
        const padBottom = 24;
        const topLimit = includeHeader ? metrics.dividerY - 12 : A4_H - 24;
        const availW = A4_W - padX * 2;
        const availH = Math.max(100, topLimit - padBottom);

        const scale = Math.min(availW / embedded.width, availH / embedded.height);
        const drawW = embedded.width * scale;
        const drawH = embedded.height * scale;
        const drawX = (A4_W - drawW) / 2;
        const drawY = padBottom + (availH - drawH) / 2;

        pdfPage.drawImage(embedded, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });

        if (includeHeader) {
          if (embeddedHeaderImg) {
            pdfPage.drawImage(embeddedHeaderImg, {
              x: headerImgX,
              y: headerImgY,
              width: headerImgW,
              height: headerImgH,
            });
          }
          pdfPage.drawLine({
            start: { x: metrics.sidePad, y: metrics.dividerY },
            end: { x: A4_W - metrics.sidePad, y: metrics.dividerY },
            thickness: metrics.dividerThickness,
            color: rgb(0, 0, 0),
          });
        }

        await yieldToMain();
      }

      const bytes = await pdfDoc.save({ useObjectStreams: true });
      const rawName = isEn ? 'Scanned_Document.pdf' : 'مستند_ممسوح_ضوئياً.pdf';
      const outName = applyAutoSuffix(rawName, Boolean(settings?.autoSuffixAP));

      setProgress({ percent: 100, label: isEn ? 'Scan PDF ready!' : 'تم تجهيز ملف الـ PDF بنجاح!' });
      setOutputPdf({
        bytes,
        name: outName,
        pageCount: pages.length,
        summaryText: isEn
          ? `${pages.length} perspective-corrected pages packed into unified A4 PDF.`
          : `تم دمج ${pages.length} صفحات مصححة المنظور في ملف PDF موحّد بمقاس A4.`,
      });

      onLogActivity?.({
        toolId: 'smart-scanner',
        toolName: isEn ? 'Smart Document Scanner' : 'الماسح الضوئي الذكي',
        fileName: outName,
        details: `${pages.length} ${t('pagesWord')}`,
      });
      await saveGeneratedOutput({
        name: outName,
        bytes,
        pageCount: pages.length,
        docType: 'pdf',
        sourceTool: 'الماسح',
        openImmediately: true,
      });
    } catch {
      onNotify?.(
        isEn ? 'Failed to export scanned PDF.' : 'تعذّر تصدير ملف المسح الضوئي.',
        'error'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportZip = async (format) => {
    if (pages.length === 0) return;
    setIsExporting(true);
    setProgress({ percent: 5, label: t('processing') });

    try {
      const zip = new JSZip();
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        setProgress({
          percent: Math.round(((i + 0.5) / pages.length) * 85),
          label: isEn
            ? `Exporting page ${i + 1} of ${pages.length}...`
            : `جاري تصدير الصفحة ${i + 1} من ${pages.length}...`,
        });
        const imgEl = await loadImageElement(p.objectUrl);
        const canvas = renderProcessedScanCanvas(imgEl, p, 1650);
        const numStr = String(i + 1).padStart(2, '0');

        if (format === 'png' || format === 'jpg') {
          const mime = format === 'png' ? 'image/png' : 'image/jpeg';
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, mime, 0.92));
          zip.file(`scan_${numStr}.${format}`, new Uint8Array(await blob.arrayBuffer()));
        } else {
          // Separate 1-page PDF per scan
          const singlePdf = await PDFDocument.create();
          const jpegBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
          const emb = await singlePdf.embedJpg(new Uint8Array(await jpegBlob.arrayBuffer()));
          const pg = singlePdf.addPage([595.28, 841.89]);
          const scale = Math.min(547 / emb.width, 793 / emb.height);
          const w = emb.width * scale;
          const h = emb.height * scale;
          pg.drawImage(emb, { x: (595.28 - w) / 2, y: (841.89 - h) / 2, width: w, height: h });
          zip.file(`scan_${numStr}.pdf`, await singlePdf.save({ useObjectStreams: true }));
        }
        await yieldToMain();
      }

      const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
      const zipName = applyAutoSuffix(
        `scans_${format.toUpperCase()}.zip`,
        Boolean(settings?.autoSuffixAP)
      );
      downloadBytesDirect(zipBytes, zipName);
      onLogActivity?.({
        toolId: 'smart-scanner',
        toolName: isEn ? 'Smart Document Scanner' : 'الماسح الضوئي الذكي',
        fileName: zipName,
        details: `${pages.length} ${format.toUpperCase()}`,
      });
      onNotify?.(isEn ? 'ZIP archive downloaded!' : 'تم تحميل الأرشيف المضغوط بنجاح!', 'success');
    } catch {
      onNotify?.(isEn ? 'Export failed.' : 'فشل التصدير.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const FILTERS = [
    { id: 'original', label: t('scannerFilterOriginal') },
    { id: 'magic', label: t('scannerFilterMagic') },
    { id: 'bw', label: t('scannerFilterBw') },
  ];

  return (
    <div className="animate-tab-fade space-y-6" data-testid="workspace-smart-scanner">
      {/* Hidden Camera & Gallery Inputs (gallery uses plain accept="image/*" with NO capture attr) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) handleFilesSelected(picked);
        }}
        className="sr-only"
        data-testid="scanner-camera-input"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          const picked = Array.from(e.target.files || []);
          e.target.value = '';
          if (picked.length > 0) handleFilesSelected(picked);
        }}
        className="sr-only"
        data-testid="scanner-gallery-input"
      />

      {/* Non-blocking Image Import Loading & Cancel Bar */}
      {isImportingImages && (
        <div
          role="status"
          data-testid="scanner-importing-banner"
          className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-4 py-3 flex items-center justify-between gap-3 animate-pop-in"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="w-4 h-4 animate-spin text-[#E52521] shrink-0" />
            <span className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white truncate">
              {isEn ? 'Preparing selected image(s)...' : 'جاري تجهيز الصور المختارة...'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleCancelImport}
            data-testid="scanner-import-cancel-btn"
            className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#27272A] text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#E52521] hover:border-[#E52521]/50 shrink-0 transition-colors"
          >
            {isEn ? 'Cancel' : 'إلغاء'}
          </button>
        </div>
      )}

      {/* Visible Error Recovery Banner */}
      {importError && (
        <div
          role="alert"
          data-testid="scanner-import-error"
          className="rounded-2xl border border-[#E52521]/30 bg-[#E52521]/8 px-4 py-3 flex items-center justify-between gap-3 animate-pop-in"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="w-4 h-4 text-[#E52521] shrink-0" />
            <p className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white leading-snug">
              {importError}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setImportError('')}
            aria-label={t('close')}
            className="w-7 h-7 rounded-lg text-[#71717A] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {pages.length === 0 ? (
        <section className="rounded-3xl border-2 border-dashed border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-8 sm:p-12 text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-[#E52521]/10 text-[#E52521] mx-auto flex items-center justify-center">
            <Camera className="w-8 h-8" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h1 className="text-xl font-extrabold text-[#09090B] dark:text-white">
              {t('scannerEmptyTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {t('scannerEmptyDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleCaptureCamera}
              data-testid="scanner-open-camera-btn"
              className="select-none inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold transition-colors"
            >
              <Camera className="w-4 h-4" />
              <span>{t('scannerCaptureCamera')}</span>
            </button>
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              data-testid="scanner-open-gallery-btn"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-sm font-extrabold text-[#09090B] dark:text-white hover:border-[#E52521]/60 transition-colors"
            >
              <ImagePlus className="w-4 h-4 text-[#E52521]" />
              <span>{t('scannerUploadGallery')}</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left/Main Editor Stage */}
          <section className="lg:col-span-7 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
              {/* Mode Toggle: 4-Corner Crop vs Enhanced Warped Preview */}
              <div className="inline-flex p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                <button
                  type="button"
                  onClick={() => setViewMode('crop')}
                  data-testid="scanner-mode-crop"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    viewMode === 'crop'
                      ? 'bg-[#E52521] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>{t('scannerPreviewCrop')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  data-testid="scanner-mode-preview"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    viewMode === 'preview'
                      ? 'bg-[#E52521] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{t('scannerPreviewWarped')}</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateActivePage({ corners: cloneCorners(DEFAULT_CORNERS) })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#E52521]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t('scannerResetCorners')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActivePage({ rotation: (activePage.rotation + 90) % 360 })
                  }
                  data-testid="scanner-rotate-btn"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#E52521]"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[#E52521]" />
                  <span>{t('scannerRotate90')}</span>
                </button>
              </div>
            </div>

            {activePage &&
              (viewMode === 'crop' ? (
                <CornerCropEditor
                  page={activePage}
                  onChangeCorners={(corners) => updateActivePage({ corners })}
                  hintText={t('scannerCropHint')}
                />
              ) : (
                <div className="flex items-center justify-center bg-[#FAFAFA] dark:bg-[#000000] rounded-2xl border border-[#E5E7EB] dark:border-[#222226] p-4">
                  <canvas
                    ref={previewCanvasRef}
                    data-testid="scanner-warped-preview"
                    className="max-h-[420px] max-w-full rounded-xl shadow-md"
                  />
                </div>
              ))}

            {/* Filter & Brightness/Contrast Controls */}
            {activePage && (
              <div className="pt-3 border-t border-[#E5E7EB] dark:border-[#222226] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#09090B] dark:text-white">
                    <Sparkles className="w-3.5 h-3.5 text-[#E52521]" />
                    {t('scannerFiltersTitle')}
                  </span>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      onClick={applyFilterToAll}
                      data-testid="scanner-apply-all-btn"
                      className="text-xs font-bold text-[#E52521] hover:underline"
                    >
                      {t('scannerApplyAll')}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      data-testid={`scanner-filter-${f.id}`}
                      onClick={() => {
                        updateActivePage({ filter: f.id });
                        setViewMode('preview');
                      }}
                      className={`px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                        activePage.filter === f.id
                          ? 'border-[#E52521] bg-[#E52521] text-white'
                          : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#09090B] dark:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA]">
                        <Sliders className="w-3.5 h-3.5" />
                        {t('scannerBrightness')}
                      </span>
                      <span className="tabular-nums text-[#E52521]">{activePage.brightness}</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      value={activePage.brightness}
                      onChange={(e) => {
                        updateActivePage({ brightness: Number(e.target.value) });
                        setViewMode('preview');
                      }}
                      className="w-full cut-slider"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="inline-flex items-center gap-1 text-[#52525B] dark:text-[#A1A1AA]">
                        <Sliders className="w-3.5 h-3.5" />
                        {t('scannerContrast')}
                      </span>
                      <span className="tabular-nums text-[#E52521]">{activePage.contrast}</span>
                    </div>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      value={activePage.contrast}
                      onChange={(e) => {
                        updateActivePage({ contrast: Number(e.target.value) });
                        setViewMode('preview');
                      }}
                      className="w-full cut-slider"
                    />
                  </label>
                </div>
              </div>
            )}
          </section>

          {/* Right/Side Column: Pages Strip with ≡ Drag Reorder & Export Options */}
          <section className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white">
                  {t('scannerPagesListTitle')} ({pages.length})
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCaptureCamera}
                    aria-label={t('scannerCaptureCamera')}
                    className="p-2 rounded-lg bg-[#E52521]/10 text-[#E52521] hover:bg-[#E52521] hover:text-white transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    aria-label={t('scannerAddMore')}
                    className="p-2 rounded-lg border border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-white hover:border-[#E52521]"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-0.5">
                {pages.map((p, idx) => {
                  const isSel = activePage?.id === p.id;
                  return (
                    <div
                      key={p.id}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOverIndex(idx);
                      }}
                      onDrop={() => {
                        if (dragIndex !== null && dragIndex !== idx) movePage(dragIndex, idx);
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      onDragEnd={() => {
                        setDragIndex(null);
                        setDragOverIndex(null);
                      }}
                      data-testid={`scanner-page-item-${idx}`}
                      className={`flex items-center gap-2.5 p-2 rounded-xl border transition-colors ${
                        dragOverIndex === idx
                          ? 'border-[#E52521] bg-[#E52521]/10'
                          : isSel
                            ? 'border-[#E52521] bg-[#E52521]/5'
                            : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416]'
                      }`}
                    >
                      {/* 3-line Drag Handle (≡) */}
                      <span
                        title={t('scannerPagesListTitle')}
                        className="cursor-grab active:cursor-grabbing text-[#71717A] hover:text-[#E52521] px-0.5 shrink-0"
                        data-testid={`scanner-drag-handle-${idx}`}
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>

                      <span className="w-6 h-6 rounded-lg bg-[#E52521] text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                        {idx + 1}
                      </span>

                      <button
                        type="button"
                        onClick={() => setSelectedId(p.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-start"
                      >
                        <img
                          src={p.objectUrl}
                          alt={p.name}
                          className="w-10 h-12 rounded-lg object-cover border border-[#222226] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#09090B] dark:text-white truncate">
                            <bdi>{p.name}</bdi>
                          </p>
                          <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                            {FILTERS.find((f) => f.id === p.filter)?.label} · {p.rotation}°
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePage(idx, idx - 1)}
                          aria-label="Move up"
                          className="p-1 text-[#71717A] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
                        >
                          <ChevronUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === pages.length - 1}
                          onClick={() => movePage(idx, idx + 1)}
                          aria-label="Move down"
                          className="p-1 text-[#71717A] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
                        >
                          <ChevronDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removePage(p.id)}
                          aria-label="Delete page"
                          className="p-1 text-[#71717A] hover:text-[#E52521]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Export Panel */}
            <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 space-y-3.5">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-bold text-[#09090B] dark:text-white">
                  {t('scannerIncludeHeader')}
                </span>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={includeHeader}
                  data-testid="scanner-header-toggle"
                  onClick={() => setIncludeHeader((v) => !v)}
                  className={`w-6 h-6 rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                    includeHeader
                      ? 'bg-[#E52521] border-[#E52521] text-white'
                      : 'border-[#D4D4D8] dark:border-[#3F3F46]'
                  }`}
                >
                  {includeHeader && <Check className="w-3.5 h-3.5" />}
                </button>
              </label>

              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportUnifiedPdf}
                data-testid="scanner-export-pdf-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold disabled:opacity-50 transition-colors"
              >
                <FileDown className="w-4 h-4" />
                <span>{t('scannerExportUnifiedPdf')}</span>
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleExportZip('png')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[11px] font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60"
                >
                  <Archive className="w-3.5 h-3.5 text-[#E52521]" />
                  <span>PNG ZIP</span>
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleExportZip('jpg')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[11px] font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60"
                >
                  <Archive className="w-3.5 h-3.5 text-[#E52521]" />
                  <span>JPG ZIP</span>
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleExportZip('pdf')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[11px] font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60"
                >
                  <Archive className="w-3.5 h-3.5 text-[#E52521]" />
                  <span>PDFs ZIP</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {isExporting && <ProgressBar percent={progress.percent} label={progress.label} />}

      {outputPdf && (
        <OutputActionsBar
          fileName={outputPdf.name}
          bytes={outputPdf.bytes}
          pageCount={outputPdf.pageCount}
          summaryText={outputPdf.summaryText}
          alreadySavedToDownloads
          onDownload={() => downloadBytesDirect(outputPdf.bytes, outputPdf.name)}
          onContinueInTool={onContinueInTool}
          onSendToSplitter={() => onSendToSplitter?.(outputPdf.bytes, outputPdf.name)}
          currentToolId="smart-scanner"
        />
      )}

      <ToolInfoAccordion tool={tool} />
    </div>
  );
}
