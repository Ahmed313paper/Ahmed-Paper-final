import React, { useRef, useState } from 'react';
import { Upload, FileText, RefreshCw, X, Loader2, Image as ImageIcon } from 'lucide-react';
import { formatArabicPages, formatFileSize } from '../utils/format.js';

export function UploadZone({
  fileInfo = null,
  isLoading = false,
  accept = 'application/pdf,.pdf',
  multiple = false,
  kind = 'pdf', // 'pdf' | 'image'
  title = 'اسحب ملف PDF وأفلته هنا، أو انقر للاختيار',
  subtitle = 'تتم المعالجة محلياً داخل جهازك بالكامل بدون رفع أي ملفات للإنترنت',
  onFilesSelected,
  onClear,
  compactWhenLoaded = true,
  inputId = 'file-upload-input',
}) {
  const inputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleOpenPicker = () => {
    if (isLoading) return;
    inputRef.current?.click();
  };

  const handleChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0 && onFilesSelected) {
      onFilesSelected(files);
    }
    e.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isLoading) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isLoading) return;
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length > 0 && onFilesSelected) {
      onFilesSelected(files);
    }
  };

  const IconComponent = kind === 'image' ? ImageIcon : FileText;

  if (fileInfo && compactWhenLoaded) {
    return (
      <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-4 sm:px-5 py-3.5 transition-colors">
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={handleChange}
          className="sr-only"
          aria-label="اختيار ملف جديد"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
              <IconComponent className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p
                className="text-sm sm:text-base font-bold text-[#09090B] dark:text-[#FFFFFF] truncate"
                title={fileInfo.name}
              >
                <bdi>{fileInfo.name}</bdi>
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                <span>{formatFileSize(fileInfo.size)}</span>
                {typeof fileInfo.pageCount === 'number' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                      {formatArabicPages(fileInfo.pageCount)}
                    </span>
                  </>
                )}
                {fileInfo.extraMeta && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{fileInfo.extraMeta}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenPicker}
              disabled={isLoading}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تغيير الملف</span>
            </button>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                disabled={isLoading}
                aria-label="إزالة الملف الحالي"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#E52521] hover:border-[#E52521]/40 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`rounded-2xl border-2 border-dashed transition-all duration-150 ${
        isDragging
          ? 'border-[#E52521] bg-[#E52521]/5 dark:bg-[#E52521]/10'
          : 'border-[#D4D4D8] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#E52521]/60'
      }`}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={handleChange}
        className="sr-only"
        aria-label={title}
      />

      <button
        type="button"
        onClick={handleOpenPicker}
        disabled={isLoading}
        className="w-full px-6 py-12 sm:py-16 flex flex-col items-center justify-center text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E52521] rounded-2xl"
      >
        <div
          className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-5 transition-colors ${
            isDragging
              ? 'bg-[#E52521] text-white'
              : 'bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] text-[#E52521]'
          }`}
        >
          {isLoading ? (
            <Loader2 className="w-7 h-7 animate-spin" />
          ) : (
            <Upload className="w-7 h-7" />
          )}
        </div>
        <p className="text-base sm:text-xl font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
          {isLoading ? 'جاري قراءة الملف...' : title}
        </p>
        <p className="mt-2 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md leading-relaxed">
          {subtitle}
        </p>
        <span className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] transition-colors shadow-sm">
          <span>{multiple ? 'اختيار الملفات من الجهاز' : 'اختيار ملف من الجهاز'}</span>
        </span>
      </button>
    </div>
  );
}
