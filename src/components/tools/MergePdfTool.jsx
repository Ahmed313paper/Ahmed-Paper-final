import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Files, ArrowUp, ArrowDown, Trash2, FileText, Menu } from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import { loadPdfMetadata, mergeMultiplePdfs } from '../../utils/pdfEngine.js';
import { openPdfJsDocument } from '../../utils/pdfWorker.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  formatFileSize,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useI18n } from '../../utils/i18n.js';

async function renderFirstPageThumbnailUrl(bytes) {
  try {
    const doc = await openPdfJsDocument(bytes);
    const page = await doc.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const targetW = 96;
    const scale = Math.min(1.5, targetW / Math.max(1, baseVp.width));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    try {
      await doc.destroy();
    } catch {
      // ignore worker teardown race
    }
    return dataUrl;
  } catch {
    return null;
  }
}

export function MergePdfTool({
  incomingFile,
  onConsumeIncoming,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';

  const [pdfList, setPdfList] = useState([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [outputFileName, setOutputFileName] = useState(isEn ? 'merged_document' : 'ملف_مدمج');

  const [dragIndex, setDragIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);
  const lastConsumedIncomingIdRef = useRef(null);
  const listRef = useRef(null);
  const touchDragIdxRef = useRef(null);

  const handleFilesSelected = async (files) => {
    setIsLoadingFiles(true);
    setOutput(null);
    const added = [];

    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        onNotify?.(
          isEn ? `Ignored "${file.name}" (not a PDF).` : `تم تجاهل "${file.name}" لأنه ليس ملف PDF.`,
          'error'
        );
        continue;
      }
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const meta = await loadPdfMetadata(bytes);
        const thumbUrl = await renderFirstPageThumbnailUrl(bytes);
        added.push({
          id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          size: bytes.byteLength,
          pageCount: meta.pageCount,
          thumbUrl,
          bytes,
        });
      } catch (err) {
        onNotify?.(`${file.name}: ${getFriendlyPdfError(err)}`, 'error');
      }
    }

    if (added.length > 0) {
      setPdfList((prev) => [...prev, ...added]);
    }
    setIsLoadingFiles(false);
  };

  useEffect(() => {
    if (incomingFile?.file && incomingFile.id !== lastConsumedIncomingIdRef.current) {
      lastConsumedIncomingIdRef.current = incomingFile.id;
      handleFilesSelected([incomingFile.file]).finally(() => onConsumeIncoming?.());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingFile]);

  const reorderList = (fromIdx, toIdx) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= pdfList.length) return;
    setPdfList((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    setOutput(null);
  };

  const moveItem = (index, delta) => {
    reorderList(index, index + delta);
  };

  const removeItem = (id) => {
    setPdfList((prev) => prev.filter((item) => item.id !== id));
    setOutput(null);
  };

  // Touch drag support on the 3-line (≡) handle for smooth mobile reordering
  const handleTouchStartHandle = (idx) => {
    touchDragIdxRef.current = idx;
    setDragIndex(idx);
    setDragOverIndex(idx);
  };

  const handleTouchMoveHandle = (e) => {
    if (touchDragIdxRef.current === null || !listRef.current) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    const rows = Array.from(listRef.current.querySelectorAll('[data-merge-row]'));
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i].getBoundingClientRect();
      if (touch.clientY >= rect.top && touch.clientY <= rect.bottom) {
        setDragOverIndex(i);
        break;
      }
    }
  };

  const handleTouchEndHandle = () => {
    if (
      touchDragIdxRef.current !== null &&
      dragOverIndex !== null &&
      touchDragIdxRef.current !== dragOverIndex
    ) {
      reorderList(touchDragIdxRef.current, dragOverIndex);
    }
    touchDragIdxRef.current = null;
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const totalPages = useMemo(
    () => pdfList.reduce((acc, item) => acc + item.pageCount, 0),
    [pdfList]
  );

  const totalSize = useMemo(
    () => pdfList.reduce((acc, item) => acc + item.size, 0),
    [pdfList]
  );

  const handleMerge = async () => {
    if (pdfList.length < 2) {
      onNotify?.(
        isEn
          ? 'Please add at least 2 PDF files to merge.'
          : 'يرجى إضافة ملفين PDF على الأقل لإتمام الدمج.',
        'error'
      );
      return;
    }

    setIsProcessing(true);
    setOutput(null);
    setProgress({ percent: 5, label: t('processing') });

    try {
      const res = await mergeMultiplePdfs(pdfList, (p) => setProgress(p));
      const cleanName = stripPdfExtension(
        outputFileName.trim() || (isEn ? 'merged_document' : 'ملف_مدمج')
      );
      const finalName = applyAutoSuffix(`${cleanName}.pdf`, Boolean(settings?.autoSuffixAP));
      setOutput({
        bytes: res.bytes,
        name: finalName,
        pageCount: res.outputPageCount,
        summaryText: isEn
          ? `Merged ${pdfList.length} PDFs into one unified file (${res.outputPageCount} pages).`
          : `تم دمج ${pdfList.length} ملفات في ملف واحد يحتوي على ${formatArabicPages(res.outputPageCount)}.`,
      });
      onLogActivity?.({
        toolId: 'merge-organize',
        toolName: isEn ? 'Merge & Organize — Merge PDFs' : 'دمج وتنظيم الصفحات — دمج الملفات',
        fileName: finalName,
        details: `${pdfList.length} ${t('filesWord')} · ${res.outputPageCount} ${t('pagesWord')}`,
      });
      onNotify?.(
        isEn ? `Merged ${pdfList.length} PDFs successfully!` : `تم دمج ${pdfList.length} ملفات بنجاح!`,
        'success'
      );
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="merge-pdf-input"
        multiple
        compactWhenLoaded={false}
        isLoading={isLoadingFiles}
        onFilesSelected={handleFilesSelected}
        title={
          pdfList.length > 0
            ? isEn
              ? 'Add more PDF files to merge'
              : 'أضف المزيد من ملفات PDF للدمج'
            : t('mergeUploadTitle')
        }
        subtitle={t('mergeDragHint')}
      />

      {pdfList.length > 0 && (
        <>
          {/* Live Summary Banner */}
          <div
            data-testid="merge-live-summary"
            className="grid grid-cols-3 gap-3 rounded-2xl border border-[#E52521]/30 bg-white dark:bg-[#0D0D0F] p-4"
          >
            <div className="text-center">
              <span className="block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('mergeTotalFiles')}
              </span>
              <span className="block text-lg font-extrabold text-[#09090B] dark:text-white tabular-nums">
                {pdfList.length}
              </span>
            </div>
            <div className="text-center border-x border-[#E5E7EB] dark:border-[#222226]">
              <span className="block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('mergeTotalPages')}
              </span>
              <span
                data-testid="merge-total-pages"
                className="block text-lg font-extrabold text-[#E52521] tabular-nums"
              >
                {totalPages}
              </span>
            </div>
            <div className="text-center">
              <span className="block text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                {t('mergeTotalSize')}
              </span>
              <span className="block text-sm sm:text-base font-extrabold text-[#09090B] dark:text-white tabular-nums mt-0.5">
                {formatFileSize(totalSize)}
              </span>
            </div>
          </div>

          <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
              <div>
                <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                  {isEn ? `Merge Order (${pdfList.length} files)` : `ترتيب الملفات للدمج (${pdfList.length} ملفات)`}
                </h2>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                  {t('mergeDragHint')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPdfList([]);
                  setOutput(null);
                }}
                className="text-xs font-bold text-[#E52521] hover:underline"
              >
                {isEn ? 'Clear All' : 'مسح القائمة بالكامل'}
              </button>
            </div>

            <ul ref={listRef} className="space-y-2.5">
              {pdfList.map((item, idx) => (
                <li
                  key={item.id}
                  data-merge-row={idx}
                  data-testid={`merge-card-${idx}`}
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIndex(idx);
                  }}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== idx) reorderList(dragIndex, idx);
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-3 transition-all ${
                    dragOverIndex === idx
                      ? 'border-[#E52521] bg-[#E52521]/10'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* Dedicated 3-line Drag Handle (≡) */}
                    <button
                      type="button"
                      data-testid={`merge-drag-handle-${idx}`}
                      aria-label={isEn ? `Drag to reorder ${item.name}` : `اسحب لترتيب ${item.name}`}
                      onTouchStart={() => handleTouchStartHandle(idx)}
                      onTouchMove={handleTouchMoveHandle}
                      onTouchEnd={handleTouchEndHandle}
                      className="touch-none cursor-grab active:cursor-grabbing p-1.5 rounded-lg text-[#71717A] hover:text-[#E52521] hover:bg-black/5 dark:hover:bg-white/5 shrink-0"
                    >
                      <Menu className="w-4 h-4" />
                    </button>

                    {/* Live Order Number Badge */}
                    <span
                      data-testid={`merge-order-badge-${idx}`}
                      className="w-7 h-7 rounded-xl bg-[#E52521] text-white text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums shadow-xs"
                    >
                      {idx + 1}
                    </span>

                    {/* First-Page Thumbnail Preview */}
                    <div className="w-11 h-14 rounded-lg border border-[#E5E7EB] dark:border-[#222226] bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
                      {item.thumbUrl ? (
                        <img
                          src={item.thumbUrl}
                          alt={item.name}
                          data-testid={`merge-thumb-${idx}`}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <FileText className="w-5 h-5 text-[#E52521]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] truncate"
                        title={item.name}
                      >
                        <bdi>{item.name}</bdi>
                      </p>
                      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] tabular-nums mt-0.5">
                        {isEn
                          ? `${item.pageCount} pages`
                          : formatArabicPages(item.pageCount)}{' '}
                        · {formatFileSize(item.size)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveItem(idx, -1)}
                      disabled={idx === 0}
                      aria-label={isEn ? `Move ${item.name} up` : `تحريك ${item.name} للأعلى`}
                      className="p-2 rounded-lg text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(idx, 1)}
                      disabled={idx === pdfList.length - 1}
                      aria-label={isEn ? `Move ${item.name} down` : `تحريك ${item.name} للأسفل`}
                      className="p-2 rounded-lg text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label={isEn ? `Remove ${item.name}` : `حذف ${item.name} من القائمة`}
                      className="p-2 rounded-lg text-[#E52521] hover:bg-[#E52521]/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-4 border-t border-[#E5E7EB] dark:border-[#222226]">
              <div className="flex-1 max-w-sm space-y-1.5">
                <label
                  htmlFor="merged-filename-input"
                  className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
                >
                  {isEn ? 'Output File Name' : 'اسم الملف الناتج'}
                </label>
                <div className="flex items-center rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden focus-within:ring-2 focus-within:ring-[#E52521]">
                  <input
                    id="merged-filename-input"
                    type="text"
                    value={outputFileName}
                    onChange={(e) => setOutputFileName(e.target.value)}
                    placeholder={isEn ? 'merged_document' : 'ملف_مدمج'}
                    className="flex-1 bg-transparent px-3.5 py-2 text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF] focus:outline-none"
                  />
                  <span
                    className="px-3 py-2 text-xs font-bold text-[#A1A1AA] border-s border-[#E5E7EB] dark:border-[#222226]"
                    dir="ltr"
                  >
                    .pdf
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleMerge}
                disabled={pdfList.length < 2 || isProcessing}
                data-testid="merge-execute-btn"
                className="hidden lg:inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                <Files className="w-5 h-5" />
                <span>{isProcessing ? t('processing') : t('mergeActionBtn')}</span>
              </button>
            </div>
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
              onClick={handleMerge}
              disabled={pdfList.length < 2 || isProcessing}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors"
            >
              <Files className="w-5 h-5" />
              <span>{isProcessing ? t('processing') : t('mergeActionBtn')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
