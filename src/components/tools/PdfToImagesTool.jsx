import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { Download, Images, Archive } from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import StickyActionFooter from './StickyActionFooter.jsx';
import { loadPdfMetadata, parsePageRange } from '../../utils/pdfEngine.js';
import { openPdfJsDocument } from '../../utils/pdfWorker.js';
import { validateFileSignature } from '../../utils/fileSecurityValidator.js';
import {
  downloadBlobDirect,
  formatArabicPages,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';

export function PdfToImagesTool({
  incomingFile,
  onConsumeIncoming,
  onNotify,
  onLogActivity,
  settings,
}) {
  const [pdfData, setPdfData] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const [imageFormat, setImageFormat] = useState('png'); // 'png' | 'jpeg'
  const [qualityMode, setQualityMode] = useState('high'); // 'standard' | 'high'
  const [pageScope, setPageScope] = useState('all'); // 'all' | 'range'
  const [pageRange, setPageRange] = useState('');

  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [renderedPages, setRenderedPages] = useState([]);
  const lastConsumedIncomingIdRef = useRef(null);

  const revokePreviousUrls = (list) => {
    list.forEach((item) => {
      if (item.url) URL.revokeObjectURL(item.url);
    });
  };

  useEffect(() => {
    return () => {
      revokePreviousUrls(renderedPages);
    };
  }, [renderedPages]);

  const loadFromBytesOrFile = async (source) => {
    if (!source) return;
    setIsLoadingFile(true);
    setRenderedPages((prev) => {
      revokePreviousUrls(prev);
      return [];
    });
    try {
      let bytes;
      let name;
      if (source.bytes instanceof Uint8Array || ArrayBuffer.isView(source.bytes)) {
        bytes = source.bytes instanceof Uint8Array ? source.bytes : new Uint8Array(source.bytes.buffer);
        name = source.name || 'document.pdf';
      } else {
        const validation = await validateFileSignature(source, 'pdf');
        if (!validation.valid) {
          onNotify?.('يرجى اختيار ملف بصيغة PDF صالحة.', 'error');
          setIsLoadingFile(false);
          return;
        }
        const buf = await source.arrayBuffer();
        bytes = new Uint8Array(buf);
        name = source.name;
      }
      const meta = await loadPdfMetadata(bytes);
      setPdfData({ bytes, name, size: bytes.byteLength, pageCount: meta.pageCount });
    } catch (err) {
      setPdfData(null);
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

  const handleConvert = async () => {
    if (!pdfData) return;
    let targetPages = Array.from({ length: pdfData.pageCount }, (_, i) => i + 1);
    if (pageScope === 'range' && pageRange.trim()) {
      const parsed = parsePageRange(pageRange, pdfData.pageCount);
      if (parsed.pages.length === 0) {
        onNotify?.('نطاق الصفحات المحدد غير صالح. مثال: 1-5, 8', 'error');
        return;
      }
      targetPages = parsed.pages;
    }

    setIsRendering(true);
    setRenderedPages((prev) => {
      revokePreviousUrls(prev);
      return [];
    });
    setProgress({ percent: 5, label: 'جاري تجهيز محرك تحويل الصفحات...' });

    let pdfJsDoc = null;
    let tempCanvas = null;
    try {
      pdfJsDoc = await openPdfJsDocument(pdfData.bytes);
      const scale = qualityMode === 'high' ? 2.0 : 1.3;
      const mime = imageFormat === 'jpeg' ? 'image/jpeg' : 'image/png';
      const ext = imageFormat === 'jpeg' ? 'jpg' : 'png';
      const jpegQ = qualityMode === 'high' ? 0.92 : 0.78;
      const base = stripPdfExtension(pdfData.name);

      const items = [];
      const canvas = document.createElement('canvas');
      tempCanvas = canvas;
      const ctx = canvas.getContext('2d', { alpha: false });

      for (let i = 0; i < targetPages.length; i++) {
        const pageNum = targetPages[i];
        setProgress({
          percent: Math.round(((i + 1) / targetPages.length) * 100),
          label: `جاري تحويل الصفحة ${pageNum} (${i + 1} من ${targetPages.length})...`,
        });

        const page = await pdfJsDoc.getPage(pageNum);
        const vp = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, canvas, viewport: vp }).promise;

        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, mime, imageFormat === 'jpeg' ? jpegQ : undefined)
        );
        if (blob) {
          const url = URL.createObjectURL(blob);
          const fileName = `${base}_صفحة_${String(pageNum).padStart(2, '0')}.${ext}`;
          items.push({ pageNum, blob, url, fileName });
        }
      }

      setRenderedPages(items);
      onLogActivity?.({
        toolId: 'pdf-images',
        toolName: 'محوّل الـ PDF والصور — PDF إلى صور',
        fileName: `${base}.${ext}`,
        details: `${formatArabicPages(items.length)} (${ext.toUpperCase()})`,
      });
      onNotify?.(`تم تحويل ${formatArabicPages(items.length)} إلى صور بنجاح!`, 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      if (tempCanvas) {
        tempCanvas.width = 0;
        tempCanvas.height = 0;
      }
      try {
        pdfJsDoc?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
      setIsRendering(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (renderedPages.length === 0) return;
    const zip = new JSZip();
    renderedPages.forEach((item) => {
      zip.file(item.fileName, item.blob);
    });
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const zipName = applyAutoSuffix(
      `${stripPdfExtension(pdfData?.name || 'صور')}_صور.zip`,
      Boolean(settings?.autoSuffixAP)
    );
    downloadBlobDirect(zipBlob, zipName);
  };

  return (
    <div className="animate-tab-fade space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="pdf-to-images-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={(files) => loadFromBytesOrFile(files[0])}
        onClear={() => {
          setPdfData(null);
          setRenderedPages((prev) => {
            revokePreviousUrls(prev);
            return [];
          });
        }}
        title="اختر ملف PDF لتحويل صفحاته إلى صور عالية الدقة"
        subtitle="حمّل كل صفحة كصورة PNG أو JPG منفصلة أو اجمع جميع الصور في ملف ZIP واحد"
      />

      {pdfData && (
        <>
          <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5">
            <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF] pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
              إعدادات التصدير إلى صور
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-2">
                <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  صيغة الصور
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  {[
                    { id: 'png', label: 'PNG (نقية)' },
                    { id: 'jpeg', label: 'JPG (أصغر)' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setImageFormat(opt.id)}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        imageFormat === opt.id
                          ? 'bg-[#E52521] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  دقة الصور
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  {[
                    { id: 'standard', label: 'عادية' },
                    { id: 'high', label: 'عالية' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setQualityMode(opt.id)}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        qualityMode === opt.id
                          ? 'bg-[#E52521] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  نطاق الصفحات
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  {[
                    { id: 'all', label: 'كل الصفحات' },
                    { id: 'range', label: 'نطاق محدد' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPageScope(opt.id)}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        pageScope === opt.id
                          ? 'bg-[#E52521] text-white'
                          : 'text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {pageScope === 'range' && (
              <div>
                <label className="block text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA] mb-1.5">
                  أدخل أرقام أو نطاقات الصفحات (مثال: 1-3, 5)
                </label>
                <input
                  type="text"
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder={`1-${Math.min(5, pdfData.pageCount)}`}
                  className="w-full sm:max-w-sm px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-sm text-[#09090B] dark:text-[#FFFFFF]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleConvert}
              disabled={isRendering}
              data-testid="pdf-to-images-run-btn"
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] active:scale-[0.98] disabled:opacity-45 transition-all"
            >
              <Images className="w-5 h-5" />
              <span>{isRendering ? 'جاري تحويل الصفحات...' : 'تحويل الصفحات إلى صور الآن'}</span>
            </button>
          </section>

          {isRendering && <ProgressBar percent={progress.percent} label={progress.label} />}

          {renderedPages.length > 0 && (
            <section
              data-testid="pdf-to-images-results"
              className="animate-tab-fade rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <h3 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                  الصور الجاهزة ({renderedPages.length})
                </h3>
                <button
                  type="button"
                  onClick={handleDownloadAllZip}
                  data-testid="pdf-to-images-zip-btn"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#09090B] dark:bg-[#FFFFFF] text-white dark:text-[#09090B] text-xs sm:text-sm font-bold hover:opacity-90 transition-opacity"
                >
                  <Archive className="w-4 h-4" />
                  <span>تحميل جميع الصور (ZIP)</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {renderedPages.map((item) => (
                  <div
                    key={item.pageNum}
                    className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-2.5 space-y-2 flex flex-col"
                  >
                    <div className="aspect-[3/4] rounded-lg overflow-hidden bg-white border border-[#E5E7EB] dark:border-[#222226] flex items-center justify-center">
                      <img
                        src={item.url}
                        alt={`صفحة ${item.pageNum}`}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums">
                        صفحة {item.pageNum}
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadBlobDirect(item.blob, item.fileName)}
                        aria-label={`تحميل صورة صفحة ${item.pageNum}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E52521] text-white text-[11px] font-bold hover:bg-[#C81E1A]"
                      >
                        <Download className="w-3 h-3" />
                        <span>تحميل</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {pdfData && (
        <StickyActionFooter className="lg:hidden" testId="pdf-to-images-sticky-footer">
          {renderedPages.length > 0 ? (
            <button
              type="button"
              onClick={handleDownloadAllZip}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold active:scale-[0.97] transition-all"
            >
              <Archive className="w-4 h-4" />
              <span>تحميل جميع الصور (ZIP)</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConvert}
              disabled={isRendering}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold active:scale-[0.97] disabled:opacity-45 transition-all"
            >
              <Images className="w-4 h-4" />
              <span>{isRendering ? 'جاري تحويل الصفحات...' : 'تحويل الصفحات إلى صور الآن'}</span>
            </button>
          )}
        </StickyActionFooter>
      )}
    </div>
  );
}
