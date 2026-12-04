import React, { useEffect, useRef, useState } from 'react';
import { Crop, RotateCcw, Sparkles } from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import { loadPdfMetadata, trimPdfMargins } from '../../utils/pdfEngine.js';
import { openPdfJsDocument, renderPdfPageToCanvas } from '../../utils/pdfWorker.js';
import {
  detectCanvasWhiteMargins,
  insetsToMarginValues,
} from '../../utils/marginAutoCropEngine.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useI18n } from '../../utils/i18n.js';

const MM_TO_PT = 2.83464567;

export function TrimMarginsTool({
  incomingFile,
  onConsumeIncoming,
  onContinueInTool,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { t } = useI18n();
  const [pdfData, setPdfData] = useState(null);
  const [pdfJsDoc, setPdfJsDoc] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const [previewPageNum, setPreviewPageNum] = useState(1);
  const [pageDimsPt, setPageDimsPt] = useState({ width: 595, height: 842 });
  const [unit, setUnit] = useState('mm'); // 'mm' | 'percent'
  const [top, setTop] = useState(10);
  const [bottom, setBottom] = useState(10);
  const [left, setLeft] = useState(10);
  const [right, setRight] = useState(10);
  const [pageScope, setPageScope] = useState('all'); // 'all' | 'range'
  const [pageRange, setPageRange] = useState('');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);

  const canvasRef = useRef(null);
  const lastConsumedIncomingIdRef = useRef(null);

  useEffect(() => {
    return () => {
      try {
        pdfJsDoc?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [pdfJsDoc]);

  const loadFromBytesOrFile = async (source) => {
    if (!source) return;
    setIsLoadingFile(true);
    setOutput(null);
    try {
      let bytes;
      let name;
      if (source.bytes instanceof Uint8Array || ArrayBuffer.isView(source.bytes)) {
        bytes = source.bytes instanceof Uint8Array ? source.bytes : new Uint8Array(source.bytes.buffer);
        name = source.name || 'document.pdf';
      } else {
        if (!source.name.toLowerCase().endsWith('.pdf') && source.type !== 'application/pdf') {
          onNotify?.('يرجى اختيار ملف بصيغة PDF صالحة.', 'error');
          setIsLoadingFile(false);
          return;
        }
        const buf = await source.arrayBuffer();
        bytes = new Uint8Array(buf);
        name = source.name;
      }

      const meta = await loadPdfMetadata(bytes);
      const doc = await openPdfJsDocument(bytes);
      setPdfJsDoc(doc);
      setPdfData({ bytes, name, size: bytes.byteLength, pageCount: meta.pageCount });
      setPreviewPageNum(1);
    } catch (err) {
      setPdfData(null);
      setPdfJsDoc(null);
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsLoadingFile(false);
    }
  };

  useEffect(() => {
    if (incomingFile && incomingFile.id !== lastConsumedIncomingIdRef.current) {
      lastConsumedIncomingIdRef.current = incomingFile.id;
      const payload =
        incomingFile.bytes instanceof Uint8Array
          ? { bytes: incomingFile.bytes, name: incomingFile.name }
          : incomingFile.file;
      loadFromBytesOrFile(payload).finally(() => onConsumeIncoming?.());
    }
  }, [incomingFile]);

  // Render preview page onto canvas whenever doc or previewPageNum changes
  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      if (!pdfJsDoc || !canvasRef.current) return;
      try {
        const page = await pdfJsDoc.getPage(previewPageNum);
        const vp1 = page.getViewport({ scale: 1 });
        if (!cancelled) {
          setPageDimsPt({ width: vp1.width, height: vp1.height });
        }
        await renderPdfPageToCanvas(pdfJsDoc, previewPageNum, canvasRef.current, 420);
      } catch {
        // Ignore transient cancellation
      }
    };
    render();
    return () => {
      cancelled = true;
    };
  }, [pdfJsDoc, previewPageNum]);

  const maxSlider = unit === 'percent' ? 40 : 80;

  // Convert current trim values into overlay percentages for visual red dashed crop guides
  const topPct = Math.min(
    45,
    unit === 'percent' ? top : ((top * MM_TO_PT) / Math.max(1, pageDimsPt.height)) * 100
  );
  const bottomPct = Math.min(
    45,
    unit === 'percent' ? bottom : ((bottom * MM_TO_PT) / Math.max(1, pageDimsPt.height)) * 100
  );
  const leftPct = Math.min(
    45,
    unit === 'percent' ? left : ((left * MM_TO_PT) / Math.max(1, pageDimsPt.width)) * 100
  );
  const rightPct = Math.min(
    45,
    unit === 'percent' ? right : ((right * MM_TO_PT) / Math.max(1, pageDimsPt.width)) * 100
  );

  const handleAutoDetectMargins = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const detected = detectCanvasWhiteMargins(canvas);
    if (!detected?.hasMargins) {
      onNotify?.(t('trimAutoDetectNone'), 'info');
      return;
    }
    const vals = insetsToMarginValues(detected, pageDimsPt.width, pageDimsPt.height, unit);
    setTop(vals.top);
    setBottom(vals.bottom);
    setLeft(vals.left);
    setRight(vals.right);
    onNotify?.(t('trimAutoDetectSuccess'), 'success');
  };

  const handleTrim = async () => {
    if (!pdfData) return;
    setIsProcessing(true);
    setOutput(null);
    setProgress({ percent: 5, label: 'جاري قص الهوامش بجودة فيكتور أصلية...' });

    try {
      const res = await trimPdfMargins(
        pdfData.bytes,
        { unit, top, bottom, left, right, pageScope, pageRange },
        (p) => setProgress(p)
      );

      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}_مقصوص_الهوامش.pdf`,
        Boolean(settings?.autoSuffixAP)
      );

      setOutput({
        bytes: res.bytes,
        name: outName,
        pageCount: res.outputPageCount,
        summaryText: `تم قص هوامش ${formatArabicPages(res.croppedCount)} بجودة فيكتور أصلية 100% بدون أي فقدان للدقة.`,
      });

      onLogActivity?.({
        toolId: 'crop-slicer',
        toolName: 'القص وتقطيع الشيتات — قص الهوامش',
        fileName: outName,
        details: `${formatArabicPages(res.croppedCount)} (${unit === 'mm' ? 'mm' : '%'})`,
      });
      onNotify?.('تم قص الهوامش بنجاح!', 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="animate-tab-fade space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="trim-margins-pdf-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={(files) => loadFromBytesOrFile(files[0])}
        onClear={() => {
          setPdfData(null);
          setPdfJsDoc(null);
          setOutput(null);
        }}
        title="اختر ملف PDF لقص الهوامش البيضاء الزائدة بدقة"
        subtitle="قص فيكتور نقي (Lossless) مع خطوط حمراء متقطعة للمعاينة المباشرة قبل الحفظ"
      />

      {pdfData && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Live Canvas Preview with Red Dashed Visual Crop Guides */}
            <section className="lg:col-span-6 lg:order-2 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                  معاينة حدود القص
                </h2>
                {pdfData.pageCount > 1 && (
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <button
                      type="button"
                      disabled={previewPageNum <= 1}
                      onClick={() => setPreviewPageNum((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#222226] disabled:opacity-40"
                    >
                      السابق
                    </button>
                    <span className="tabular-nums text-[#52525B] dark:text-[#A1A1AA]">
                      {previewPageNum} / {pdfData.pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={previewPageNum >= pdfData.pageCount}
                      onClick={() => setPreviewPageNum((p) => Math.min(pdfData.pageCount, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-[#222226] disabled:opacity-40"
                    >
                      التالي
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#000000] p-4 flex items-center justify-center overflow-hidden">
                <div
                  data-testid="trim-preview-stage"
                  className="relative inline-block shadow-lg border border-[#D4D4D8] dark:border-[#222226] bg-white"
                >
                  <canvas ref={canvasRef} className="block max-w-full h-auto" />

                  {/* Shaded Trim Zones */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 bg-black/35"
                    style={{ height: `${topPct}%` }}
                  />
                  <div
                    className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/35"
                    style={{ height: `${bottomPct}%` }}
                  />
                  <div
                    className="pointer-events-none absolute left-0 bg-black/35"
                    style={{ top: `${topPct}%`, bottom: `${bottomPct}%`, width: `${leftPct}%` }}
                  />
                  <div
                    className="pointer-events-none absolute right-0 bg-black/35"
                    style={{ top: `${topPct}%`, bottom: `${bottomPct}%`, width: `${rightPct}%` }}
                  />

                  {/* Crisp Red Dashed Visual Crop Guide Box */}
                  <div
                    data-testid="trim-crop-guide"
                    className="pointer-events-none absolute border-2 border-dashed border-[#E52521]"
                    style={{
                      top: `${topPct}%`,
                      bottom: `${bottomPct}%`,
                      left: `${leftPct}%`,
                      right: `${rightPct}%`,
                    }}
                  />
                </div>
              </div>
            </section>

            {/* Margin Sliders & Scope Controls */}
            <section className="lg:col-span-6 lg:order-1 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                  إعدادات الهوامش
                </h2>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-0.5">
                    {[
                      { id: 'mm', label: 'mm' },
                      { id: 'percent', label: '%' },
                    ].map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          setUnit(u.id);
                          const cap = u.id === 'percent' ? 40 : 80;
                          setTop((v) => Math.min(v, cap));
                          setBottom((v) => Math.min(v, cap));
                          setLeft((v) => Math.min(v, cap));
                          setRight((v) => Math.min(v, cap));
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-colors ${
                          unit === u.id
                            ? 'bg-[#E52521] text-white'
                            : 'text-[#52525B] dark:text-[#A1A1AA]'
                        }`}
                      >
                        {u.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTop(0);
                      setBottom(0);
                      setLeft(0);
                      setRight(0);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#E52521]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>تصفير</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                data-testid="trim-auto-detect-btn"
                onClick={handleAutoDetectMargins}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E52521]/40 bg-[#E52521]/10 hover:bg-[#E52521]/15 text-xs sm:text-sm font-extrabold text-[#E52521] transition-colors"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>{t('trimAutoDetectBtn')}</span>
              </button>

              <div className="space-y-4">
                {[
                  { id: 'top', label: 'الهامش العلوي', val: top, set: setTop },
                  { id: 'bottom', label: 'الهامش السفلي', val: bottom, set: setBottom },
                  { id: 'right', label: 'الهامش الأيمن', val: right, set: setRight },
                  { id: 'left', label: 'الهامش الأيسر', val: left, set: setLeft },
                ].map((ctrl) => (
                  <div key={ctrl.id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <label htmlFor={`trim-${ctrl.id}`} className="font-bold text-[#09090B] dark:text-[#FFFFFF]">
                        {ctrl.label}
                      </label>
                      <span dir="ltr" className="font-extrabold text-[#E52521] tabular-nums">
                        {ctrl.val} {unit === 'mm' ? 'mm' : '%'}
                      </span>
                    </div>
                    <input
                      id={`trim-${ctrl.id}`}
                      type="range"
                      min={0}
                      max={maxSlider}
                      step={1}
                      value={ctrl.val}
                      onChange={(e) => ctrl.set(Number(e.target.value))}
                      className="cut-slider w-full"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  تطبيق القص على
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  {[
                    { id: 'all', label: 'جميع الصفحات' },
                    { id: 'range', label: 'نطاق صفحات محدد' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setPageScope(s.id)}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        pageScope === s.id
                          ? 'bg-[#E52521] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                {pageScope === 'range' && (
                  <input
                    type="text"
                    value={pageRange}
                    onChange={(e) => setPageRange(e.target.value)}
                    placeholder={`مثال: 1-${Math.min(5, pdfData.pageCount)}`}
                    className="w-full px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs sm:text-sm text-[#09090B] dark:text-[#FFFFFF]"
                  />
                )}
              </div>

              <button
                type="button"
                onClick={handleTrim}
                disabled={isProcessing}
                data-testid="trim-margins-run-btn"
                className="hidden lg:inline-flex w-full items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] active:scale-[0.98] disabled:opacity-45 transition-all"
              >
                <Crop className="w-5 h-5" />
                <span>{isProcessing ? 'جاري قص الهوامش...' : 'قص الهوامش الآن (فيكتور نقي)'}</span>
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
              onContinueInTool={onContinueInTool}
              onSendToSplitter={() => onSendToSplitter?.(output.bytes, output.name)}
              currentToolId="crop-slicer"
            />
          )}

          {/* Sticky Mobile CTA */}
          <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#000000]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#222226] px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={handleTrim}
              disabled={isProcessing}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.98] disabled:opacity-45 transition-all"
            >
              <Crop className="w-5 h-5" />
              <span>{isProcessing ? 'جاري قص الهوامش...' : 'قص الهوامش الآن'}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
