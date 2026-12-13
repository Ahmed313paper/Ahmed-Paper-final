import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  BookOpenCheck,
  Check,
  Columns2,
  CopyCheck,
  Download,
  FileText,
  FolderPlus,
  Layers,
  Loader2,
  Printer,
  Scissors,
  Sparkles,
} from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { ToolInfoAccordion } from '../ToolInfoAccordion.jsx';
import { ContinueInToolDropdown } from '../OutputActionsBar.jsx';
import { getToolById } from '../../utils/toolsRegistry.js';
import { validateFileSignature } from '../../utils/fileSecurityValidator.js';
import { getVaultFileBytes } from '../../utils/fileVault.js';
import {
  computeBookletSheets,
  createBookletPdf,
  cropDoubleSpreadPdf,
  loadPdfMetadata,
  splitOddEvenPdf,
} from '../../utils/pdfEngine.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  formatDisplayFilename,
  formatFileSize,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';

const STUDIO_TABS = [
  { id: 'spread', label: 'تقسيم وجهين', icon: Scissors },
  { id: 'odd-even', label: 'زوجي وفردي', icon: Layers },
  { id: 'booklet', label: 'دمج ككتيّب', icon: BookOpenCheck },
];

export function PrintPrepBookletTool({
  vaultFiles = [],
  incomingFile,
  onConsumeIncoming,
  onSaveToVault,
  onOpenBytesInReader,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { saveGeneratedOutput } = useSaveGeneratedDocument();
  const tool = getToolById('print-booklet');
  const [activeTab, setActiveTab] = useState('spread'); // 'spread' | 'odd-even' | 'booklet'

  const [pdfData, setPdfData] = useState(null); // { bytes, name, size, pageCount, landscapeCount, singleCoverCount }
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  // Tab 1: Spread splitter state
  const [spreadDir, setSpreadDir] = useState(settings?.defaultDirection || 'rtl');
  const [protectSinglePages, setProtectSinglePages] = useState(true);

  // Tab 2: Odd / Even splitter state
  const [reverseEven, setReverseEven] = useState(false);
  const [equalizeWithBlank, setEqualizeWithBlank] = useState(true);

  // Tab 3: Booklet imposition state
  const [bookletDir, setBookletDir] = useState(settings?.defaultDirection || 'rtl');
  const [subtleMargin, setSubtleMargin] = useState(true);

  // Execution & outputs
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [spreadOutput, setSpreadOutput] = useState(null); // { bytes, name, pageCount, summaryText, saved }
  const [oddEvenOutput, setOddEvenOutput] = useState(null); // { oddBytes, oddName, oddCount, evenBytes, evenName, evenCount, saved }
  const [bookletOutput, setBookletOutput] = useState(null); // { bytes, name, pageCount, sheetCount, blankPagesAdded, saved }
  const [isSavingVault, setIsSavingVault] = useState(false);

  const lastConsumedIncomingIdRef = useRef(null);

  const libraryPdfFiles = useMemo(
    () =>
      (Array.isArray(vaultFiles) ? vaultFiles : []).filter((f) => {
        const type = f?.docType || 'pdf';
        return type === 'pdf' || String(f?.name || '').toLowerCase().endsWith('.pdf');
      }),
    [vaultFiles]
  );

  const clearOutputs = () => {
    setSpreadOutput(null);
    setOddEvenOutput(null);
    setBookletOutput(null);
  };

  const loadBytesIntoStudio = async (rawBytes, rawName) => {
    const safeBytes = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
    const meta = await loadPdfMetadata(safeBytes);
    let singleCoverCount = 0;
    let wideSpreadCount = 0;
    for (const p of meta.pageOrientations || []) {
      if (p.width <= p.height * 1.1) singleCoverCount++;
      else wideSpreadCount++;
    }

    setPdfData({
      bytes: safeBytes,
      name: rawName || 'document.pdf',
      size: safeBytes.byteLength,
      pageCount: meta.pageCount,
      landscapeCount: wideSpreadCount,
      singleCoverCount,
      extraMeta:
        wideSpreadCount > 0
          ? `${wideSpreadCount} صفحة مزدوجة`
          : 'صفحات مفردة جاهزة للطباعة',
    });
  };

  const handleFilesSelected = async (files) => {
    const file = files?.[0];
    if (!file) return;
    setIsLoadingFile(true);
    clearOutputs();
    try {
      const sig = await validateFileSignature(file, 'pdf');
      if (!sig.valid) {
        onNotify?.('يرجى اختيار ملف PDF صالح وغير تالف.', 'error');
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      await loadBytesIntoStudio(bytes, file.name);
    } catch (err) {
      setPdfData(null);
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsLoadingFile(false);
    }
  };

  const handleSelectVaultFile = async (fileMeta) => {
    if (!fileMeta || isLoadingFile) return;
    setIsLoadingFile(true);
    clearOutputs();
    try {
      let bytes = null;
      if (fileMeta.sourceType === 'linked' && fileMeta.fileHandle) {
        const f = await fileMeta.fileHandle.getFile();
        bytes = new Uint8Array(await f.arrayBuffer());
      } else {
        bytes = await getVaultFileBytes(fileMeta.id);
      }
      if (!bytes || bytes.byteLength === 0) {
        onNotify?.('تعذّر قراءة هذا الملف من المكتبة.', 'error');
        return;
      }
      await loadBytesIntoStudio(bytes, fileMeta.name);
    } catch (err) {
      setPdfData(null);
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsLoadingFile(false);
    }
  };

  useEffect(() => {
    if (!incomingFile || incomingFile.id === lastConsumedIncomingIdRef.current) return;
    lastConsumedIncomingIdRef.current = incomingFile.id;
    if (incomingFile.subTab && ['spread', 'odd-even', 'booklet'].includes(incomingFile.subTab)) {
      setActiveTab(incomingFile.subTab);
    }
    const loadIncoming = async () => {
      setIsLoadingFile(true);
      clearOutputs();
      try {
        if (incomingFile.bytes instanceof Uint8Array) {
          await loadBytesIntoStudio(incomingFile.bytes, incomingFile.name || 'document.pdf');
        } else if (incomingFile.file) {
          await handleFilesSelected([incomingFile.file]);
        }
      } catch (err) {
        onNotify?.(getFriendlyPdfError(err), 'error');
      } finally {
        setIsLoadingFile(false);
        onConsumeIncoming?.();
      }
    };
    loadIncoming();
  }, [incomingFile]);

  const handleClear = () => {
    setPdfData(null);
    clearOutputs();
  };

  // Tab 1 Execution: Spread Splitter
  const handleRunSpreadSplit = async () => {
    if (!pdfData || isProcessing) return;
    setIsProcessing(true);
    setSpreadOutput(null);
    setProgress({ percent: 8, label: 'جاري تجهيز الصفحات المزدوجة للتقسيم...' });
    try {
      const res = await cropDoubleSpreadPdf(
        pdfData.bytes,
        {
          direction: spreadDir,
          protectPortrait: protectSinglePages,
          portraitMaxRatio: 1.1,
          splitPercent: 50,
        },
        (p) => setProgress(p)
      );
      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}_مقسم.pdf`,
        Boolean(settings?.autoSuffixAP)
      );
      setSpreadOutput({
        bytes: res.bytes,
        name: outName,
        pageCount: res.outputPageCount,
        summaryText: `تم تقسيم ${res.croppedCount} صفحة مزدوجة والإبقاء على ${res.keptIntactCount} صفحة مفردة (${formatArabicPages(res.outputPageCount)}).`,
        saved: true,
      });
      await saveGeneratedOutput?.({
        name: outName,
        bytes: res.bytes,
        pageCount: res.outputPageCount,
        docType: 'pdf',
        sourceTool: 'تجهيز الطباعة والكتيب',
        silent: true,
      });
      onLogActivity?.({
        toolId: 'print-booklet',
        toolName: 'تجهيز الطباعة والكتيب — تقسيم وجهين',
        fileName: outName,
        details: `${formatArabicPages(res.outputPageCount)} (${spreadDir === 'rtl' ? 'عربي RTL' : 'إنجليزي LTR'})`,
      });
      onNotify?.(`اكتمل تقسيم الصفحات بنجاح (${formatArabicPages(res.outputPageCount)}).`, 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // Tab 2 Execution: Odd / Even Duplex Splitter
  const handleRunOddEven = async () => {
    if (!pdfData || isProcessing) return;
    setIsProcessing(true);
    setOddEvenOutput(null);
    setProgress({ percent: 10, label: 'جاري فصل الصفحات الفردية والزوجية...' });
    try {
      const res = await splitOddEvenPdf(
        pdfData.bytes,
        { reverseEven, equalizeWithBlank },
        (p) => setProgress(p)
      );
      const base = stripPdfExtension(pdfData.name);
      const oddName = applyAutoSuffix(`${base}_odd.pdf`, Boolean(settings?.autoSuffixAP));
      const evenName = applyAutoSuffix(`${base}_even.pdf`, Boolean(settings?.autoSuffixAP));
      setOddEvenOutput({
        oddBytes: res.oddBytes,
        oddName,
        oddCount: res.oddPageCount,
        evenBytes: res.evenBytes,
        evenName,
        evenCount: res.evenPageCount,
        reversedEven: res.reversedEven,
        addedBlankPage: res.addedBlankPage,
        blankPosition: res.blankPosition,
        saved: true,
      });
      if (res.oddBytes?.byteLength > 0) {
        await saveGeneratedOutput?.({
          name: oddName,
          bytes: res.oddBytes,
          pageCount: res.oddPageCount,
          docType: 'pdf',
          sourceTool: 'تجهيز الطباعة والكتيب',
          silent: true,
        });
      }
      if (res.evenBytes?.byteLength > 0) {
        await saveGeneratedOutput?.({
          name: evenName,
          bytes: res.evenBytes,
          pageCount: res.evenPageCount,
          docType: 'pdf',
          sourceTool: 'تجهيز الطباعة والكتيب',
          silent: true,
        });
      }
      onLogActivity?.({
        toolId: 'print-booklet',
        toolName: 'تجهيز الطباعة والكتيب — زوجي وفردي',
        fileName: oddName,
        details: `فردي: ${res.oddPageCount} • زوجي: ${res.evenPageCount}${res.addedBlankPage ? ' (+صفحة فارغة)' : ''}${reverseEven ? ' (معكوس)' : ''}`,
      });
      onNotify?.('تم فصل الصفحات الفردية والزوجية للطباعة بنجاح.', 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // Tab 3 Execution: Booklet Maker
  const bookletPreview = useMemo(() => {
    if (!pdfData?.pageCount) return null;
    return computeBookletSheets(pdfData.pageCount, bookletDir);
  }, [pdfData, bookletDir]);

  const handleRunBooklet = async () => {
    if (!pdfData || isProcessing) return;
    setIsProcessing(true);
    setBookletOutput(null);
    setProgress({ percent: 8, label: 'جاري ترتيب الصفحات ككتيّب A4...' });
    try {
      const res = await createBookletPdf(
        pdfData.bytes,
        {
          direction: bookletDir,
          paperSize: 'A4',
          margin: subtleMargin ? 10 : 0,
        },
        (p) => setProgress(p)
      );
      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}_كتيب.pdf`,
        Boolean(settings?.autoSuffixAP)
      );
      setBookletOutput({
        bytes: res.bytes,
        name: outName,
        pageCount: res.outputPageCount,
        sheetCount: res.sheetCount,
        blankPagesAdded: res.blankPagesAdded,
        saved: true,
      });
      await saveGeneratedOutput?.({
        name: outName,
        bytes: res.bytes,
        pageCount: res.outputPageCount,
        docType: 'pdf',
        sourceTool: 'تجهيز الطباعة والكتيب',
        silent: true,
      });
      onLogActivity?.({
        toolId: 'print-booklet',
        toolName: 'تجهيز الطباعة والكتيب — دمج ككتيّب',
        fileName: outName,
        details: `${res.sheetCount} ورقة A4 (${bookletDir === 'rtl' ? 'عربي' : 'إنجليزي'})`,
      });
      onNotify?.(`تم تجهيز الكتيّب بنجاح (${res.sheetCount} ورقة على الوجهين).`, 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveSingleOutput = async (outputObj, setOutputObj) => {
    if (!outputObj?.bytes || !onSaveToVault || isSavingVault || outputObj.saved) return;
    setIsSavingVault(true);
    try {
      await onSaveToVault(outputObj.bytes, outputObj.name, {
        pathLabel: "/Ahmed's Paper/Print Prep",
        openInReader: false,
      });
      setOutputObj((prev) => (prev ? { ...prev, saved: true } : prev));
      onNotify?.('تم حفظ الملف في مكتبة التطبيق بنجاح.', 'success');
    } finally {
      setIsSavingVault(false);
    }
  };

  const handleSaveOddEvenToLibrary = async () => {
    if (!oddEvenOutput || !onSaveToVault || isSavingVault || oddEvenOutput.saved) return;
    setIsSavingVault(true);
    try {
      if (oddEvenOutput.oddBytes) {
        await onSaveToVault(oddEvenOutput.oddBytes, oddEvenOutput.oddName, {
          pathLabel: "/Ahmed's Paper/Print Prep",
          openInReader: false,
        });
      }
      if (oddEvenOutput.evenBytes) {
        await onSaveToVault(oddEvenOutput.evenBytes, oddEvenOutput.evenName, {
          pathLabel: "/Ahmed's Paper/Print Prep",
          openInReader: false,
        });
      }
      setOddEvenOutput((prev) => (prev ? { ...prev, saved: true } : prev));
      onNotify?.('تم حفظ ملفات الطباعة في مكتبة التطبيق بنجاح.', 'success');
    } finally {
      setIsSavingVault(false);
    }
  };

  const isOddTotalPages = Boolean(pdfData && pdfData.pageCount % 2 === 1);
  const willAddBlank = Boolean(isOddTotalPages && equalizeWithBlank);
  const expectedOddCount = pdfData ? Math.ceil(pdfData.pageCount / 2) : 0;
  const expectedEvenCount = pdfData
    ? Math.floor(pdfData.pageCount / 2) + (willAddBlank ? 1 : 0)
    : 0;

  return (
    <div dir="rtl" className="ui-chrome space-y-6 pb-8">
      {/* Studio Mode Switcher Tabs */}
      <div
        role="tablist"
        aria-label="أوضاع تجهيز الطباعة والكتيب"
        className="select-none flex items-center gap-2.5 px-4 py-1.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] max-w-full overflow-x-auto no-scrollbar"
      >
        {STUDIO_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`print-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] px-2.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                isActive
                  ? 'bg-[#E52521] text-white shadow-sm'
                  : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* File Upload Zone (Device) */}
      <UploadZone
        inputId="print-booklet-pdf-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={handleFilesSelected}
        onClear={handleClear}
        title="اختر ملف PDF من جهازك أو من مكتبة التطبيق بالأسفل"
        subtitle="تتم جميع عمليات التقسيم والكتيّب محلياً بالكامل بجودة فيكتور أصلية بدون رفع أي ملفات"
      />

      {/* Library Quick Picker (shown when no file loaded yet) */}
      {!pdfData && libraryPdfFiles.length > 0 && (
        <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#E52521]" />
              <span>أو اختر ملف PDF من مكتبة التطبيق</span>
            </h2>
            <span className="text-[11px] font-bold text-[#71717A] tabular-nums">
              {libraryPdfFiles.length} ملف
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-0.5">
            {libraryPdfFiles.slice(0, 12).map((file) => (
              <button
                key={file.id}
                type="button"
                disabled={isLoadingFile}
                onClick={() => handleSelectVaultFile(file)}
                className="flex items-center gap-3 p-3 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#E52521]/60 text-start transition-colors"
              >
                <span className="w-9 h-9 rounded-lg bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] truncate">
                    <bdi>{file.name}</bdi>
                  </span>
                  <span className="block text-[11px] text-[#71717A] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                    {formatFileSize(file.size || 0)}
                    {file.pageCount ? ` • ${formatArabicPages(file.pageCount)}` : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Active Studio Configuration Panel */}
      {pdfData && (
        <>
          {/* TAB 1: Two-Page Spread Splitter */}
          {activeTab === 'spread' && (
            <section
              data-testid="print-panel-spread"
              className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5 animate-tab-fade"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <div>
                  <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                    تقسيم الصفحات المزدوجة (وجهين إلى مفردة)
                  </h2>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    يقص كل صفحة أفقية عريضة من المنتصف بدقة إلى صفحتين متتاليتين.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold text-[#09090B] dark:text-white tabular-nums">
                  {pdfData.landscapeCount > 0
                    ? `${pdfData.landscapeCount} صفحة مزدوجة`
                    : 'كل الصفحات مفردة'}
                </span>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  اتجاه القراءة والترتيب
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  <button
                    type="button"
                    onClick={() => setSpreadDir('rtl')}
                    className={`px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      spreadDir === 'rtl'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    عربي (RTL — اليمين ثم اليسار)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpreadDir('ltr')}
                    className={`px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      spreadDir === 'ltr'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    إنجليزي (LTR — اليسار ثم اليمين)
                  </button>
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <div className="min-w-0">
                  <label
                    htmlFor="print-protect-covers"
                    className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] cursor-pointer"
                  >
                    استثناء الصفحات المفردة (الغلاف)
                  </label>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    يتجاهل تقسيم الصفحات العمودية أو المفردة (مثل صفحة الغلاف) ويُبقيها كما هي.
                  </p>
                </div>
                <button
                  id="print-protect-covers"
                  type="button"
                  role="switch"
                  aria-checked={protectSinglePages}
                  onClick={() => setProtectSinglePages((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    protectSinglePages ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#27272A]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                      protectSinglePages ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                data-testid="run-spread-split-btn"
                onClick={handleRunSpreadSplit}
                disabled={isProcessing}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold hover:bg-[#C81E1A] active:scale-[0.985] disabled:opacity-45 transition-all"
              >
                {isProcessing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Scissors className="w-5 h-5" />
                )}
                <span>{isProcessing ? 'جاري تقسيم الصفحات...' : 'تقسيم وحفظ الصفحات'}</span>
              </button>
            </section>
          )}

          {/* TAB 2: Odd / Even Duplex Splitter */}
          {activeTab === 'odd-even' && (
            <section
              data-testid="print-panel-odd-even"
              className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5 animate-tab-fade"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <div>
                  <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                    فصل الفردي والزوجي للطباعة على الوجهين
                  </h2>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    يُنشئ ملفين منفصلين: ملف الصفحات الفردية وملف الصفحات الزوجية للطابعات أحادية الوجه.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-3.5">
                  <span className="block text-[11px] font-bold text-[#71717A] dark:text-[#A1A1AA]">
                    الصفحات الفردية (1, 3, 5...)
                  </span>
                  <span className="mt-1 block text-base font-black text-[#09090B] dark:text-[#FFFFFF] tabular-nums">
                    {formatArabicPages(expectedOddCount)}
                  </span>
                </div>
                <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-3.5">
                  <span className="block text-[11px] font-bold text-[#71717A] dark:text-[#A1A1AA]">
                    الصفحات الزوجية (2, 4, 6...)
                  </span>
                  <span className="mt-1 block text-base font-black text-[#09090B] dark:text-[#FFFFFF] tabular-nums">
                    {expectedEvenCount > 0 ? formatArabicPages(expectedEvenCount) : 'لا توجد صفحات زوجية'}
                  </span>
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <div className="min-w-0">
                  <label
                    htmlFor="print-reverse-even"
                    className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] cursor-pointer"
                  >
                    عكس ترتيب الصفحات الزوجية
                  </label>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    مفيد عند إعادة إدخال الورق المطبوع مقلوباً في درج الطابعة دون الحاجة لإعادة ترتيبه يدوياً.
                  </p>
                </div>
                <button
                  id="print-reverse-even"
                  type="button"
                  role="switch"
                  aria-checked={reverseEven}
                  onClick={() => setReverseEven((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    reverseEven ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#27272A]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                      reverseEven ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <div className="min-w-0">
                  <label
                    htmlFor="print-equalize-blank"
                    className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] cursor-pointer"
                  >
                    إضافة صفحة فارغة لمساواة الملفين
                  </label>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    عندما يكون عدد الصفحات فردياً، تُضاف صفحة فارغة لملف الزوجي لمنع ترحيل الصفحات عند قلب الورق
                  </p>
                </div>
                <button
                  id="print-equalize-blank"
                  type="button"
                  role="switch"
                  aria-checked={equalizeWithBlank}
                  data-testid="print-equalize-blank-toggle"
                  onClick={() => setEqualizeWithBlank((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    equalizeWithBlank ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#27272A]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                      equalizeWithBlank ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Live Page-Count Preview Banner */}
              <div
                data-testid="odd-even-live-preview"
                className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 py-2.5 text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums"
              >
                {!isOddTotalPages ? (
                  <span>عدد الصفحات زوجي — الملفان متساويان تلقائياً</span>
                ) : equalizeWithBlank ? (
                  <span>
                    الفردي: {expectedOddCount} صفحة • الزوجي: {expectedEvenCount} صفحة (
                    {reverseEven
                      ? 'تشمل صفحة فارغة في البداية'
                      : 'تشمل صفحة فارغة في النهاية'}
                    )
                  </span>
                ) : (
                  <span className="text-[#52525B] dark:text-[#A1A1AA]">
                    الفردي: {expectedOddCount} صفحة • الزوجي: {expectedEvenCount} صفحة (بدون إضافة صفحة فارغة)
                  </span>
                )}
              </div>

              <button
                type="button"
                data-testid="run-odd-even-btn"
                onClick={handleRunOddEven}
                disabled={isProcessing}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold hover:bg-[#C81E1A] active:scale-[0.985] disabled:opacity-45 transition-all"
              >
                {isProcessing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Layers className="w-5 h-5" />
                )}
                <span>{isProcessing ? 'جاري فصل الملف...' : 'فصل إلى فردي وزوجي'}</span>
              </button>
            </section>
          )}

          {/* TAB 3: Booklet Imposition Maker */}
          {activeTab === 'booklet' && (
            <section
              data-testid="print-panel-booklet"
              className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5 animate-tab-fade"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <div>
                  <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                    دمج وتنسيق ككتيّب للطباعة (A4 أفقي)
                  </h2>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                    يرتب الصفحات بنظام الكتيّب المثني (Saddle-Stitch) على ورق A4 أفقي جاهز للطباعة على الوجهين والتدبيس من المنتصف.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  اتجاه تجليد الكتيّب
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1.5 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  <button
                    type="button"
                    onClick={() => setBookletDir('rtl')}
                    className={`px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      bookletDir === 'rtl'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    عربي (RTL — تجليد من اليمين)
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookletDir('ltr')}
                    className={`px-3.5 py-2.5 rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      bookletDir === 'ltr'
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    إنجليزي (LTR — تجليد من اليسار)
                  </button>
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-[#E5E7EB] dark:border-[#222226]">
                <div className="min-w-0">
                  <label
                    htmlFor="print-booklet-margin"
                    className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] cursor-pointer"
                  >
                    هوامش أمان خفيفة للطباعة
                  </label>
                  <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                    يحافظ على مسافة أمان مريحة حول الحواف حتى لا يقصّ إطار الطابعة أطراف النص.
                  </p>
                </div>
                <button
                  id="print-booklet-margin"
                  type="button"
                  role="switch"
                  aria-checked={subtleMargin}
                  onClick={() => setSubtleMargin((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    subtleMargin ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#27272A]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                      subtleMargin ? '-translate-x-6' : '-translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {bookletPreview && (
                <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                    <Printer className="w-4 h-4 text-[#E52521] shrink-0" />
                    <span className="tabular-nums">
                      عدد الأوراق المطلوبة للطباعة على الوجهين: {bookletPreview.sheets.length} ورقة
                    </span>
                  </div>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                    إجمالي أوجه PDF الناتجة: {bookletPreview.sheets.length * 2} وجهاً بمقاس A4 أفقي
                    {bookletPreview.blankPagesAdded > 0
                      ? ` (مع إضافة ${bookletPreview.blankPagesAdded} صفحة فارغة تلقائياً لإكمال مضاعفات 4).`
                      : '.'}
                  </p>
                </div>
              )}

              <button
                type="button"
                data-testid="run-booklet-btn"
                onClick={handleRunBooklet}
                disabled={isProcessing}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold hover:bg-[#C81E1A] active:scale-[0.985] disabled:opacity-45 transition-all"
              >
                {isProcessing ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <BookOpenCheck className="w-5 h-5" />
                )}
                <span>{isProcessing ? 'جاري إنشاء الكتيّب...' : 'إنشاء ملف الكتيّب الآن'}</span>
              </button>
            </section>
          )}

          {isProcessing && <ProgressBar percent={progress.percent} label={progress.label} />}

          {/* TAB 1 OUTPUT */}
          {activeTab === 'spread' && spreadOutput && (
            <div
              data-testid="spread-output-card"
              className="animate-tab-fade rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-[#0B1712] p-5 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  <span>ملف الصفحات المقسّمة جاهز</span>
                </h3>
                <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA]">
                  <bdi className="font-bold text-[#09090B] dark:text-white">
                    {formatDisplayFilename(spreadOutput.name, 40)}
                  </bdi>{' '}
                  · {formatFileSize(spreadOutput.bytes.byteLength)} ·{' '}
                  {formatArabicPages(spreadOutput.pageCount)}
                </p>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                  {spreadOutput.summaryText}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {onSaveToVault && (
                  <button
                    type="button"
                    onClick={() => handleSaveSingleOutput(spreadOutput, setSpreadOutput)}
                    disabled={isSavingVault || spreadOutput.saved}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                      spreadOutput.saved
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#E52521] hover:bg-[#C81E1A] text-white'
                    }`}
                  >
                    {spreadOutput.saved ? <Check className="w-4 h-4" /> : <FolderPlus className="w-4 h-4" />}
                    <span>{spreadOutput.saved ? 'تم الحفظ في المكتبة' : 'حفظ في المكتبة'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => downloadBytesDirect(spreadOutput.bytes, spreadOutput.name)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-xs sm:text-sm font-bold hover:opacity-90 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل PDF</span>
                </button>

                {onOpenBytesInReader && (
                  <button
                    type="button"
                    onClick={() => onOpenBytesInReader(spreadOutput.bytes, spreadOutput.name)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#27272A] bg-white dark:bg-[#141416] text-[#09090B] dark:text-white text-xs sm:text-sm font-bold hover:border-[#E52521]/60 transition-colors"
                  >
                    <BookOpen className="w-4 h-4 text-[#E52521]" />
                    <span>فتح في القارئ</span>
                  </button>
                )}

                <ContinueInToolDropdown
                  bytes={spreadOutput.bytes}
                  fileName={spreadOutput.name}
                  currentToolId="print-booklet"
                />
              </div>
            </div>
          )}

          {/* TAB 2 OUTPUT (Odd & Even Dual Files) */}
          {activeTab === 'odd-even' && oddEvenOutput && (
            <div
              data-testid="odd-even-output-card"
              className="animate-tab-fade rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-[#0B1712] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF] flex items-center gap-2">
                    <CopyCheck className="w-4 h-4 text-emerald-500" />
                    <span>تم فصل ملفات الطباعة على الوجهين</span>
                  </h3>
                  <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5 tabular-nums">
                    الفردية: {formatArabicPages(oddEvenOutput.oddCount)} · الزوجية:{' '}
                    {oddEvenOutput.evenCount > 0
                      ? `${formatArabicPages(oddEvenOutput.evenCount)}${
                          oddEvenOutput.addedBlankPage
                            ? oddEvenOutput.blankPosition === 'start'
                              ? ' (تشمل صفحة فارغة في البداية)'
                              : ' (تشمل صفحة فارغة في النهاية)'
                            : ''
                        }${oddEvenOutput.reversedEven ? ' (معكوسة)' : ''}`
                      : 'لا توجد'}
                  </p>
                </div>

                {onSaveToVault && (
                  <button
                    type="button"
                    onClick={handleSaveOddEvenToLibrary}
                    disabled={isSavingVault || oddEvenOutput.saved}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                      oddEvenOutput.saved
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#E52521] hover:bg-[#C81E1A] text-white'
                    }`}
                  >
                    {oddEvenOutput.saved ? <Check className="w-4 h-4" /> : <FolderPlus className="w-4 h-4" />}
                    <span>{oddEvenOutput.saved ? 'تم الحفظ في المكتبة' : 'حفظ الكل في المكتبة'}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Odd Card */}
                {oddEvenOutput.oddBytes && (
                  <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-[#09090B] dark:text-white">
                        الصفحات الفردية
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#E52521]/10 text-[#E52521] text-xs font-bold tabular-nums">
                        {formatArabicPages(oddEvenOutput.oddCount)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                      <bdi>{oddEvenOutput.oddName}</bdi> · {formatFileSize(oddEvenOutput.oddBytes.byteLength)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadBytesDirect(oddEvenOutput.oddBytes, oddEvenOutput.oddName)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-xs font-bold hover:opacity-90"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تنزيل</span>
                      </button>
                      {onOpenBytesInReader && (
                        <button
                          type="button"
                          onClick={() => onOpenBytesInReader(oddEvenOutput.oddBytes, oddEvenOutput.oddName)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#27272A] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-[#E52521]" />
                          <span>معاينة</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Even Card */}
                {oddEvenOutput.evenBytes ? (
                  <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-extrabold text-[#09090B] dark:text-white">
                        الصفحات الزوجية
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[#E52521]/10 text-[#E52521] text-xs font-bold tabular-nums">
                        {formatArabicPages(oddEvenOutput.evenCount)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#71717A] dark:text-[#A1A1AA] truncate">
                      <bdi>{oddEvenOutput.evenName}</bdi> · {formatFileSize(oddEvenOutput.evenBytes.byteLength)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => downloadBytesDirect(oddEvenOutput.evenBytes, oddEvenOutput.evenName)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-xs font-bold hover:opacity-90"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>تنزيل</span>
                      </button>
                      {onOpenBytesInReader && (
                        <button
                          type="button"
                          onClick={() => onOpenBytesInReader(oddEvenOutput.evenBytes, oddEvenOutput.evenName)}
                          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#27272A] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-[#E52521]" />
                          <span>معاينة</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 flex items-center justify-center text-center">
                    <p className="text-xs font-semibold text-[#71717A] dark:text-[#A1A1AA]">
                      يحتوي المستند على صفحة واحدة فقط، لذلك لا توجد صفحات زوجية.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3 OUTPUT (Booklet) */}
          {activeTab === 'booklet' && bookletOutput && (
            <div
              data-testid="booklet-output-card"
              className="animate-tab-fade rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-[#0B1712] p-5 space-y-4"
            >
              <div className="space-y-1">
                <h3 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF] flex items-center gap-2">
                  <Columns2 className="w-4 h-4 text-emerald-500" />
                  <span>ملف الكتيّب A4 جاهز للطباعة</span>
                </h3>
                <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA]">
                  <bdi className="font-bold text-[#09090B] dark:text-white">
                    {formatDisplayFilename(bookletOutput.name, 40)}
                  </bdi>{' '}
                  · {formatFileSize(bookletOutput.bytes.byteLength)} ·{' '}
                  {bookletOutput.sheetCount} ورقة ({formatArabicPages(bookletOutput.pageCount)})
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {onSaveToVault && (
                  <button
                    type="button"
                    onClick={() => handleSaveSingleOutput(bookletOutput, setBookletOutput)}
                    disabled={isSavingVault || bookletOutput.saved}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                      bookletOutput.saved
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#E52521] hover:bg-[#C81E1A] text-white'
                    }`}
                  >
                    {bookletOutput.saved ? <Check className="w-4 h-4" /> : <FolderPlus className="w-4 h-4" />}
                    <span>{bookletOutput.saved ? 'تم الحفظ في المكتبة' : 'حفظ في المكتبة'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => downloadBytesDirect(bookletOutput.bytes, bookletOutput.name)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-xs sm:text-sm font-bold hover:opacity-90 transition-all"
                >
                  <Download className="w-4 h-4" />
                  <span>تنزيل PDF</span>
                </button>

                {onOpenBytesInReader && (
                  <button
                    type="button"
                    onClick={() => onOpenBytesInReader(bookletOutput.bytes, bookletOutput.name)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#27272A] bg-white dark:bg-[#141416] text-[#09090B] dark:text-white text-xs sm:text-sm font-bold hover:border-[#E52521]/60 transition-colors"
                  >
                    <BookOpen className="w-4 h-4 text-[#E52521]" />
                    <span>فتح في القارئ</span>
                  </button>
                )}

                <ContinueInToolDropdown
                  bytes={bookletOutput.bytes}
                  fileName={bookletOutput.name}
                  currentToolId="print-booklet"
                />
              </div>
            </div>
          )}
        </>
      )}

      {tool && <ToolInfoAccordion tool={tool} />}
    </div>
  );
}

export default PrintPrepBookletTool;
