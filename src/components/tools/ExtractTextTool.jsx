import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check, Download, FileText } from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { loadPdfMetadata } from '../../utils/pdfEngine.js';
import { openPdfJsDocument } from '../../utils/pdfWorker.js';
import {
  downloadBlobDirect,
  formatArabicPages,
  getFriendlyPdfError,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';

export function ExtractTextTool({
  incomingFile,
  onConsumeIncoming,
  onNotify,
  onLogActivity,
  settings,
}) {
  const [pdfData, setPdfData] = useState(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  const [isExtracting, setIsExtracting] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [pagesText, setPagesText] = useState([]);
  const [copiedId, setCopiedId] = useState(null);
  const lastConsumedIncomingIdRef = useRef(null);

  const loadFromBytesOrFile = async (source) => {
    if (!source) return;
    setIsLoadingFile(true);
    setPagesText([]);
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

  const handleExtract = async () => {
    if (!pdfData) return;
    setIsExtracting(true);
    setPagesText([]);
    setProgress({ percent: 5, label: 'جاري قراءة النصوص من الملف...' });

    let pdfJsDoc = null;
    try {
      pdfJsDoc = await openPdfJsDocument(pdfData.bytes);
      const total = pdfJsDoc.numPages;
      const extracted = [];

      for (let i = 1; i <= total; i++) {
        setProgress({
          percent: Math.round((i / total) * 100),
          label: `جاري استخراج النص من الصفحة ${i} من ${total}...`,
        });
        const page = await pdfJsDoc.getPage(i);
        const textContent = await page.getTextContent();
        let pageText = '';
        for (const item of textContent.items || []) {
          if (typeof item.str === 'string') {
            pageText += item.str;
            pageText += item.hasEOL ? '\n' : ' ';
          }
        }
        extracted.push({
          pageNum: i,
          text: pageText.replace(/[ \t]+\n/g, '\n').trim(),
        });
      }

      setPagesText(extracted);
      onLogActivity?.({
        toolId: 'pdf-images',
        toolName: 'محوّل الـ PDF والصور — استخراج النص',
        fileName: `${stripPdfExtension(pdfData.name)}.txt`,
        details: formatArabicPages(total),
      });
      onNotify?.('تم استخراج النصوص من جميع الصفحات بنجاح!', 'success');
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      try {
        pdfJsDoc?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
      setIsExtracting(false);
    }
  };

  const fullText = pagesText
    .map((p) => `--- صفحة ${p.pageNum} ---\n${p.text || '(لا يوجد نص قابل للقراءة في هذه الصفحة)'}`)
    .join('\n\n');

  const handleCopy = async (text, id = 'all') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      onNotify?.('تعذّر النسخ التلقائي — يمكنك التحديد والنسخ يدوياً.', 'error');
    }
  };

  const handleDownloadTxt = () => {
    if (!pagesText.length) return;
    const blob = new Blob([fullText], { type: 'text/plain;charset=utf-8' });
    const fileName = applyAutoSuffix(
      `${stripPdfExtension(pdfData?.name || 'نص')}_نص.txt`,
      Boolean(settings?.autoSuffixAP)
    );
    downloadBlobDirect(blob, fileName);
  };

  return (
    <div className="animate-tab-fade space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="extract-text-pdf-input"
        fileInfo={pdfData}
        isLoading={isLoadingFile}
        onFilesSelected={(files) => loadFromBytesOrFile(files[0])}
        onClear={() => {
          setPdfData(null);
          setPagesText([]);
        }}
        title="اختر ملف PDF لاستخراج النصوص منه صفحة بصفحة"
        subtitle="انسخ النصوص بنقرة واحدة أو احفظها كملف TXT نظيف للمذاكرة والتلخيص"
      />

      {pdfData && (
        <>
          <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                استخراج النص الكامل ({formatArabicPages(pdfData.pageCount)})
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
                يدعم الملفات النصية الرقمية العربية والإنجليزية محلياً داخل المتصفح
              </p>
            </div>
            <button
              type="button"
              onClick={handleExtract}
              disabled={isExtracting}
              data-testid="extract-text-run-btn"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.98] disabled:opacity-45 transition-all"
            >
              <FileText className="w-4 h-4" />
              <span>{isExtracting ? 'جاري الاستخراج...' : 'استخراج النص الآن'}</span>
            </button>
          </div>

          {isExtracting && <ProgressBar percent={progress.percent} label={progress.label} />}

          {pagesText.length > 0 && (
            <section
              data-testid="extract-text-results"
              className="animate-tab-fade rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
                <h3 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                  النص المستخرج ({formatArabicPages(pagesText.length)})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(fullText, 'all')}
                    data-testid="copy-all-text-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 transition-colors"
                  >
                    {copiedId === 'all' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ النص</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    data-testid="download-txt-btn"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#09090B] dark:bg-[#FFFFFF] text-white dark:text-[#09090B] text-xs font-bold hover:opacity-90 transition-opacity"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>تحميل كملف TXT</span>
                  </button>
                </div>
              </div>

              <div className="space-y-3 max-h-[520px] overflow-y-auto pl-1">
                {pagesText.map((item) => (
                  <div
                    key={item.pageNum}
                    className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#E52521] tabular-nums">
                        صفحة {item.pageNum}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.text, `p-${item.pageNum}`)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white"
                      >
                        {copiedId === `p-${item.pageNum}` ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>نسخ</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-sans text-xs sm:text-sm text-[#09090B] dark:text-[#FFFFFF] leading-relaxed">
                      {item.text || 'لا يوجد نص رقمي قابل للاستخراج في هذه الصفحة (قد تكون صورة ممسوحة ضوئياً).'}
                    </pre>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
