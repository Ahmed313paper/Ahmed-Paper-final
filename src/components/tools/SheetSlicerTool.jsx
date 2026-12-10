import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Grid3x3,
  Move,
  RotateCw,
  Plus,
  X,
  ChevronRight,
  ChevronLeft,
  Loader2,
  Download,
  Archive,
  Printer,
  CheckCircle2,
  Maximize2,
  ExternalLink,
  Eye,
  Share2,
} from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { ContinueInToolDropdown } from '../OutputActionsBar.jsx';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';
import { loadPdfMetadata } from '../../utils/pdfEngine.js';
import {
  ISO_SIZES,
  clampFloatingFrame,
  computeFloatingFrameRatio,
  computeGridTiles,
  detectIsoSheet,
  formatGridSummaryArabic,
  generateSlicedSheetPdf,
  generateSlicedSheetZip,
  getIsoSize,
  getSourceSizesForSeries,
  getValidTargetSizes,
} from '../../utils/sheetSlicerEngine.js';
import { openPdfJsDocument, renderPdfPageToCanvas } from '../../utils/pdfWorker.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  formatFileSize,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';

function createInitialFrame(sourceSizeId, sourceIsLandscape, targetSizeId, offsetIndex = 0) {
  const defaultOrientation = sourceIsLandscape ? 'portrait' : 'landscape';
  const ratio = computeFloatingFrameRatio({
    sourceSizeId,
    sourceIsLandscape,
    targetSizeId,
    cropOrientation: defaultOrientation,
  });
  const baseX = Math.max(0, (1 - ratio.ratioW) / 2) + offsetIndex * 0.04;
  const baseY = Math.max(0, (1 - ratio.ratioH) / 2) + offsetIndex * 0.04;
  const clamped = clampFloatingFrame(baseX, baseY, ratio.ratioW, ratio.ratioH);
  return {
    id: `frame-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    normX: clamped.normX,
    normY: clamped.normY,
    orientation: defaultOrientation,
  };
}

export function SheetSlicerTool({
  incomingFile,
  onConsumeIncoming,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { saveGeneratedOutput, openGeneratedPdfNow, shareGeneratedFile, openSheetPreview } =
    useSaveGeneratedDocument();
  const [series, setSeries] = useState('A');
  const [sourceSizeId, setSourceSizeId] = useState('A0');
  const [targetSizeId, setTargetSizeId] = useState('A4');
  const [detectedInfo, setDetectedInfo] = useState(null);

  const [pdfData, setPdfData] = useState(null);
  const [pdfJsDoc, setPdfJsDoc] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [activePage, setActivePage] = useState(1);
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const [mode, setMode] = useState('grid');

  const [readingOrder, setReadingOrder] = useState(settings?.defaultDirection || 'rtl');
  const [overlapEnabled, setOverlapEnabled] = useState(false);
  const [overlapMm, setOverlapMm] = useState(5);
  const [gridScope, setGridScope] = useState('current');

  const [frames, setFrames] = useState(() => [createInitialFrame('A0', true, 'A4', 0)]);
  const [activeFrameId, setActiveFrameId] = useState(() => frames[0]?.id || null);

  const [customName, setCustomName] = useState('شيت_مقطع');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);

  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const pdfJsDocRef = useRef(null);
  const dragStateRef = useRef(null);
  const lastConsumedIncomingIdRef = useRef(null);

  useEffect(() => {
    return () => {
      const doc = pdfJsDocRef.current;
      pdfJsDocRef.current = null;
      if (doc && typeof doc.destroy === 'function') {
        Promise.resolve(doc.destroy()).catch(() => {});
      }
    };
  }, []);

  const sourceSizes = useMemo(() => getSourceSizesForSeries(series), [series]);
  const validTargets = useMemo(() => getValidTargetSizes(sourceSizeId), [sourceSizeId]);

  useEffect(() => {
    const allowed = getValidTargetSizes(sourceSizeId);
    if (!allowed.some((t) => t.id === targetSizeId)) {
      const preferred =
        allowed.find((t) => t.id === `${getIsoSize(sourceSizeId).series}4`) || allowed[0];
      if (preferred) setTargetSizeId(preferred.id);
    }
  }, [sourceSizeId, targetSizeId]);

  const currentPageOrientation = useMemo(() => {
    if (!pdfData?.pageOrientations?.length) return { isLandscape: true, width: 1189, height: 841 };
    return pdfData.pageOrientations[activePage - 1] || pdfData.pageOrientations[0];
  }, [pdfData, activePage]);

  const isSourceLandscape = currentPageOrientation.isLandscape;

  useEffect(() => {
    setFrames((prev) =>
      prev.map((frame) => {
        const ratio = computeFloatingFrameRatio({
          sourceSizeId,
          sourceIsLandscape: isSourceLandscape,
          targetSizeId,
          cropOrientation: frame.orientation,
        });
        const clamped = clampFloatingFrame(frame.normX, frame.normY, ratio.ratioW, ratio.ratioH);
        return { ...frame, normX: clamped.normX, normY: clamped.normY };
      })
    );
  }, [sourceSizeId, targetSizeId, isSourceLandscape]);

  const activeGridPlan = useMemo(() => {
    try {
      return computeGridTiles({
        sourceSizeId,
        targetSizeId,
        isLandscape: isSourceLandscape,
        overlapMm: overlapEnabled ? overlapMm : 0,
        readingOrder,
      });
    } catch {
      return null;
    }
  }, [sourceSizeId, targetSizeId, isSourceLandscape, overlapEnabled, overlapMm, readingOrder]);

  const gridSummaryText = useMemo(
    () => formatGridSummaryArabic(activeGridPlan),
    [activeGridPlan]
  );

  const handleSeriesChange = (nextSeries) => {
    if (nextSeries === series) return;
    setSeries(nextSeries);
    const nextSource = ISO_SIZES[nextSeries][0].id;
    const nextTargets = getValidTargetSizes(nextSource);
    const nextTarget =
      nextTargets.find((t) => t.id === `${nextSeries}4`) || nextTargets[0];
    setSourceSizeId(nextSource);
    setTargetSizeId(nextTarget.id);
    setOutput(null);
  };

  const handleSourceChange = (nextSourceId) => {
    setSourceSizeId(nextSourceId);
    const allowed = getValidTargetSizes(nextSourceId);
    if (!allowed.some((t) => t.id === targetSizeId)) {
      const preferred =
        allowed.find((t) => t.id === `${getIsoSize(nextSourceId).series}4`) || allowed[0];
      if (preferred) setTargetSizeId(preferred.id);
    }
    setOutput(null);
  };

  const loadPdfFile = async (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      onNotify?.('يرجى اختيار ملف بصيغة PDF صالحة.', 'error');
      return;
    }

    setIsLoadingFile(true);
    setOutput(null);
    setPreviewError('');

    if (pdfJsDocRef.current) {
      const prevDoc = pdfJsDocRef.current;
      pdfJsDocRef.current = null;
      if (typeof prevDoc.destroy === 'function') {
        await Promise.resolve(prevDoc.destroy()).catch(() => {});
      }
      setPdfJsDoc(null);
    }

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const meta = await loadPdfMetadata(bytes);

      const page1 = meta.pageOrientations[0];
      const detected = detectIsoSheet(page1.width, page1.height);

      setSeries(detected.series);
      setSourceSizeId(detected.sourceSizeId);
      setTargetSizeId(detected.defaultTargetSizeId);
      setDetectedInfo(detected);
      setActivePage(1);
      setCustomName(stripPdfExtension(file.name) || 'شيت_مقطع');

      const freshFrame = createInitialFrame(
        detected.sourceSizeId,
        detected.isLandscape,
        detected.defaultTargetSizeId,
        0
      );
      setFrames([freshFrame]);
      setActiveFrameId(freshFrame.id);

      setPdfData({
        bytes,
        name: file.name,
        size: bytes.byteLength,
        pageCount: meta.pageCount,
        pageOrientations: meta.pageOrientations,
        extraMeta: `${detected.widthMm}×${detected.heightMm} مم (${detected.isLandscape ? 'أفقي' : 'عمودي'})`,
      });

      try {
        const doc = await openPdfJsDocument(bytes);
        pdfJsDocRef.current = doc;
        setPdfJsDoc(doc);
      } catch {
        setPreviewError(
          'تعذّر عرض المعاينة المرئية، لكن يمكنك تقطيع الشيت وتصديره بجودة فيكتور كاملة.'
        );
      }

      onNotify?.(
        `تم التعرف تلقائياً على مقاس ${detected.sourceSizeId} (${detected.isLandscape ? 'أفقي' : 'عمودي'}).`,
        'success'
      );
    } catch (err) {
      setPdfData(null);
      setPdfJsDoc(null);
      setDetectedInfo(null);
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsLoadingFile(false);
    }
  };

  useEffect(() => {
    if (incomingFile?.file && incomingFile.id !== lastConsumedIncomingIdRef.current) {
      lastConsumedIncomingIdRef.current = incomingFile.id;
      loadPdfFile(incomingFile.file).finally(() => onConsumeIncoming?.());
    }
  }, [incomingFile]);

  const handleFilesSelected = async (files) => {
    await loadPdfFile(files[0]);
  };

  useEffect(() => {
    let cancelled = false;
    const draw = async () => {
      if (!pdfData || !pdfJsDoc || !canvasRef.current) return;
      setIsRenderingPreview(true);
      setPreviewError('');
      try {
        await renderPdfPageToCanvas(pdfJsDoc, activePage, canvasRef.current, 760);
      } catch {
        if (!cancelled) setPreviewError('تعذّر رسم معاينة هذه الصفحة.');
      } finally {
        if (!cancelled) setIsRenderingPreview(false);
      }
    };
    draw();
    return () => {
      cancelled = true;
    };
  }, [pdfData, pdfJsDoc, activePage]);

  const handleClear = async () => {
    if (pdfJsDocRef.current) {
      const prevDoc = pdfJsDocRef.current;
      pdfJsDocRef.current = null;
      if (typeof prevDoc.destroy === 'function') {
        await Promise.resolve(prevDoc.destroy()).catch(() => {});
      }
      setPdfJsDoc(null);
    }
    setPdfData(null);
    setDetectedInfo(null);
    setOutput(null);
    setActivePage(1);
    setCustomName('شيت_مقطع');
  };

  const handleFramePointerDown = (e, frame) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();

    const container = overlayRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    setActiveFrameId(frame.id);

    const ratio = computeFloatingFrameRatio({
      sourceSizeId,
      sourceIsLandscape: isSourceLandscape,
      targetSizeId,
      cropOrientation: frame.orientation,
    });

    dragStateRef.current = {
      frameId: frame.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNormX: frame.normX,
      startNormY: frame.normY,
      containerWidth: rect.width,
      containerHeight: rect.height,
      ratioW: ratio.ratioW,
      ratioH: ratio.ratioH,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleFramePointerMove = (e) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    e.preventDefault();

    const dxNorm = (e.clientX - drag.startClientX) / drag.containerWidth;
    const dyNorm = (e.clientY - drag.startClientY) / drag.containerHeight;
    const clamped = clampFloatingFrame(
      drag.startNormX + dxNorm,
      drag.startNormY + dyNorm,
      drag.ratioW,
      drag.ratioH
    );

    setFrames((prev) =>
      prev.map((f) =>
        f.id === drag.frameId ? { ...f, normX: clamped.normX, normY: clamped.normY } : f
      )
    );
  };

  const handleFramePointerUp = (e) => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleRotateActiveFrame = () => {
    const targetId = activeFrameId || frames[0]?.id;
    if (!targetId) return;

    setFrames((prev) =>
      prev.map((f) => {
        if (f.id !== targetId) return f;
        const nextOrientation = f.orientation === 'portrait' ? 'landscape' : 'portrait';
        const ratio = computeFloatingFrameRatio({
          sourceSizeId,
          sourceIsLandscape: isSourceLandscape,
          targetSizeId,
          cropOrientation: nextOrientation,
        });
        const clamped = clampFloatingFrame(f.normX, f.normY, ratio.ratioW, ratio.ratioH);
        return {
          ...f,
          orientation: nextOrientation,
          normX: clamped.normX,
          normY: clamped.normY,
        };
      })
    );
    setOutput(null);
  };

  const handleAddFloatingFrame = () => {
    const nextFrame = createInitialFrame(
      sourceSizeId,
      isSourceLandscape,
      targetSizeId,
      frames.length
    );
    setFrames((prev) => [...prev, nextFrame]);
    setActiveFrameId(nextFrame.id);
    setOutput(null);
  };

  const handleRemoveFloatingFrame = (id) => {
    setFrames((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((f) => f.id !== id);
      if (activeFrameId === id) {
        setActiveFrameId(filtered[0]?.id || null);
      }
      return filtered;
    });
    setOutput(null);
  };

  const buildSliceJobs = () => {
    if (!pdfData) return [];

    if (mode === 'grid') {
      const pageIndices =
        gridScope === 'all' && pdfData.pageCount > 1
          ? Array.from({ length: pdfData.pageCount }, (_, idx) => idx)
          : [activePage - 1];

      return pageIndices.map((pageIndex) => {
        const pageOrient = pdfData.pageOrientations[pageIndex] || { isLandscape: true };
        const plan = computeGridTiles({
          sourceSizeId,
          targetSizeId,
          isLandscape: pageOrient.isLandscape,
          overlapMm: overlapEnabled ? overlapMm : 0,
          readingOrder,
        });
        return { pageIndex, regions: plan.tiles };
      });
    }

    const regions = frames.map((f, idx) => {
      const ratio = computeFloatingFrameRatio({
        sourceSizeId,
        sourceIsLandscape: isSourceLandscape,
        targetSizeId,
        cropOrientation: f.orientation,
      });
      return {
        tileNumber: idx + 1,
        normX: f.normX,
        normY: f.normY,
        normW: ratio.ratioW,
        normH: ratio.ratioH,
      };
    });
    return [{ pageIndex: activePage - 1, regions }];
  };

  const handleExportPdf = async () => {
    if (!pdfData) return;
    setIsProcessing(true);
    setOutput(null);
    setProgress({ percent: 5, label: 'جاري تجهيز الشيت للتقطيع الفيكتور...' });

    try {
      const jobs = buildSliceJobs();
      const res = await generateSlicedSheetPdf(pdfData.bytes, jobs, (p) => setProgress(p));
      const cleanBase = stripPdfExtension(customName.trim() || 'شيت_مقطع');
      const fileName = applyAutoSuffix(
        `${cleanBase}_${targetSizeId}.pdf`,
        Boolean(settings?.autoSuffixAP)
      );

      const summaryText =
        mode === 'grid'
          ? `تم التقطيع الشبكي بمقياس 1:1 حقيقي وبجودة فيكتور أصلية (${formatArabicPages(res.outputPageCount)} بحجم ${targetSizeId}).`
          : `تم استخراج ${formatArabicPages(res.outputPageCount)} بحجم ${targetSizeId} بمقياس 1:1 حقيقي وبجودة فيكتور أصلية.`;

      setOutput({
        bytes: res.bytes,
        name: fileName,
        pageCount: res.outputPageCount,
        targetSizeId,
        jobs,
        summaryText,
      });
      onLogActivity?.({
        toolId: 'crop-slicer',
        toolName: 'القص وتقطيع الشيتات — تقطيع الشيتات (1:1)',
        fileName,
        details: `من ${sourceSizeId} إلى ${targetSizeId} (${formatArabicPages(res.outputPageCount)})`,
      });
      await saveGeneratedOutput({
        name: fileName,
        bytes: res.bytes,
        pageCount: res.outputPageCount,
        docType: 'pdf',
        sourceTool: 'القص والشيتات',
      });
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownloadZip = async () => {
    if (!pdfData || !output?.jobs) return;
    setIsZipping(true);
    setProgress({ percent: 5, label: 'جاري تجهيز ملفات الشرائح المنفصلة...' });
    try {
      const zipRes = await generateSlicedSheetZip(
        pdfData.bytes,
        output.jobs,
        customName.trim() || 'شيت_مقطع',
        output.targetSizeId,
        (p) => setProgress(p)
      );
      const finalZipName = applyAutoSuffix(zipRes.zipName, Boolean(settings?.autoSuffixAP));
      downloadBytesDirect(zipRes.bytes, finalZipName, 'application/zip');
      onNotify?.(`بدأ تحميل الأرشيف ${finalZipName}`, 'success');
    } catch {
      onNotify?.('حدث خطأ أثناء تجهيز ملف ZIP للشرائح.', 'error');
    } finally {
      setIsZipping(false);
    }
  };

  const activeFrame = frames.find((f) => f.id === activeFrameId) || frames[0];
  const activeFrameRatio = useMemo(() => {
    if (!activeFrame) return null;
    return computeFloatingFrameRatio({
      sourceSizeId,
      sourceIsLandscape: isSourceLandscape,
      targetSizeId,
      cropOrientation: activeFrame.orientation,
    });
  }, [activeFrame, sourceSizeId, isSourceLandscape, targetSizeId]);

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="sheet-slicer-pdf-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={handleFilesSelected}
        onClear={handleClear}
        title="ارفع ملف الشيت الهندسي أو المعماري بصيغة PDF"
        subtitle="يتعرّف تلقائياً على مقاس الشيت (A0–A5 / B0–B5) ويقطعه بمقياس 1:1 حقيقي وبجودة فيكتور أصلية 100%"
      />

      {pdfData && (
        <>
          {/* Compact ISO Series & Sheet Size Bar */}
          <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
              <h2 className="text-sm sm:text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                مقاسات الشيت القياسية (ISO 216)
              </h2>
              {detectedInfo && (
                <span
                  data-testid="iso-autodetect-note"
                  className="text-xs font-bold text-emerald-600 dark:text-emerald-400 tabular-nums"
                >
                  التعرّف التلقائي: {detectedInfo.widthMm}×{detectedInfo.heightMm} مم (
                  {detectedInfo.isLandscape ? 'أفقي' : 'عمودي'}) · {detectedInfo.sourceSizeId}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-4 space-y-1.5">
                <span className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                  المجموعة القياسية
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  <button
                    type="button"
                    onClick={() => handleSeriesChange('A')}
                    className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                      series === 'A'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    مجموعة A
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSeriesChange('B')}
                    className={`px-3 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                      series === 'B'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    مجموعة B
                  </button>
                </div>
              </div>

              <div className="md:col-span-4 space-y-1.5">
                <label
                  htmlFor="source-sheet-select"
                  className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
                >
                  حجم الشيت الأصلي
                </label>
                <select
                  id="source-sheet-select"
                  value={sourceSizeId}
                  onChange={(e) => handleSourceChange(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 py-2.5 text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#E52521]"
                >
                  {sourceSizes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.id} ({s.shortMm}×{s.longMm} مم)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 space-y-1.5">
                <label
                  htmlFor="target-sheet-select"
                  className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
                >
                  حجم القص المطلوب
                </label>
                <select
                  id="target-sheet-select"
                  value={targetSizeId}
                  onChange={(e) => {
                    setTargetSizeId(e.target.value);
                    setOutput(null);
                  }}
                  className="w-full rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 py-2.5 text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#E52521]"
                >
                  {validTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} ({t.shortMm}×{t.longMm} مم)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* 2-Column Split: Preview (~65% Left on Desktop, Top on Mobile) & Settings (~35% Right) */}
          <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5">
            <div
              role="tablist"
              aria-label="وضع تقطيع الشيت"
              className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'grid'}
                onClick={() => {
                  setMode('grid');
                  setOutput(null);
                }}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                  mode === 'grid'
                    ? 'bg-[#E52521] text-white'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                <Grid3x3 className="w-4 h-4 shrink-0" />
                <span>التقسيم الشبكي الكامل</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={mode === 'floating'}
                onClick={() => {
                  setMode('floating');
                  setOutput(null);
                }}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-bold transition-colors whitespace-nowrap ${
                  mode === 'floating'
                    ? 'bg-[#E52521] text-white'
                    : 'text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                <Move className="w-4 h-4 shrink-0" />
                <span>الاقتصاص العائم (1:1)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Preview Canvas (Top on mobile, ~65% Left on desktop via lg:order-2 in RTL) */}
              <div className="lg:col-span-8 lg:order-2 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                      {mode === 'grid'
                        ? 'معاينة خطوط التقطيع وترقيم الأوراق'
                        : 'معاينة تفاعلية — اسحب إطار القص لأي موضع'}
                    </h3>
                    <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      {mode === 'grid'
                        ? 'الخطوط الحمراء المتقطعة تمثل حدود القص الفعلية بدون هوامش وبمقياس 1:1'
                        : 'أبعاد الإطار مقفلة تلقائياً بالنسبة الهندسية الحقيقية لورقة الطباعة'}
                    </p>
                  </div>

                  {pdfData.pageCount > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                        disabled={activePage <= 1}
                        aria-label="الصفحة السابقة"
                        className="p-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-[#FFFFFF] disabled:opacity-40"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      <span className="px-2 text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums">
                        صفحة {activePage} / {pdfData.pageCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActivePage((p) => Math.min(pdfData.pageCount, p + 1))}
                        disabled={activePage >= pdfData.pageCount}
                        aria-label="الصفحة التالية"
                        className="p-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-[#FFFFFF] disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative rounded-xl bg-[#FAFAFA] dark:bg-[#000000] border border-[#E5E7EB] dark:border-[#222226] p-4 flex items-center justify-center overflow-hidden min-h-[340px]">
                  {previewError ? (
                    <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">{previewError}</p>
                  ) : (
                    <div
                      ref={overlayRef}
                      dir="ltr"
                      className="relative inline-block max-w-full shadow-xl rounded overflow-hidden bg-white select-none"
                    >
                      <canvas
                        ref={canvasRef}
                        data-testid="sheet-preview-canvas"
                        className="block max-w-full h-auto max-h-[540px]"
                      />

                      {mode === 'grid' && activeGridPlan && (
                        <div
                          data-testid="sheet-grid-overlay"
                          className="pointer-events-none absolute inset-0"
                        >
                          {Array.from({ length: activeGridPlan.cols - 1 }, (_, i) => (
                            <div
                              key={`v-${i}`}
                              style={{ left: `${((i + 1) / activeGridPlan.cols) * 100}%` }}
                              className="absolute top-0 bottom-0 -translate-x-1/2 border-l-2 border-dashed border-[#E52521]"
                            />
                          ))}

                          {Array.from({ length: activeGridPlan.rows - 1 }, (_, i) => (
                            <div
                              key={`h-${i}`}
                              style={{ top: `${((i + 1) / activeGridPlan.rows) * 100}%` }}
                              className="absolute left-0 right-0 -translate-y-1/2 border-t-2 border-dashed border-[#E52521]"
                            />
                          ))}

                          {activeGridPlan.tiles.map((tile) => {
                            const cellLeft = (tile.col / activeGridPlan.cols) * 100;
                            const cellTop = (tile.row / activeGridPlan.rows) * 100;
                            const cellW = (1 / activeGridPlan.cols) * 100;
                            const cellH = (1 / activeGridPlan.rows) * 100;
                            const compactBadge = activeGridPlan.totalTiles >= 16;

                            return (
                              <div
                                key={tile.tileNumber}
                                style={{
                                  left: `${cellLeft}%`,
                                  top: `${cellTop}%`,
                                  width: `${cellW}%`,
                                  height: `${cellH}%`,
                                }}
                                className="absolute flex items-center justify-center"
                              >
                                <span
                                  className={`inline-flex items-center justify-center rounded-full bg-[#E52521] text-white font-extrabold shadow-md ring-2 ring-white/90 tabular-nums ${
                                    compactBadge ? 'w-6 h-6 text-[11px]' : 'w-8 h-8 text-xs'
                                  }`}
                                >
                                  {tile.tileNumber}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {mode === 'floating' && (
                        <div data-testid="sheet-floating-overlay" className="absolute inset-0">
                          {frames.map((frame, idx) => {
                            const ratio = computeFloatingFrameRatio({
                              sourceSizeId,
                              sourceIsLandscape: isSourceLandscape,
                              targetSizeId,
                              cropOrientation: frame.orientation,
                            });
                            const isActive = frame.id === activeFrame?.id;

                            return (
                              <div
                                key={frame.id}
                                data-testid={`floating-crop-frame-${idx + 1}`}
                                onPointerDown={(e) => handleFramePointerDown(e, frame)}
                                onPointerMove={handleFramePointerMove}
                                onPointerUp={handleFramePointerUp}
                                onPointerCancel={handleFramePointerUp}
                                style={{
                                  left: `${frame.normX * 100}%`,
                                  top: `${frame.normY * 100}%`,
                                  width: `${ratio.ratioW * 100}%`,
                                  height: `${ratio.ratioH * 100}%`,
                                  touchAction: 'none',
                                }}
                                className={`absolute cursor-grab active:cursor-grabbing rounded-sm border-2 transition-colors ${
                                  isActive
                                    ? 'border-[#E52521] bg-[#E52521]/18 shadow-[0_0_0_2px_rgba(255,255,255,0.85)] z-20'
                                    : 'border-indigo-500 bg-indigo-500/15 hover:bg-indigo-500/20 z-10'
                                }`}
                              >
                                <div className="absolute top-1 left-1 flex items-center gap-1">
                                  <span
                                    className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-extrabold text-white shadow tabular-nums ${
                                      isActive ? 'bg-[#E52521]' : 'bg-indigo-600'
                                    }`}
                                  >
                                    {idx + 1} · {targetSizeId}
                                  </span>
                                </div>

                                {frames.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRemoveFloatingFrame(frame.id);
                                    }}
                                    aria-label={`حذف الإطار ${idx + 1}`}
                                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/85 text-white hover:bg-[#E52521] flex items-center justify-center shadow"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {isRenderingPreview && (
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-30">
                          <Loader2 className="w-7 h-7 text-white animate-spin" />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Controls Panel (~35% Right on desktop) */}
              <div className="lg:col-span-4 lg:order-1 space-y-5">
                {mode === 'grid' ? (
                  <>
                    {gridSummaryText && (
                      <div
                        data-testid="grid-summary-badge"
                        className="rounded-xl border border-[#E52521]/30 bg-[#E52521]/10 px-4 py-3 text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] leading-relaxed tabular-nums"
                      >
                        {gridSummaryText}
                      </div>
                    )}

                    <div className="space-y-2">
                      <span className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                        اتجاه ترقيم الأوراق للتجميع
                      </span>
                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                        <button
                          type="button"
                          onClick={() => setReadingOrder('rtl')}
                          className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                            readingOrder === 'rtl'
                              ? 'bg-[#E52521] text-white'
                              : 'text-[#52525B] dark:text-[#A1A1AA]'
                          }`}
                        >
                          يمين ← يسار
                        </button>
                        <button
                          type="button"
                          onClick={() => setReadingOrder('ltr')}
                          className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                            readingOrder === 'ltr'
                              ? 'bg-[#E52521] text-white'
                              : 'text-[#52525B] dark:text-[#A1A1AA]'
                          }`}
                        >
                          يسار ← يمين
                        </button>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[#E5E7EB] dark:border-[#222226] space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <label
                            htmlFor="tape-overlap-toggle"
                            className="text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF] cursor-pointer"
                          >
                            تداخل للّصق بين الأوراق
                          </label>
                          <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                            الافتراضي 0 مم (بدون هوامش) للقص المتطابق تماماً.
                          </p>
                        </div>
                        <button
                          id="tape-overlap-toggle"
                          type="button"
                          role="switch"
                          aria-checked={overlapEnabled}
                          onClick={() => {
                            setOverlapEnabled((v) => !v);
                            setOutput(null);
                          }}
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            overlapEnabled ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#222226]'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                              overlapEnabled ? '-translate-x-6' : '-translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {overlapEnabled && (
                        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                          {[5, 10].map((mm) => (
                            <button
                              key={mm}
                              type="button"
                              onClick={() => {
                                setOverlapMm(mm);
                                setOutput(null);
                              }}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                                overlapMm === mm
                                  ? 'bg-[#E52521] text-white'
                                  : 'text-[#52525B] dark:text-[#A1A1AA]'
                              }`}
                            >
                              تداخل {mm} مم
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {pdfData.pageCount > 1 && (
                      <div className="pt-3 border-t border-[#E5E7EB] dark:border-[#222226] space-y-2">
                        <span className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                          نطاق التقطيع في الملف
                        </span>
                        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                          <button
                            type="button"
                            onClick={() => setGridScope('current')}
                            className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                              gridScope === 'current'
                                ? 'bg-[#E52521] text-white'
                                : 'text-[#52525B] dark:text-[#A1A1AA]'
                            }`}
                          >
                            الصفحة ({activePage})
                          </button>
                          <button
                            type="button"
                            onClick={() => setGridScope('all')}
                            className={`px-2.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                              gridScope === 'all'
                                ? 'bg-[#E52521] text-white'
                                : 'text-[#52525B] dark:text-[#A1A1AA]'
                            }`}
                          >
                            الكل ({pdfData.pageCount})
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-4 space-y-1.5 text-xs sm:text-sm">
                      <p className="font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                        إطار قص بمقياس 1:1 حقيقي ({targetSizeId})
                      </p>
                      {activeFrameRatio && (
                        <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                          {activeFrameRatio.targetWidthMm}×{activeFrameRatio.targetHeightMm} مم (
                          {activeFrame?.orientation === 'landscape' ? 'عرضي' : 'طولي'}) داخل{' '}
                          {sourceSizeId}
                        </p>
                      )}
                      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                        اسحب الإطار بالماوس أو اللمس فوق المعاينة لاختيار المنطقة المطلوبة بدقة.
                      </p>
                    </div>

                    <div className="flex flex-col gap-2.5">
                      <button
                        type="button"
                        onClick={handleRotateActiveFrame}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 transition-colors"
                      >
                        <RotateCw className="w-4 h-4 text-[#E52521]" />
                        <span>تدوير إطار القص (طولي / عرضي)</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAddFloatingFrame}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-dashed border-[#E52521]/60 text-sm font-bold text-[#E52521] hover:bg-[#E52521]/10 transition-colors"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة إطار قص آخر</span>
                      </button>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
                      <span className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                        إطارات القص المحددة ({frames.length})
                      </span>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {frames.map((frame, idx) => {
                          const isActive = frame.id === activeFrame?.id;
                          return (
                            <div
                              key={frame.id}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs transition-colors ${
                                isActive
                                  ? 'border-[#E52521] bg-[#E52521]/10 text-[#09090B] dark:text-[#FFFFFF]'
                                  : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#52525B] dark:text-[#A1A1AA]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setActiveFrameId(frame.id)}
                                className="flex-1 text-right font-bold tabular-nums"
                              >
                                إطار {idx + 1} · {targetSizeId} (
                                {frame.orientation === 'landscape' ? 'عرضي' : 'طولي'})
                              </button>
                              {frames.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFloatingFrame(frame.id)}
                                  aria-label={`حذف إطار القص ${idx + 1}`}
                                  className="p-1 rounded text-[#E52521] hover:bg-[#E52521]/10"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-[#E5E7EB] dark:border-[#222226] space-y-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sheet-output-name"
                      className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
                    >
                      اسم الملف الناتج
                    </label>
                    <div className="flex items-center rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden focus-within:ring-2 focus-within:ring-[#E52521]">
                      <input
                        id="sheet-output-name"
                        type="text"
                        value={customName}
                        onChange={(e) => setCustomName(e.target.value)}
                        placeholder="شيت_مقطع"
                        className="flex-1 bg-transparent px-3 py-2 text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF] focus:outline-none min-w-0"
                      />
                      <span
                        dir="ltr"
                        className="px-2.5 py-2 text-xs font-bold text-[#A1A1AA] border-r border-[#E5E7EB] dark:border-[#222226] shrink-0"
                      >
                        _{targetSizeId}.pdf
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleExportPdf}
                    disabled={isProcessing || isZipping}
                    data-testid="sheet-export-btn"
                    className="hidden lg:inline-flex w-full items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors shadow-sm"
                  >
                    <Maximize2 className="w-4 h-4 shrink-0" />
                    <span>
                      {isProcessing
                        ? 'جاري تقطيع الشيت...'
                        : mode === 'grid'
                          ? `تقطيع وتصدير ${targetSizeId} بجودة أصلية`
                          : `استخراج ${frames.length === 1 ? 'الإطار' : `${frames.length} إطارات`} كملف PDF`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </section>

          {(isProcessing || isZipping) && (
            <ProgressBar percent={progress.percent} label={progress.label} />
          )}

          {output && (
            <section
              data-testid="sheet-output-bar"
              className="rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-[#0B1712] p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-[#09090B] dark:text-[#FFFFFF]">
                    الشيت جاهز للتحميل أو الطباعة بمقياس 1:1
                  </h3>
                  <p className="mt-0.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] flex flex-wrap items-center gap-1.5">
                    <bdi className="break-all font-medium text-[#09090B] dark:text-[#FFFFFF]">
                      {output.name}
                    </bdi>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatFileSize(output.bytes.byteLength)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                      {formatArabicPages(output.pageCount)}
                    </span>
                  </p>
                  {output.summaryText && (
                    <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                      {output.summaryText}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    openGeneratedPdfNow?.({
                      bytes: output.bytes,
                      fileName: output.name,
                      pageCount: output.pageCount,
                    })
                  }
                  data-testid="sheet-open-now-btn"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.97] transition-all whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>فتح الآن</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    shareGeneratedFile?.({
                      bytes: output.bytes,
                      fileName: output.name,
                    })
                  }
                  data-testid="sheet-share-btn"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] text-sm font-bold hover:border-[#E52521]/60 active:scale-[0.97] transition-all whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4 text-[#E52521] shrink-0" />
                  <span>مشاركة</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    openSheetPreview?.({
                      bytes: output.bytes,
                      fileName: output.name,
                      pageCount: output.pageCount,
                    })
                  }
                  data-testid="sheet-preview-pages-btn"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] text-sm font-bold hover:border-[#E52521]/60 active:scale-[0.97] transition-all whitespace-nowrap"
                >
                  <Eye className="w-4 h-4 text-[#E52521] shrink-0" />
                  <span>معاينة الصفحات</span>
                </button>

                <button
                  type="button"
                  onClick={() => downloadBytesDirect(output.bytes, output.name)}
                  data-testid="sheet-download-btn"
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#09090B] dark:bg-[#FFFFFF] text-white dark:text-[#09090B] text-sm font-bold hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>
                    تحميل PDF (<bdi>{output.name}</bdi>)
                  </span>
                </button>

                {output.pageCount > 1 && (
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    disabled={isZipping}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] text-sm font-bold hover:border-[#E52521]/60 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Archive className="w-4 h-4 text-[#E52521] shrink-0" />
                    <span>{isZipping ? 'جاري تجهيز ZIP...' : 'تحميل الشرائح منفصلة (ZIP)'}</span>
                  </button>
                )}

                <ContinueInToolDropdown
                  bytes={output.bytes}
                  fileName={output.name}
                  currentToolId="crop-slicer"
                  onSendToSplitter={() => onSendToSplitter?.(output.bytes, output.name)}
                />
              </div>
            </section>
          )}

          {/* Sticky Mobile CTA */}
          <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#222226] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isProcessing || isZipping}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors"
            >
              <Maximize2 className="w-4 h-4 shrink-0" />
              <span>
                {isProcessing
                  ? 'جاري تقطيع الشيت...'
                  : mode === 'grid'
                    ? `تقطيع وتصدير ${targetSizeId} بجودة أصلية`
                    : `استخراج ${frames.length === 1 ? 'الإطار' : `${frames.length} إطارات`} كملف PDF`}
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
