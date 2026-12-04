import React, { useEffect, useRef, useState } from 'react';
import { Download, ImagePlus, ChevronRight, ChevronLeft, Trash2 } from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import StickyActionFooter from './StickyActionFooter.jsx';
import { createPdfFromImages } from '../../utils/pdfEngine.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  formatFileSize,
  revokeUrlList,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';

async function normalizeImageForPdf(file) {
  const mime = (file.type || '').toLowerCase();
  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);

  const isCleanJpeg =
    (mime === 'image/jpeg' || mime === 'image/jpg') &&
    rawBytes.length > 3 &&
    rawBytes[0] === 0xff &&
    rawBytes[1] === 0xd8;
  const isCleanPng =
    mime === 'image/png' &&
    rawBytes.length > 8 &&
    rawBytes[0] === 0x89 &&
    rawBytes[1] === 0x50 &&
    rawBytes[2] === 0x4e &&
    rawBytes[3] === 0x47;

  if (isCleanJpeg || isCleanPng) {
    return {
      bytes: rawBytes,
      mimeType: isCleanJpeg ? 'image/jpeg' : 'image/png',
    };
  }

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذّر قراءة الصورة'));
      el.src = objUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('فشل تحويل الصورة'))),
        'image/png'
      );
    });
    const convertedBuffer = await pngBlob.arrayBuffer();
    canvas.width = 0;
    canvas.height = 0;
    return {
      bytes: new Uint8Array(convertedBuffer),
      mimeType: 'image/png',
    };
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function ImagesToPdfTool({
  incomingFile,
  onConsumeIncoming,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const [images, setImages] = useState([]);
  const [pageSize, setPageSize] = useState('A4');
  const [marginMode, setMarginMode] = useState('standard');
  const [customName, setCustomName] = useState('صور');

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);

  const previewUrlsRef = useRef([]);
  const lastConsumedIncomingIdRef = useRef(null);

  useEffect(() => {
    return () => {
      revokeUrlList(previewUrlsRef.current);
      previewUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!incomingFile || lastConsumedIncomingIdRef.current === incomingFile.id) return;
    const incomingImages = Array.isArray(incomingFile.files)
      ? incomingFile.files
      : incomingFile.file
        ? [incomingFile.file]
        : [];
    if (incomingImages.length === 0) return;
    lastConsumedIncomingIdRef.current = incomingFile.id;
    handleFilesSelected(incomingImages);
    onConsumeIncoming?.();
  }, [incomingFile]);

  const handleFilesSelected = (files) => {
    const valid = [];
    for (const file of files) {
      if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
        onNotify?.(`تم تجاهل "${file.name}" لأنه ليس صورة مدعومة.`, 'error');
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.push(previewUrl);
      valid.push({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        size: file.size,
        previewUrl,
        file,
      });
    }
    if (valid.length > 0) {
      setImages((prev) => [...prev, ...valid]);
      setOutput(null);
    }
  };

  const moveImage = (index, delta) => {
    setImages((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(target, 0, moved);
      return copy;
    });
    setOutput(null);
  };

  const removeImage = (id) => {
    setImages((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current = previewUrlsRef.current.filter((u) => u !== target.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
    setOutput(null);
  };

  const clearAll = () => {
    revokeUrlList(previewUrlsRef.current);
    previewUrlsRef.current = [];
    setImages([]);
    setOutput(null);
  };

  const handleConvert = async () => {
    if (images.length === 0) return;
    setIsProcessing(true);
    setOutput(null);
    setProgress({ percent: 5, label: 'جاري تجهيز الصور للتحويل...' });

    try {
      const prepared = [];
      for (let i = 0; i < images.length; i++) {
        setProgress({
          percent: Math.round(((i + 1) / (images.length * 2)) * 100),
          label: `جاري تجهيز الصورة ${i + 1} من ${images.length}...`,
        });
        const norm = await normalizeImageForPdf(images[i].file);
        prepared.push({
          ...norm,
          name: images[i].name,
        });
      }

      const res = await createPdfFromImages(
        prepared,
        { pageSize, marginMode },
        (p) =>
          setProgress({
            percent: Math.round(50 + p.percent * 0.5),
            label: p.label,
          })
      );

      const cleanBase = stripPdfExtension(customName.trim() || 'صور');
      const finalName = applyAutoSuffix(`${cleanBase}.pdf`, Boolean(settings?.autoSuffixAP));
      setOutput({
        bytes: res.bytes,
        name: finalName,
        pageCount: res.outputPageCount,
        summaryText: `تم تحويل ${formatArabicPages(res.outputPageCount)} من الصور إلى ملف PDF جاهز للطباعة.`,
      });
      onLogActivity?.({
        toolId: 'pdf-images',
        toolName: 'محوّل الـ PDF والصور — صور إلى PDF',
        fileName: finalName,
        details: `${formatArabicPages(res.outputPageCount)} (${pageSize})`,
      });
      onNotify?.('تم تحويل الصور إلى ملف PDF بنجاح!', 'success');
    } catch {
      onNotify?.('تعذّر تحويل إحدى الصور. تأكد من أن جميع الصور سليمة وغير تالفة.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <UploadZone
        inputId="images-to-pdf-input"
        kind="image"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
        multiple
        compactWhenLoaded={false}
        onFilesSelected={handleFilesSelected}
        title={
          images.length > 0
            ? 'أضف المزيد من الصور (JPG / PNG / WebP)'
            : 'اختر صور الملاحظات أو المسح الضوئي لتحويلها إلى PDF'
        }
        subtitle="يدعم صور JPG و PNG و WebP مع تحويل تلقائي آمن داخل المتصفح"
      />

      {images.length > 0 && (
        <>
          <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 sm:p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pb-5 border-b border-[#E5E7EB] dark:border-[#222226]">
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                  مقاس الصفحة
                </span>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  {[
                    { id: 'A4', label: 'A4' },
                    { id: 'A5', label: 'A5' },
                    { id: 'original', label: 'حجم الصورة' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPageSize(opt.id)}
                      className={`px-2 py-2 rounded-lg text-xs font-bold transition-colors ${
                        pageSize === opt.id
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
                <span className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                  الهوامش
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                  {[
                    { id: 'none', label: 'بدون هوامش' },
                    { id: 'standard', label: 'هامش قياسي' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMarginMode(opt.id)}
                      className={`px-2 py-2 rounded-lg text-xs font-bold transition-colors ${
                        marginMode === opt.id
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
                <label
                  htmlFor="images-filename-input"
                  className="block text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF]"
                >
                  اسم ملف PDF
                </label>
                <div className="flex items-center rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden focus-within:ring-2 focus-within:ring-[#E52521]">
                  <input
                    id="images-filename-input"
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="صور"
                    className="flex-1 bg-transparent px-3 py-2 text-sm font-semibold text-[#09090B] dark:text-[#FFFFFF] focus:outline-none"
                  />
                  <span
                    className="px-2.5 py-2 text-xs font-bold text-[#A1A1AA] border-r border-[#E5E7EB] dark:border-[#222226]"
                    dir="ltr"
                  >
                    .pdf
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF] tabular-nums">
                الصور المحددة ({images.length} صورة)
              </h2>
              <button
                type="button"
                onClick={clearAll}
                className="text-xs font-bold text-[#E52521] hover:underline"
              >
                مسح جميع الصور
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
              {images.map((item, idx) => (
                <div
                  key={item.id}
                  className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden flex flex-col"
                >
                  <div className="h-36 p-2 flex items-center justify-center bg-[#FAFAFA] dark:bg-[#000000]">
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="max-h-full max-w-full object-contain rounded"
                    />
                  </div>
                  <div className="px-2.5 py-2 border-t border-[#E5E7EB] dark:border-[#222226] space-y-2 bg-white dark:bg-[#0D0D0F]">
                    <p
                      className="text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] truncate"
                      title={item.name}
                    >
                      {idx + 1}. <bdi>{item.name}</bdi>
                    </p>
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                        {formatFileSize(item.size)}
                      </span>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveImage(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`تقديم الصورة ${idx + 1}`}
                          className="p-1 rounded text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveImage(idx, 1)}
                          disabled={idx === images.length - 1}
                          aria-label={`تأخير الصورة ${idx + 1}`}
                          className="p-1 rounded text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white disabled:opacity-30"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeImage(item.id)}
                          aria-label={`حذف الصورة ${idx + 1}`}
                          className="p-1 rounded text-[#E52521] hover:bg-[#E52521]/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={handleConvert}
              disabled={images.length === 0 || isProcessing}
              className="hidden lg:inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] disabled:opacity-45 transition-colors"
            >
              <ImagePlus className="w-5 h-5" />
              <span>{isProcessing ? 'جاري التحويل...' : 'تحويل الصور إلى PDF الآن'}</span>
            </button>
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

          {/* V3.0 Part 3B — Sticky Non-Clipped Mobile Action Footer */}
          <StickyActionFooter className="lg:hidden" testId="images-to-pdf-sticky-footer">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConvert}
                disabled={images.length === 0 || isProcessing}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.97] disabled:opacity-45 transition-all"
              >
                <ImagePlus className="w-5 h-5" />
                <span>{isProcessing ? 'جاري التحويل...' : 'تحويل الصور إلى PDF'}</span>
              </button>
              {output && (
                <button
                  type="button"
                  onClick={() => downloadBytesDirect(output.bytes, output.name)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-sm font-extrabold active:scale-[0.97] shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>تحميل</span>
                </button>
              )}
            </div>
          </StickyActionFooter>
        </>
      )}
    </div>
  );
}
