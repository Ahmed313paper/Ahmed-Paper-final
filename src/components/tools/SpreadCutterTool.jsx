import React, { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  ChevronRight,
  ChevronLeft,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import { cropDoubleSpreadPdf, loadPdfMetadata } from '../../utils/pdfEngine.js';
import { openPdfJsDocument, renderPdfPageToCanvas } from '../../utils/pdfWorker.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';

export function SpreadCutterTool({
  incomingFile,
  onConsumeIncoming,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const [pdfData, setPdfData] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const [direction, setDirection] = useState(settings?.defaultDirection || 'rtl');
  const [protectPortrait, setProtectPortrait] = useState(true);
  const [excludeFirst, setExcludeFirst] = useState(false);
  const [excludeLast, setExcludeLast] = useState(false);
  const [splitPercent, setSplitPercent] = useState(50);

  const [previewPage, setPreviewPage] = useState(1);
  const [isRenderingPreview, setIsRenderingPreview] = useState(false);
  const [previewError, setPreviewError] = useState('');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);
  const [pdfJsDoc, setPdfJsDoc] = useState(null);

  const canvasRef = useRef(null);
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

      setPdfData({
        bytes,
        name: file.name,
        size: bytes.byteLength,
        pageCount: meta.pageCount,
        landscapeCount: meta.landscapeCount,
        firstLandscapePage: meta.firstLandscapePage,
        pageOrientations: meta.pageOrientations,
        extraMeta:
          meta.landscapeCount > 0
            ? `${meta.landscapeCount} صفحة مزدوجة أفقية`
            : 'لا توجد صفحات أفقية',
      });
      setPreviewPage(meta.firstLandscapePage);

      try {
        const doc = await openPdfJsDocument(bytes);
        pdfJsDocRef.current = doc;
        setPdfJsDoc(doc);
      } catch {
        setPreviewError('تعذّر عرض المعاينة المرئية، لكن يمكنك إتمام القص بشكل طبيعي.');
      }
    } catch (err) {
      setPdfData(null);
      setPdfJsDoc(null);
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
    const render = async () => {
      if (!pdfData || !pdfJsDoc || !canvasRef.current) return;
      setIsRenderingPreview(true);
      setPreviewError('');
      try {
        await renderPdfPageToCanvas(pdfJsDoc, previewPage, canvasRef.current, 680);
      } catch {
        if (!cancelled) {
          setPreviewError('تعذّر رسم معاينة هذه الصفحة.');
        }
      } finally {
        if (!cancelled) setIsRenderingPreview(false);
      }
    };
    render();
    return () => {
      cancelled = true;
    };
  }, [pdfData, pdfJsDoc, previewPage]);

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
    setOutput(null);
    setSplitPercent(50);
  };

  const handleCrop = async () => {
    if (!pdfData) return;
    setIsProcessing(true);
    setOutput(null);
    setProgress({ percent: 5, label: 'جاري تجهيز الصفحات للقص...' });

    try {
      const res = await cropDoubleSpreadPdf(
        pdfData.bytes,
        {
          direction,
          protectPortrait,
          excludeFirst,
          excludeLast,
          splitPercent,
        },
        (p) => setProgress(p)
      );

      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}_مقصوص.pdf`,
        Boolean(settings?.autoSuffixAP)
      );
      setOutput({
        bytes: res.bytes,
        name: outName,
        pageCount: res.outputPageCount,
        summaryText: `تم قص ${res.croppedCount} صفحة مزدوجة والإبقاء على ${res.keptIntactCount} صفحة مفردة دون قص.`,
      });
      onLogActivity?.({
        toolId: 'crop-slicer',
        toolName: 'القص وتقطيع الشيتات — قص الصفحات المزدوجة',
        fileName: outName,
        details: `${formatArabicPages(res.outputPageCount)} (${direction === 'rtl' ? 'عربي' : 'إنجليزي'})`,
      });
      onNotify?.(
        `اكتمل قص الملف بنجاح (${formatArabicPages(res.outputPageCount)}).`,
        'success'
      );
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const currentOrientation = pdfData?.pageOrientations?.[previewPage - 1];
  const isCurrentPortraitProtected =
    Boolean(currentOrientation && !currentOrientation.isLandscape && protectPortrait) ||
    (excludeFirst && previewPage === 1) ||
    (excludeLast && pdfData && previewPage === pdfData.pageCount);

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="cutter-pdf-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={handleFilesSelected}
        onClear={handleClear}
        title="اختر ملف PDF بصفحات مزدوجة (صفحتين في كل ورقة)"
        subtitle="يقوم بفصل كل ورقة أفقية إلى صفحتين مفردتين مقصوصتين فعلياً وآمنتين تماماً للطباعة"
      />

      {pdfData && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Preview Canvas first on mobile, Left ~60% on desktop */}
            <section className="lg:col-span-7 lg:order-2 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <div>
                  <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                    معاينة وضبط خط القص
                  </h2>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    حرّك مؤشر القص لضبط الخط الأحمر بدقة عند منتصف الكتاب
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                    disabled={previewPage <= 1}
                    aria-label="الصفحة السابقة"
                    className="p-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50 disabled:opacity-40"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="px-2.5 text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums">
                    {previewPage} / {pdfData.pageCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewPage((p) => Math.min(pdfData.pageCount, p + 1))}
                    disabled={previewPage >= pdfData.pageCount}
                    aria-label="الصفحة التالية"
                    className="p-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {isCurrentPortraitProtected && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                  هذه الصفحة مستثناة أو عمودية (غلاف/صفحة مفردة) — سيتم نسخها كما هي دون قص.
                </div>
              )}

              <div className="relative rounded-xl bg-[#FAFAFA] dark:bg-[#000000] border border-[#E5E7EB] dark:border-[#222226] p-4 flex items-center justify-center overflow-hidden min-h-[280px]">
                {previewError ? (
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">{previewError}</p>
                ) : (
                  <div
                    dir="ltr"
                    className="relative inline-block max-w-full shadow-lg rounded overflow-hidden bg-white"
                  >
                    <canvas
                      ref={canvasRef}
                      data-testid="cutter-preview-canvas"
                      className="block max-w-full h-auto max-h-[430px]"
                    />
                    {!isCurrentPortraitProtected && (
                      <>
                        <div
                          data-testid="cut-line-overlay"
                          style={{ left: `${splitPercent}%` }}
                          className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 border-l-[3px] border-dashed border-[#E52521] shadow-[0_0_8px_rgba(229,37,33,0.6)]"
                        />
                        <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/80 text-white px-2 py-0.5 text-[11px] font-bold">
                          {direction === 'rtl' ? 'الصفحة الثانية (يسار)' : 'الصفحة الأولى (يسار)'}
                        </div>
                        <div className="pointer-events-none absolute bottom-2 right-2 rounded-lg bg-black/80 text-white px-2 py-0.5 text-[11px] font-bold">
                          {direction === 'rtl' ? 'الصفحة الأولى (يمين)' : 'الصفحة الثانية (يمين)'}
                        </div>
                      </>
                    )}
                    {isRenderingPreview && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                        <Loader2 className="w-7 h-7 text-white animate-spin" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Controls Right ~40% on desktop */}
            <section className="lg:col-span-5 lg:order-1 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5">
              <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF] pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                خيارات القص والترتيب
              </h2>

              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                  جهة القص والترتيب
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  <button
                    type="button"
                    onClick={() => setDirection('rtl')}
                    className={`px-3 py-2.5 rounded-lg text-xs font-bold transition-colors ${
                      direction === 'rtl'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    قص يمين (عربي)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection('ltr')}
                    className={`px-3 py-2.5 rounded-lg text-xs font-bold transition-colors ${
                      direction === 'ltr'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    قص يسار (إنجليزي)
                  </button>
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <div className="min-w-0">
                  <label
                    htmlFor="protect-portrait-toggle"
                    className="text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF] cursor-pointer"
                  >
                    حماية الصفحات المفردة (تلقائي)
                  </label>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    يحافظ على الصفحات العمودية مثل الغلاف دون قص.
                  </p>
                </div>
                <button
                  id="protect-portrait-toggle"
                  type="button"
                  role="switch"
                  aria-checked={protectPortrait}
                  onClick={() => setProtectPortrait((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    protectPortrait ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#222226]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                      protectPortrait ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <span className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                  استثناء يدوي
                </span>
                <label className="flex items-center gap-2.5 text-sm text-[#52525B] dark:text-[#A1A1AA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeFirst}
                    onChange={(e) => setExcludeFirst(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#E52521]"
                  />
                  <span>استثناء الصفحة الأولى (الغلاف)</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm text-[#52525B] dark:text-[#A1A1AA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeLast}
                    onChange={(e) => setExcludeLast(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#E52521]"
                  />
                  <span>استثناء الصفحة الأخيرة</span>
                </label>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="cut-line-slider"
                    className="text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]"
                  >
                    موضع خط القص
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#E52521] tabular-nums">
                      {splitPercent}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setSplitPercent(50)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#222226] text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>50%</span>
                    </button>
                  </div>
                </div>
                <div dir="ltr">
                  <input
                    id="cut-line-slider"
                    type="range"
                    min={35}
                    max={65}
                    step={0.5}
                    value={splitPercent}
                    onChange={(e) => setSplitPercent(parseFloat(e.target.value))}
                    className="w-full cut-slider cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-[#A1A1AA] tabular-nums mt-1">
                    <span>35%</span>
                    <span>50%</span>
                    <span>65%</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCrop}
                disabled={isProcessing}
                className="hidden lg:inline-flex w-full items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors"
              >
                <Scissors className="w-5 h-5" />
                <span>{isProcessing ? 'جاري القص...' : 'قص جميع الصفحات المزدوجة'}</span>
              </button>
            </section>
          </div>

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
              onClick={handleCrop}
              disabled={isProcessing}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors"
            >
              <Scissors className="w-5 h-5" />
              <span>{isProcessing ? 'جاري القص...' : 'قص جميع الصفحات المزدوجة'}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
