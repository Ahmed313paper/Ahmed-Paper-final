import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RotateCw,
  RotateCcw,
  Trash2,
  Undo2,
  ChevronRight,
  ChevronLeft,
  Check,
  Save,
  Scissors,
  CheckSquare,
  Square,
  Stamp,
  Hash,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import {
  applyPageEdits,
  loadPdfMetadata,
  parsePageRange,
} from '../../utils/pdfEngine.js';
import { openPdfJsDocument, renderPdfPageToCanvas } from '../../utils/pdfWorker.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';

const PAGES_PER_VIEW = 24;

function ThumbnailCard({
  item,
  displayPosition,
  totalVisible,
  pdfJsDoc,
  isSelected,
  isDragOver,
  onDragStartCard,
  onDragOverCard,
  onDropCard,
  onDragEndCard,
  onToggleSelect,
  onRotate,
  onToggleDelete,
  onMove,
}) {
  const canvasRef = useRef(null);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRendered(false);
    const draw = async () => {
      if (!pdfJsDoc || !canvasRef.current) return;
      try {
        await renderPdfPageToCanvas(
          pdfJsDoc,
          item.originalIndex + 1,
          canvasRef.current,
          210
        );
        if (!cancelled) setRendered(true);
      } catch {
        // Fallback placeholder stays visible
      }
    };
    draw();
    return () => {
      cancelled = true;
    };
  }, [pdfJsDoc, item.originalIndex]);

  const visualRot = ((item.rotationOffset % 360) + 360) % 360;

  return (
    <div
      draggable={!item.deleted}
      onDragStart={() => onDragStartCard?.(displayPosition)}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOverCard?.(displayPosition);
      }}
      onDrop={() => onDropCard?.(displayPosition)}
      onDragEnd={onDragEndCard}
      className={`rounded-2xl border transition-all flex flex-col overflow-hidden ${
        isDragOver
          ? 'border-[#E52521] ring-2 ring-[#E52521]/40 scale-[0.98]'
          : item.deleted
            ? 'border-[#E52521]/40 bg-red-50/40 dark:bg-[#190C0C] opacity-65'
            : isSelected
              ? 'border-[#E52521] bg-[#E52521]/5 dark:bg-[#E52521]/10 ring-1 ring-[#E52521]/40'
              : 'border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F]'
      }`}
    >
      <div className="px-2.5 py-2 flex items-center justify-between gap-1 border-b border-[#E5E7EB] dark:border-[#222226]">
        <button
          type="button"
          onClick={() => onToggleSelect(item.uid)}
          disabled={item.deleted}
          aria-label={`تحديد الصفحة ${item.originalIndex + 1}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] disabled:opacity-40"
        >
          <span
            className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
              isSelected && !item.deleted
                ? 'bg-[#E52521] border-[#E52521] text-white'
                : 'border-[#D4D4D8] dark:border-[#3F3F46]'
            }`}
          >
            {isSelected && !item.deleted && <Check className="w-3 h-3" />}
          </span>
          <span className="tabular-nums">صفحة {item.originalIndex + 1}</span>
        </button>

        {visualRot !== 0 && !item.deleted && (
          <span className="text-[11px] font-bold text-[#E52521] tabular-nums">
            {visualRot}°
          </span>
        )}
        {item.deleted && (
          <span className="text-[11px] font-bold text-[#E52521]">محذوفة</span>
        )}
      </div>

      <button
        type="button"
        onClick={() => !item.deleted && onToggleSelect(item.uid)}
        aria-label={`معاينة الصفحة ${item.originalIndex + 1}`}
        className="relative h-44 bg-[#FAFAFA] dark:bg-[#000000] flex items-center justify-center p-2.5 overflow-hidden"
      >
        <div
          className="transition-transform duration-150 max-h-full max-w-full flex items-center justify-center"
          style={{ transform: `rotate(${visualRot}deg)` }}
        >
          <canvas
            ref={canvasRef}
            className={`max-h-36 max-w-full w-auto h-auto rounded shadow-sm bg-white ${
              rendered ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>
        {!rendered && (
          <span className="absolute text-xs text-[#A1A1AA] tabular-nums">
            {item.originalIndex + 1}
          </span>
        )}
      </button>

      <div className="p-2 border-t border-[#E5E7EB] dark:border-[#222226] flex items-center justify-between gap-1 bg-[#FAFAFA] dark:bg-[#141416]">
        {item.deleted ? (
          <button
            type="button"
            onClick={() => onToggleDelete(item.uid)}
            className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-[#09090B] dark:bg-[#222226] text-white text-xs font-bold hover:opacity-90 transition-opacity"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>استعادة الصفحة</span>
          </button>
        ) : (
          <>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onMove(item.uid, -1)}
                disabled={displayPosition === 0}
                title="تحريك لليمين (تقديم)"
                aria-label={`تحريك الصفحة ${item.originalIndex + 1} لليمين`}
                className="p-1.5 rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onMove(item.uid, 1)}
                disabled={displayPosition === totalVisible - 1}
                title="تحريك لليسار (تأخير)"
                aria-label={`تحريك الصفحة ${item.originalIndex + 1} لليسار`}
                className="p-1.5 rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onRotate(item.uid, -90)}
                title="تدوير 90° يسار"
                aria-label={`تدوير الصفحة ${item.originalIndex + 1} لليسار`}
                className="p-1.5 rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRotate(item.uid, 90)}
                title="تدوير 90° يمين"
                aria-label={`تدوير الصفحة ${item.originalIndex + 1} لليمين`}
                className="p-1.5 rounded-md text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onToggleDelete(item.uid)}
                title="حذف الصفحة"
                aria-label={`حذف الصفحة ${item.originalIndex + 1}`}
                className="p-1.5 rounded-md text-[#E52521] hover:bg-[#E52521]/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function PageManagerTool({
  incomingFile,
  onConsumeIncoming,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { t } = useI18n();
  const [pdfData, setPdfData] = useState(null);
  const [pdfJsDoc, setPdfJsDoc] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const [pages, setPages] = useState([]);
  const [selectedUids, setSelectedUids] = useState(new Set());
  const [rangeInput, setRangeInput] = useState('');
  const [currentViewPage, setCurrentViewPage] = useState(1);

  const [dragCardIdx, setDragCardIdx] = useState(null);
  const [dragOverCardIdx, setDragOverCardIdx] = useState(null);

  // V2.5 Optional Page Numbers & Watermark stamps
  const [addPageNumbers, setAddPageNumbers] = useState(false);
  const [pageNumStyle, setPageNumStyle] = useState('arabic'); // 'arabic' | 'english'
  const [pageNumPos, setPageNumPos] = useState('bottom-center');
  const [addWatermark, setAddWatermark] = useState(false);
  const [watermarkText, setWatermarkText] = useState('');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.18);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);

  const pdfJsDocRef = useRef(null);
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

  const loadPdfFile = async (file) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      onNotify?.('يرجى اختيار ملف بصيغة PDF صالحة.', 'error');
      return;
    }

    setIsLoadingFile(true);
    setOutput(null);
    setSelectedUids(new Set());
    setRangeInput('');
    setCurrentViewPage(1);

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

      const initialPages = Array.from({ length: meta.pageCount }, (_, i) => ({
        uid: `p-${i}-${Date.now()}`,
        originalIndex: i,
        rotationOffset: 0,
        deleted: false,
      }));

      setPdfData({
        bytes,
        name: file.name,
        size: bytes.byteLength,
        pageCount: meta.pageCount,
      });
      setPages(initialPages);

      try {
        const doc = await openPdfJsDocument(bytes);
        pdfJsDocRef.current = doc;
        setPdfJsDoc(doc);
      } catch {
        onNotify?.('تعذّر تحميل المصغّرات المرئية، لكن يمكنك إدارة الصفحات بالأرقام.', 'info');
      }
    } catch (err) {
      setPdfData(null);
      setPages([]);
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
    setPages([]);
    setSelectedUids(new Set());
    setOutput(null);
  };

  const activePagesCount = useMemo(
    () => pages.filter((p) => !p.deleted).length,
    [pages]
  );

  const deletedCount = pages.length - activePagesCount;
  const totalViewPages = Math.max(1, Math.ceil(pages.length / PAGES_PER_VIEW));

  const visibleSlice = useMemo(() => {
    const start = (currentViewPage - 1) * PAGES_PER_VIEW;
    return pages.slice(start, start + PAGES_PER_VIEW);
  }, [pages, currentViewPage]);

  const toggleSelect = (uid) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const handleSelectRange = () => {
    if (!pages.length) return;
    const { pages: matchedNums, invalidTokens } = parsePageRange(rangeInput, pages.length);
    if (matchedNums.length === 0) {
      onNotify?.('يرجى إدخال نطاق صفحات صحيح مثل: 1-15, 22, 30-45', 'error');
      return;
    }
    const matchedSet = new Set(matchedNums);
    const nextSelected = new Set();
    for (const item of pages) {
      if (!item.deleted && matchedSet.has(item.originalIndex + 1)) {
        nextSelected.add(item.uid);
      }
    }
    setSelectedUids(nextSelected);
    if (invalidTokens.length > 0) {
      onNotify?.(
        `تم تحديد ${formatArabicPages(nextSelected.size)} وتجاهل قيم غير صالحة (${invalidTokens.join('، ')}).`,
        'info'
      );
    } else {
      onNotify?.(`تم تحديد ${formatArabicPages(nextSelected.size)}.`, 'success');
    }
  };

  const handleToggleSelectAll = () => {
    const activeUids = pages.filter((p) => !p.deleted).map((p) => p.uid);
    if (selectedUids.size >= activeUids.length && activePagesCount > 0) {
      setSelectedUids(new Set());
    } else {
      setSelectedUids(new Set(activeUids));
    }
  };

  const handleRotateOne = (uid, delta) => {
    setPages((prev) =>
      prev.map((p) =>
        p.uid === uid ? { ...p, rotationOffset: (p.rotationOffset + delta + 360) % 360 } : p
      )
    );
  };

  const handleToggleDeleteOne = (uid) => {
    setPages((prev) =>
      prev.map((p) => (p.uid === uid ? { ...p, deleted: !p.deleted } : p))
    );
    setSelectedUids((prev) => {
      const next = new Set(prev);
      next.delete(uid);
      return next;
    });
  };

  const handleMoveOne = (uid, delta) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.uid === uid);
      if (idx === -1) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
  };

  const handleBulkRotate = () => {
    if (selectedUids.size === 0) return;
    setPages((prev) =>
      prev.map((p) =>
        selectedUids.has(p.uid) && !p.deleted
          ? { ...p, rotationOffset: (p.rotationOffset + 90) % 360 }
          : p
      )
    );
    onNotify?.(`تم تدوير ${formatArabicPages(selectedUids.size)} بمقدار 90°.`, 'success');
  };

  const handleBulkDelete = () => {
    if (selectedUids.size === 0) return;
    setPages((prev) =>
      prev.map((p) => (selectedUids.has(p.uid) ? { ...p, deleted: true } : p))
    );
    setSelectedUids(new Set());
    onNotify?.('تم حذف الصفحات المحددة (يمكنك التراجع من زر الاستعادة).', 'info');
  };

  const handleUndoAllDeletes = () => {
    setPages((prev) => prev.map((p) => ({ ...p, deleted: false })));
    onNotify?.('تمت استعادة جميع الصفحات المحذوفة.', 'success');
  };

  const handleReorderCard = (fromIdx, toIdx) => {
    if (fromIdx === null || toIdx === null || fromIdx === toIdx) return;
    setPages((prev) => {
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= prev.length || toIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const savePagesList = async (targetItems, suffix = '_معدل') => {
    if (!pdfData) return;
    const validCount = targetItems.filter((p) => !p.deleted).length;
    if (validCount === 0) {
      onNotify?.('يجب أن تبقى صفحة واحدة على الأقل لحفظ الملف.', 'error');
      return;
    }

    setIsProcessing(true);
    setOutput(null);
    setProgress({ percent: 5, label: 'جاري تجهيز الملف المعدّل...' });

    try {
      const stampOptions = {
        pageNumbers: {
          enabled: addPageNumbers,
          style: pageNumStyle,
          position: pageNumPos,
        },
        watermark: {
          enabled: addWatermark,
          text: watermarkText,
          opacity: watermarkOpacity,
        },
      };
      const res = await applyPageEdits(
        pdfData.bytes,
        targetItems,
        (p) => setProgress(p),
        stampOptions
      );
      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}${suffix}.pdf`,
        Boolean(settings?.autoSuffixAP)
      );
      setOutput({
        bytes: res.bytes,
        name: outName,
        pageCount: res.outputPageCount,
        summaryText: `تم حفظ ${formatArabicPages(res.outputPageCount)} بالترتيب والتدوير المحددين.`,
      });
      onLogActivity?.({
        toolId: 'merge-organize',
        toolName: 'دمج وتنظيم الصفحات — تنظيم الصفحات',
        fileName: outName,
        details: `${formatArabicPages(res.outputPageCount)} محفوظة`,
      });
      onNotify?.(`تم إنشاء الملف بنجاح (${formatArabicPages(res.outputPageCount)}).`, 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExtractSelected = () => {
    if (selectedUids.size === 0) {
      onNotify?.('حدد الصفحات التي تريد استخراجها أولاً.', 'error');
      return;
    }
    const subset = pages.filter((p) => selectedUids.has(p.uid) && !p.deleted);
    savePagesList(subset, '_مستخرج');
  };

  const handleSaveAllChanges = () => {
    savePagesList(pages, '_معدل');
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="page-manager-pdf-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={handleFilesSelected}
        onClear={handleClear}
        title="اختر ملف PDF لإدارة صفحاته (استخراج، حذف، تدوير، وإعادة ترتيب)"
        subtitle="يعرض 24 صفحة في كل شاشة للحفاظ على سلاسة الذاكرة حتى مع الكتب الضخمة"
      />

      {pdfData && (
        <>
          <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E5E7EB] dark:border-[#222226]">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <label htmlFor="page-range-input" className="sr-only">
                  تحديد نطاق الصفحات
                </label>
                <input
                  id="page-range-input"
                  type="text"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSelectRange()}
                  placeholder="مثال: 1-15, 22, 30-45"
                  className="flex-1 min-w-[190px] max-w-sm rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 py-2 text-sm text-[#09090B] dark:text-[#FFFFFF] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-2 focus:ring-[#E52521]"
                />
                <button
                  type="button"
                  onClick={handleSelectRange}
                  className="px-4 py-2 rounded-xl bg-[#09090B] dark:bg-[#FFFFFF] text-white dark:text-[#09090B] text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  تحديد النطاق
                </button>
                <button
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs sm:text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50 transition-colors whitespace-nowrap"
                >
                  {selectedUids.size >= activePagesCount && activePagesCount > 0 ? (
                    <CheckSquare className="w-4 h-4 text-[#E52521]" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                  <span>تحديد الكل</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                <span>المتبقي: {formatArabicPages(activePagesCount)}</span>
                {selectedUids.size > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-[#E52521]">
                      المحدد: {formatArabicPages(selectedUids.size)}
                    </span>
                  </>
                )}
                {deletedCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={handleUndoAllDeletes}
                      className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold hover:underline"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>تراجع عن حذف ({deletedCount})</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExtractSelected}
                  disabled={selectedUids.size === 0 || isProcessing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Scissors className="w-4 h-4 text-[#E52521]" />
                  <span>استخراج المحدد</span>
                </button>
                <button
                  type="button"
                  onClick={handleBulkRotate}
                  disabled={selectedUids.size === 0 || isProcessing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <RotateCw className="w-4 h-4" />
                  <span>تدوير 90°</span>
                </button>
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  disabled={selectedUids.size === 0 || isProcessing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E52521]/40 text-xs sm:text-sm font-bold text-[#E52521] hover:bg-[#E52521]/10 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>حذف المحدد</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveAllChanges}
                disabled={activePagesCount === 0 || isProcessing}
                className="hidden lg:inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E52521] text-white text-xs sm:text-sm font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>حفظ الملف المعدّل ({activePagesCount} صفحة)</span>
              </button>
            </div>

            {/* V2.5 Optional Page Numbers & Custom Watermark Panel */}
            <div
              data-testid="page-manager-stamps-panel"
              className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-4 space-y-4"
            >
              <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white">
                <Stamp className="w-4 h-4 text-[#E52521]" />
                <span>{t('stampSectionTitle')}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Page Numbers */}
                <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-3.5 space-y-3">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#09090B] dark:text-white">
                      <Hash className="w-3.5 h-3.5 text-[#E52521]" />
                      {t('stampAddNumbers')}
                    </span>
                    <input
                      type="checkbox"
                      checked={addPageNumbers}
                      onChange={(e) => setAddPageNumbers(e.target.checked)}
                      data-testid="stamp-page-numbers-checkbox"
                      className="w-4 h-4 accent-[#E52521]"
                    />
                  </label>

                  {addPageNumbers && (
                    <div className="space-y-2.5 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          { id: 'arabic', label: t('stampDigitsArabic') },
                          { id: 'english', label: t('stampDigitsEnglish') },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setPageNumStyle(opt.id)}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                              pageNumStyle === opt.id
                                ? 'bg-[#E52521] text-white'
                                : 'bg-[#FAFAFA] dark:bg-[#141416] text-[#52525B] dark:text-[#A1A1AA]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: 'bottom-right', label: t('stampPosRight') },
                          { id: 'bottom-center', label: t('stampPosCenter') },
                          { id: 'bottom-left', label: t('stampPosLeft') },
                        ].map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => setPageNumPos(pos.id)}
                            className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                              pageNumPos === pos.id
                                ? 'bg-[#E52521] text-white'
                                : 'bg-[#FAFAFA] dark:bg-[#141416] text-[#52525B] dark:text-[#A1A1AA]'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Custom Text Watermark */}
                <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-3.5 space-y-3">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#09090B] dark:text-white">
                      <Stamp className="w-3.5 h-3.5 text-[#E52521]" />
                      {t('stampAddWatermark')}
                    </span>
                    <input
                      type="checkbox"
                      checked={addWatermark}
                      onChange={(e) => setAddWatermark(e.target.checked)}
                      data-testid="stamp-watermark-checkbox"
                      className="w-4 h-4 accent-[#E52521]"
                    />
                  </label>

                  {addWatermark && (
                    <div className="space-y-2.5 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
                      <input
                        type="text"
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        placeholder={t('stampWatermarkPlaceholder')}
                        data-testid="stamp-watermark-input"
                        className="w-full px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs font-bold text-[#09090B] dark:text-white focus:outline-none focus:border-[#E52521]"
                      />
                      <label className="flex items-center justify-between gap-3 text-[11px] font-bold text-[#52525B] dark:text-[#A1A1AA]">
                        <span>{t('stampOpacity')}</span>
                        <input
                          type="range"
                          min={8}
                          max={45}
                          value={Math.round(watermarkOpacity * 100)}
                          onChange={(e) => setWatermarkOpacity(Number(e.target.value) / 100)}
                          className="w-28 cut-slider"
                        />
                        <span className="tabular-nums text-[#E52521]">
                          {Math.round(watermarkOpacity * 100)}%
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-3.5">
              {visibleSlice.map((item, localIdx) => {
                const globalIdx = (currentViewPage - 1) * PAGES_PER_VIEW + localIdx;
                return (
                  <ThumbnailCard
                    key={item.uid}
                    item={item}
                    displayPosition={globalIdx}
                    totalVisible={pages.length}
                    pdfJsDoc={pdfJsDoc}
                    isSelected={selectedUids.has(item.uid)}
                    isDragOver={dragOverCardIdx === globalIdx}
                    onDragStartCard={(pos) => setDragCardIdx(pos)}
                    onDragOverCard={(pos) => setDragOverCardIdx(pos)}
                    onDropCard={(pos) => {
                      handleReorderCard(dragCardIdx, pos);
                      setDragCardIdx(null);
                      setDragOverCardIdx(null);
                    }}
                    onDragEndCard={() => {
                      setDragCardIdx(null);
                      setDragOverCardIdx(null);
                    }}
                    onToggleSelect={toggleSelect}
                    onRotate={handleRotateOne}
                    onToggleDelete={handleToggleDeleteOne}
                    onMove={handleMoveOne}
                  />
                );
              })}
            </div>

            {totalViewPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E5E7EB] dark:border-[#222226]">
                <span className="text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                  عرض الصفحات {(currentViewPage - 1) * PAGES_PER_VIEW + 1} –{' '}
                  {Math.min(currentViewPage * PAGES_PER_VIEW, pages.length)} من {pages.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentViewPage((p) => Math.max(1, p - 1))}
                    disabled={currentViewPage <= 1}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                    <span>السابق</span>
                  </button>
                  <span className="text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums px-2">
                    شاشة {currentViewPage} من {totalViewPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentViewPage((p) => Math.min(totalViewPages, p + 1))}
                    disabled={currentViewPage >= totalViewPages}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] disabled:opacity-40"
                  >
                    <span>التالي</span>
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </section>

          {isProcessing && <ProgressBar percent={progress.percent} label={progress.label} />}

          {output && (
            <OutputActionsBar
              fileName={output.name}
              bytes={output.bytes}
              pageCount={output.pageCount}
              summaryText={output.summaryText}
              onDownload={() => downloadBytesDirect(output.bytes, output.name)}
              onSendToSplitter={() => onSendToSplitter?.(output.bytes, output.name)}
            />
          )}

          {/* Sticky Mobile CTA */}
          <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#222226] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleSaveAllChanges}
              disabled={activePagesCount === 0 || isProcessing}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>حفظ الملف المعدّل ({activePagesCount} صفحة)</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
