import React, { useEffect, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Presentation,
  Upload,
  Check,
  Download,
  Sparkles,
  Info,
} from 'lucide-react';
import { ToolInfoAccordion } from '../ToolInfoAccordion.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import { getToolById } from '../../utils/toolsRegistry.js';
import { useI18n } from '../../utils/i18n.js';
import {
  parseDocxBuffer,
  parseSpreadsheetBuffer,
  convertOfficeBlocksToPdf,
  convertPdfToDocxExact,
  convertPdfToDocxEditable,
  convertPdfToPptx,
} from '../../utils/officeEngine.js';
import { openPptxDeck } from '../../utils/pptxParser.js';
import {
  exportDocxToVisualPdf,
  exportPptxToVisualPdf,
} from '../../utils/officePdfExport.js';
import { openPdfJsDocument } from '../../utils/pdfWorker.js';
import {
  downloadBytesDirect,
  formatFileSize,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';

function triggerBlobDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function OfficeConverterTool({
  incomingFile,
  onConsumeIncoming,
  onContinueInTool,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const tool = getToolById('office-converter');
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const [activeTab, setActiveTab] = useState('office-to-pdf'); // 'office-to-pdf' | 'pdf-to-word' | 'pdf-to-pptx'

  // Tab 1: Word / Excel -> PDF
  const [officeFile, setOfficeFile] = useState(null);
  const [parsedPreview, setParsedPreview] = useState(null); // { kind, blocks, isRtl, sheets? }
  const [includeHeader, setIncludeHeader] = useState(true);
  const [pdfOutput, setPdfOutput] = useState(null);

  // Tab 2 & 3: PDF -> Word / PPTX
  const [pdfFile, setPdfFile] = useState(null); // { name, size, bytes }
  const [wordMode, setWordMode] = useState('exact'); // 'exact' | 'editable'
  const [officeBlobOutput, setOfficeBlobOutput] = useState(null); // { blob, name, pageCount }

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });

  const lastConsumedIncomingIdRef = useRef(null);

  // Consume incoming PDF OR Office/TXT handoff cleanly (React 19 StrictMode safe)
  useEffect(() => {
    if (!incomingFile || lastConsumedIncomingIdRef.current === incomingFile.id) return;
    lastConsumedIncomingIdRef.current = incomingFile.id;

    const incomingName = String(incomingFile.name || incomingFile.file?.name || '').toLowerCase();
    const isOfficeSource =
      incomingFile.subTab === 'office-to-pdf' ||
      /\.(docx|pptx|xlsx|xls|csv|txt)$/i.test(incomingName);

    if (isOfficeSource && incomingFile.file) {
      setActiveTab('office-to-pdf');
      handleUploadOffice(incomingFile.file).finally(() => onConsumeIncoming?.());
      return;
    }

    if (incomingFile.subTab === 'pdf-to-pptx') {
      setActiveTab('pdf-to-pptx');
    } else {
      setActiveTab('pdf-to-word');
    }

    (async () => {
      try {
        const bytes =
          incomingFile.bytes instanceof Uint8Array
            ? incomingFile.bytes
            : new Uint8Array(await incomingFile.file.arrayBuffer());
        setPdfFile({
          name: incomingFile.name || incomingFile.file?.name || 'document.pdf',
          size: bytes.byteLength,
          bytes,
        });
        setOfficeBlobOutput(null);
      } finally {
        onConsumeIncoming?.();
      }
    })();
  }, [incomingFile, onConsumeIncoming]);

  const handleUploadOffice = async (file) => {
    if (!file) return;
    setOfficeFile(file);
    setPdfOutput(null);
    setParsedPreview(null);

    try {
      const lower = file.name.toLowerCase();
      const buffer = await file.arrayBuffer();
      const u8 = new Uint8Array(buffer);

      if (lower.endsWith('.docx')) {
        const parsed = await parseDocxBuffer(buffer);
        setParsedPreview({
          kind: 'docx',
          bytes: u8,
          blocks: parsed.blocks,
          isRtl: parsed.isRtl,
        });
      } else if (/\.(xlsx|xls|csv)$/i.test(lower)) {
        const parsed = parseSpreadsheetBuffer(buffer);
        const blocks = [];
        parsed.sheets.forEach((sheet) => {
          blocks.push({ type: 'sheet-title', text: sheet.name });
          if (sheet.rows.length > 0) {
            blocks.push({ type: 'table', rows: sheet.rows });
          }
        });
        setParsedPreview({
          kind: 'excel',
          sheets: parsed.sheets,
          blocks,
          isRtl: parsed.isRtl,
        });
      } else if (lower.endsWith('.txt')) {
        const text = new TextDecoder('utf-8').decode(buffer);
        const lines = text
          .replace(/\r\n/g, '\n')
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        setParsedPreview({
          kind: 'txt',
          blocks:
            lines.length > 0
              ? lines.map((line) => ({ type: 'paragraph', text: line }))
              : [{ type: 'paragraph', text: ' ' }],
          isRtl: /[\u0600-\u06FF]/.test(text),
        });
      } else if (lower.endsWith('.pptx')) {
        const deck = await openPptxDeck(u8);
        try {
          const slideTexts = await deck.extractAllSlidesText();
          const blocks = [];
          let allText = '';
          for (const s of slideTexts) {
            allText += ` ${s.text}`;
            blocks.push({
              type: 'sheet-title',
              text: isEn ? `Slide ${s.pageNumber}` : `الشريحة ${s.pageNumber}`,
            });
            if (s.text) {
              blocks.push({ type: 'paragraph', text: s.text });
            }
          }
          setParsedPreview({
            kind: 'pptx',
            bytes: u8,
            slideCount: deck.slideCount,
            blocks: blocks.length > 0 ? blocks : [{ type: 'paragraph', text: file.name }],
            isRtl: /[\u0600-\u06FF]/.test(allText),
          });
        } finally {
          deck.revokeAll();
        }
      } else {
        onNotify?.(
          isEn
            ? 'Please select a .docx, .pptx, .xlsx, .xls, .csv, or .txt file.'
            : 'يرجى اختيار ملف Word (.docx) أو PowerPoint (.pptx) أو Excel أو TXT.',
          'error'
        );
        setOfficeFile(null);
      }
    } catch {
      onNotify?.(
        isEn ? 'Failed to read Office file.' : 'تعذّرت قراءة ملف الأوفيس، تأكد من سلامته.',
        'error'
      );
      setOfficeFile(null);
    }
  };

  const handleUploadPdf = async (file) => {
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setPdfFile({ name: file.name, size: bytes.byteLength, bytes });
      setOfficeBlobOutput(null);
    } catch {
      onNotify?.(isEn ? 'Could not read PDF file.' : 'تعذّرت قراءة ملف الـ PDF.', 'error');
    }
  };

  const handleConvertOfficeToPdf = async () => {
    if (!officeFile || !parsedPreview) return;
    setIsProcessing(true);
    setPdfOutput(null);
    setProgress({ percent: 10, label: t('processing') });

    try {
      let outBytes;
      let outputPageCount;
      let summaryText;

      if (parsedPreview.kind === 'pptx' && parsedPreview.bytes) {
        const res = await exportPptxToVisualPdf(parsedPreview.bytes, {
          onProgress: (p) => setProgress(p),
        });
        outBytes = res.bytes;
        outputPageCount = res.pageCount;
        summaryText = isEn
          ? `Converted visually from ${officeFile.name} into ${outputPageCount} widescreen 16:9 slide page(s).`
          : `تم التحويل بصرياً بدقة عالية من ${officeFile.name} إلى ${outputPageCount} شريحة عرضية 16:9.`;
      } else if (parsedPreview.kind === 'docx' && parsedPreview.bytes) {
        const res = await exportDocxToVisualPdf({
          bytes: parsedPreview.bytes,
          onProgress: (p) => setProgress(p),
        });
        outBytes = res.bytes;
        outputPageCount = res.pageCount;
        summaryText = isEn
          ? `Converted visually from ${officeFile.name} into ${outputPageCount} A4 page(s).`
          : `تم التحويل محلياً من ${officeFile.name} إلى ${outputPageCount} صفحة A4.`;
      } else {
        const res = await convertOfficeBlocksToPdf(
          parsedPreview.blocks,
          { isRtl: parsedPreview.isRtl, includeHeader },
          (p) => setProgress(p)
        );
        outBytes = res.bytes;
        outputPageCount = res.outputPageCount;
        summaryText = isEn
          ? `Converted locally from ${officeFile.name} into ${outputPageCount} A4 page(s).`
          : `تم التحويل محلياً من ${officeFile.name} إلى ${outputPageCount} صفحة A4.`;
      }

      const base = officeFile.name.replace(/\.[^.]+$/, '');
      const outName = applyAutoSuffix(`${base}.pdf`, Boolean(settings?.autoSuffixAP));
      setPdfOutput({
        bytes: outBytes,
        name: outName,
        pageCount: outputPageCount,
        summaryText,
      });
      onLogActivity?.({
        toolId: 'office-converter',
        toolName: isEn ? 'Office ↔ PDF Converter' : 'محوّل أوفيس ↔ PDF',
        fileName: outName,
        details: `${outputPageCount} ${t('pagesWord')}`,
      });
      await saveGeneratedOutput({
        name: outName,
        bytes: outBytes,
        pageCount: outputPageCount,
        docType: 'pdf',
        sourceTool: 'تحويل أوفيس',
      });
    } catch {
      onNotify?.(isEn ? 'Conversion failed.' : 'فشلت عملية التحويل.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConvertPdfToWord = async () => {
    if (!pdfFile) return;
    setIsProcessing(true);
    setOfficeBlobOutput(null);
    setProgress({ percent: 5, label: t('processing') });

    try {
      const res =
        wordMode === 'editable'
          ? await convertPdfToDocxEditable(pdfFile.bytes, openPdfJsDocument, setProgress)
          : await convertPdfToDocxExact(pdfFile.bytes, openPdfJsDocument, setProgress);

      const base = stripPdfExtension(pdfFile.name);
      const outName = applyAutoSuffix(`${base}.docx`, Boolean(settings?.autoSuffixAP));
      setOfficeBlobOutput({ blob: res.blob, name: outName, pageCount: res.pageCount });
      triggerBlobDownload(res.blob, outName);

      onLogActivity?.({
        toolId: 'office-converter',
        toolName: isEn ? 'PDF → Word (.docx)' : 'تحويل PDF إلى Word',
        fileName: outName,
        details: `${res.pageCount} ${t('pagesWord')}`,
      });
      const docxBytes = new Uint8Array(await res.blob.arrayBuffer());
      await saveGeneratedOutput({
        name: outName,
        bytes: docxBytes,
        pageCount: res.pageCount || 1,
        docType: 'docx',
        sourceTool: 'تحويل أوفيس',
      });
    } catch {
      onNotify?.(isEn ? 'PDF to Word failed.' : 'تعذّر التحويل إلى Word.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConvertPdfToPptx = async () => {
    if (!pdfFile) return;
    setIsProcessing(true);
    setOfficeBlobOutput(null);
    setProgress({ percent: 5, label: t('processing') });

    try {
      const res = await convertPdfToPptx(pdfFile.bytes, openPdfJsDocument, setProgress);
      const base = stripPdfExtension(pdfFile.name);
      const outName = applyAutoSuffix(`${base}.pptx`, Boolean(settings?.autoSuffixAP));
      setOfficeBlobOutput({ blob: res.blob, name: outName, pageCount: res.pageCount });
      triggerBlobDownload(res.blob, outName);

      onLogActivity?.({
        toolId: 'office-converter',
        toolName: isEn ? 'PDF → PowerPoint (.pptx)' : 'تحويل PDF إلى PowerPoint',
        fileName: outName,
        details: `${res.pageCount} ${isEn ? 'slides' : 'شريحة'}`,
      });
      const pptxBytes = new Uint8Array(await res.blob.arrayBuffer());
      await saveGeneratedOutput({
        name: outName,
        bytes: pptxBytes,
        pageCount: res.pageCount || 1,
        docType: 'pptx',
        sourceTool: 'تحويل أوفيس',
      });
    } catch {
      onNotify?.(isEn ? 'PDF to PowerPoint failed.' : 'تعذّر التحويل إلى PowerPoint.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const TABS = [
    { id: 'office-to-pdf', label: t('officeTabToPdf'), icon: FileSpreadsheet },
    { id: 'pdf-to-word', label: t('officeTabPdfToWord'), icon: FileText },
    { id: 'pdf-to-pptx', label: t('officeTabPdfToPptx'), icon: Presentation },
  ];

  return (
    <div className="animate-tab-fade space-y-6" data-testid="workspace-office-converter">
      {/* Sub-Tabs */}
      <div
        role="tablist"
        className="select-none inline-flex items-center gap-2.5 px-4 py-1.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] max-w-full overflow-x-auto no-scrollbar"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`office-tab-${tab.id}`}
              onClick={() => {
                setActiveTab(tab.id);
                setOfficeBlobOutput(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-[#E52521] text-white'
                  : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Word / Excel -> PDF */}
      {activeTab === 'office-to-pdf' && (
        <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 sm:p-6 space-y-5">
          <label className="block rounded-2xl border-2 border-dashed border-[#E5E7EB] dark:border-[#222226] hover:border-[#E52521]/60 bg-[#FAFAFA] dark:bg-[#141416] p-7 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept=".docx,.pptx,.xlsx,.xls,.csv,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/csv"
              onChange={(e) => {
                handleUploadOffice(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="sr-only"
              data-testid="office-upload-input"
            />
            <Upload className="w-8 h-8 text-[#E52521] mx-auto mb-2.5" />
            <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
              {officeFile ? <bdi>{officeFile.name}</bdi> : t('officeUploadDocxXlsx')}
            </p>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-1">
              {officeFile ? formatFileSize(officeFile.size) : t('localPrivacyNote')}
            </p>
          </label>

          {parsedPreview && (
            <div className="space-y-4">
              {/* Live Document Preview */}
              <div className="space-y-2">
                <span className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA]">
                  {t('officeLivePreview')}
                </span>
                <div
                  dir={parsedPreview.isRtl ? 'rtl' : 'ltr'}
                  data-testid="office-live-preview"
                  className="max-h-72 overflow-y-auto rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white text-[#09090B] p-5 space-y-3 text-sm"
                >
                  {parsedPreview.blocks.slice(0, 40).map((b, idx) => {
                    if (b.type === 'sheet-title') {
                      return (
                        <h3 key={idx} className="text-base font-extrabold text-[#E52521]">
                          {b.text}
                        </h3>
                      );
                    }
                    if (b.type === 'heading') {
                      return (
                        <h4 key={idx} className="text-base font-bold text-[#09090B]">
                          {b.text}
                        </h4>
                      );
                    }
                    if (b.type === 'table') {
                      return (
                        <div key={idx} className="overflow-x-auto">
                          <table className="w-full border-collapse text-xs">
                            <tbody>
                              {b.rows.slice(0, 15).map((row, rIdx) => (
                                <tr key={rIdx} className={rIdx === 0 ? 'bg-zinc-100 font-bold' : ''}>
                                  {row.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="border border-zinc-300 px-2.5 py-1.5"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    return (
                      <p key={idx} className="leading-relaxed text-zinc-800">
                        {b.text}
                      </p>
                    );
                  })}
                </div>
              </div>

              {parsedPreview.kind !== 'pptx' && parsedPreview.kind !== 'docx' && (
                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] cursor-pointer">
                  <span className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white">
                    {t('officeIncludeHeader')}
                  </span>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={includeHeader}
                    onClick={() => setIncludeHeader((v) => !v)}
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${
                      includeHeader
                        ? 'bg-[#E52521] border-[#E52521] text-white'
                        : 'border-[#D4D4D8] dark:border-[#3F3F46]'
                    }`}
                  >
                    {includeHeader && <Check className="w-3.5 h-3.5" />}
                  </button>
                </label>
              )}

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConvertOfficeToPdf}
                data-testid="office-convert-to-pdf-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                <span>{t('officeConvertToPdfBtn')}</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* TAB 2 & 3: PDF -> Word or PDF -> PowerPoint */}
      {(activeTab === 'pdf-to-word' || activeTab === 'pdf-to-pptx') && (
        <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 sm:p-6 space-y-5">
          {/* Concise note clarifying selectable-text PDF accuracy */}
          <div
            data-testid="office-pdf-selectable-note"
            className="flex items-start gap-2.5 rounded-xl border border-[#E52521]/25 bg-[#E52521]/5 px-3.5 py-2.5 text-xs text-[#52525B] dark:text-[#D4D4D8] leading-relaxed"
          >
            <Info className="w-4 h-4 text-[#E52521] shrink-0 mt-0.5" />
            <span>{t('officePdfSelectableNote')}</span>
          </div>

          <label className="block rounded-2xl border-2 border-dashed border-[#E5E7EB] dark:border-[#222226] hover:border-[#E52521]/60 bg-[#FAFAFA] dark:bg-[#141416] p-7 text-center cursor-pointer transition-colors">
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => {
                handleUploadPdf(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="sr-only"
              data-testid="office-pdf-upload-input"
            />
            <Upload className="w-8 h-8 text-[#E52521] mx-auto mb-2.5" />
            <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
              {pdfFile ? <bdi>{pdfFile.name}</bdi> : t('officeUploadPdf')}
            </p>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-1">
              {pdfFile ? formatFileSize(pdfFile.size) : t('localPrivacyNote')}
            </p>
          </label>

          {activeTab === 'pdf-to-word' && pdfFile && (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white">
                {t('officeWordModeTitle')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setWordMode('exact')}
                  data-testid="word-mode-exact"
                  className={`p-4 rounded-2xl border text-start space-y-1 transition-colors ${
                    wordMode === 'exact'
                      ? 'border-[#E52521] bg-[#E52521]/10'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416]'
                  }`}
                >
                  <span className="block text-sm font-extrabold text-[#09090B] dark:text-white">
                    {t('officeWordExactTitle')}
                  </span>
                  <span className="block text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {t('officeWordExactDesc')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setWordMode('editable')}
                  data-testid="word-mode-editable"
                  className={`p-4 rounded-2xl border text-start space-y-1 transition-colors ${
                    wordMode === 'editable'
                      ? 'border-[#E52521] bg-[#E52521]/10'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416]'
                  }`}
                >
                  <span className="block text-sm font-extrabold text-[#09090B] dark:text-white">
                    {t('officeWordEditableTitle')}
                  </span>
                  <span className="block text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {t('officeWordEditableDesc')}
                  </span>
                </button>
              </div>

              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConvertPdfToWord}
                data-testid="convert-pdf-to-word-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold disabled:opacity-50 transition-colors"
              >
                <FileText className="w-4 h-4" />
                <span>{t('officeConvertWordBtn')}</span>
              </button>
            </div>
          )}

          {activeTab === 'pdf-to-pptx' && pdfFile && (
            <div className="space-y-4">
              <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA]">
                {t('officePptxDesc')}
              </p>
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleConvertPdfToPptx}
                data-testid="convert-pdf-to-pptx-btn"
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold disabled:opacity-50 transition-colors"
              >
                <Presentation className="w-4 h-4" />
                <span>{t('officeConvertPptxBtn')}</span>
              </button>
            </div>
          )}
        </section>
      )}

      {isProcessing && <ProgressBar percent={progress.percent} label={progress.label} />}

      {pdfOutput && activeTab === 'office-to-pdf' && (
        <OutputActionsBar
          fileName={pdfOutput.name}
          bytes={pdfOutput.bytes}
          pageCount={pdfOutput.pageCount}
          summaryText={pdfOutput.summaryText}
          alreadySavedToDownloads
          onDownload={() => downloadBytesDirect(pdfOutput.bytes, pdfOutput.name)}
          onContinueInTool={onContinueInTool}
          onSendToSplitter={() => onSendToSplitter?.(pdfOutput.bytes, pdfOutput.name)}
          currentToolId="office-converter"
        />
      )}

      {officeBlobOutput && activeTab !== 'office-to-pdf' && (
        <div
          data-testid="office-blob-output"
          className="animate-tab-fade rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-[#0B1712] p-5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
              {t('outputReadyTitle')}
            </p>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
              <bdi>{officeBlobOutput.name}</bdi> · {officeBlobOutput.pageCount} {t('pagesWord')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => triggerBlobDownload(officeBlobOutput.blob, officeBlobOutput.name)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-xs sm:text-sm font-extrabold"
          >
            <Download className="w-4 h-4" />
            <span>{t('download')}</span>
          </button>
        </div>
      )}

      <ToolInfoAccordion tool={tool} />
    </div>
  );
}
