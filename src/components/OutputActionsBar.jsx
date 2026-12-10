import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  CheckCircle2,
  ChevronDown,
  ArrowLeftRight,
  Grid3x3,
  Files,
  ImagePlus,
  FileSpreadsheet,
  ExternalLink,
  Eye,
  Share2,
} from 'lucide-react';
import { formatArabicPages, formatDisplayFilename, formatFileSize } from '../utils/format.js';
import { usePipelineContinue, useSaveGeneratedDocument } from '../utils/pipelineContext.js';
import { useI18n } from '../utils/i18n.js';

const AUTO_SAVED_BUFFERS = new WeakSet();

const PIPELINE_TARGETS = [
  {
    id: 'office-converter',
    toolId: 'office-converter',
    subTab: 'pdf-to-word',
    labelAr: 'تحويل إلى Word أو PowerPoint',
    labelEn: 'Convert to Word or PowerPoint',
    icon: FileSpreadsheet,
  },
  {
    id: 'crop-slicer',
    toolId: 'crop-slicer',
    subTab: 'sheet-slicer',
    labelAr: 'القص وتقطيع الشيتات',
    labelEn: 'Crop & 1:1 Sheet Slicer',
    icon: Grid3x3,
  },
  {
    id: 'merge-organize',
    toolId: 'merge-organize',
    subTab: 'organize',
    labelAr: 'دمج وتنظيم وترقيم الصفحات',
    labelEn: 'Merge, Organize & Watermark',
    icon: Files,
  },
  {
    id: 'pdf-images',
    toolId: 'pdf-images',
    subTab: 'pdf-to-images',
    labelAr: 'تحويل إلى صور أو استخراج النص',
    labelEn: 'Export Images or Extract Text',
    icon: ImagePlus,
  },
];

export function ContinueInToolDropdown({
  bytes,
  fileName,
  onContinueInTool,
  currentToolId = null,
}) {
  const { lang, isRtl } = useI18n();
  const isEn = lang === 'en';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const ctxContinue = usePipelineContinue();
  const effectiveContinue = onContinueInTool || ctxContinue;

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen]);

  const canPipeline = Boolean(effectiveContinue);
  if (!bytes || !canPipeline) return null;

  const targets = PIPELINE_TARGETS.filter((t) => {
    if (currentToolId && t.toolId === currentToolId) return false;
    return true;
  });

  const handleSelectTarget = (target) => {
    setMenuOpen(false);
    if (effectiveContinue) {
      effectiveContinue(target.toolId, bytes, fileName, target.subTab);
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        data-testid="continue-in-tool-trigger"
        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.97] transition-all whitespace-nowrap"
      >
        <ArrowLeftRight className="w-4 h-4 shrink-0" />
        <span>{isEn ? 'Continue in Another Tool' : 'متابعة في أداة أخرى'}</span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
            menuOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {menuOpen && (
        <div
          role="menu"
          data-testid="continue-in-tool-menu"
          className={`animate-tab-fade absolute bottom-[calc(100%+0.5rem)] ${
            isRtl ? 'right-0' : 'left-0'
          } w-64 sm:w-72 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] shadow-2xl p-1.5 z-50`}
        >
          <p className="px-3 py-1.5 text-[11px] font-bold text-[#52525B] dark:text-[#A1A1AA]">
            {isEn ? 'Forward directly without re-uploading' : 'إرسال الملف مباشرة بدون إعادة رفع'}
          </p>
          {targets.map((target) => {
            const Icon = target.icon;
            return (
              <button
                key={target.id}
                type="button"
                role="menuitem"
                data-testid={`continue-target-${target.id}`}
                onClick={() => handleSelectTarget(target)}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-start text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <span className="w-7 h-7 rounded-lg bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className="truncate">{isEn ? target.labelEn : target.labelAr}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function OutputActionsBar({
  fileName,
  bytes,
  pageCount,
  summaryText,
  onDownload,
  onContinueInTool,
  currentToolId = null,
  sourceTool = null,
  alreadySavedToDownloads = false,
}) {
  const { lang, t } = useI18n();
  const { saveGeneratedOutput, openGeneratedPdfNow, shareGeneratedFile, openSheetPreview } =
    useSaveGeneratedDocument();
  const isEn = lang === 'en';

  useEffect(() => {
    if (!bytes || alreadySavedToDownloads) return;
    if (AUTO_SAVED_BUFFERS.has(bytes)) return;
    AUTO_SAVED_BUFFERS.add(bytes);
    saveGeneratedOutput?.({
      name: fileName,
      bytes,
      pageCount: typeof pageCount === 'number' ? pageCount : 1,
      docType: 'pdf',
      sourceTool: sourceTool || undefined,
    });
  }, [bytes, fileName, pageCount, sourceTool, alreadySavedToDownloads, saveGeneratedOutput]);

  if (!bytes) return null;

  const displayHeaderName = formatDisplayFilename(fileName, 36);
  const displayButtonName = formatDisplayFilename(fileName, 26);

  return (
    <div
      data-testid="output-actions-bar"
      className="animate-tab-fade min-w-0 max-w-full overflow-hidden rounded-2xl border border-emerald-500/30 bg-emerald-50/80 dark:bg-[#0B1712] p-5 space-y-4"
    >
      <div className="flex items-start gap-3 min-w-0">
        <CheckCircle2 className="animate-check-pop w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold text-[#09090B] dark:text-[#FFFFFF]">
            {t('outputReadyTitle')}
          </h3>
          <p className="mt-0.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] flex flex-wrap items-center gap-1.5 min-w-0">
            <bdi
              title={fileName}
              className="truncate max-w-full font-medium text-[#09090B] dark:text-[#FFFFFF]"
            >
              {displayHeaderName}
            </bdi>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums shrink-0">{formatFileSize(bytes.byteLength)}</span>
            {typeof pageCount === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums shrink-0 font-semibold text-[#09090B] dark:text-[#FFFFFF]">
                  {isEn ? `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}` : formatArabicPages(pageCount)}
                </span>
              </>
            )}
          </p>
          {summaryText && (
            <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">{summaryText}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
        <button
          type="button"
          onClick={() =>
            openGeneratedPdfNow?.({
              bytes,
              fileName,
              pageCount: typeof pageCount === 'number' ? pageCount : 1,
            })
          }
          data-testid="output-open-now-btn"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.97] transition-all whitespace-nowrap"
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          <span>{t('openNow')}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            shareGeneratedFile?.({
              bytes,
              fileName,
            })
          }
          data-testid="output-share-btn"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] text-sm font-bold hover:border-[#E52521]/60 active:scale-[0.97] transition-all whitespace-nowrap"
        >
          <Share2 className="w-4 h-4 text-[#E52521] shrink-0" />
          <span>{t('shareFileBtn')}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            openSheetPreview?.({
              bytes,
              fileName,
              pageCount: typeof pageCount === 'number' ? pageCount : 1,
            })
          }
          data-testid="output-preview-pages-btn"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] text-sm font-bold hover:border-[#E52521]/60 active:scale-[0.97] transition-all whitespace-nowrap"
        >
          <Eye className="w-4 h-4 text-[#E52521] shrink-0" />
          <span>{t('previewPagesBtn')}</span>
        </button>

        <button
          type="button"
          onClick={onDownload}
          title={fileName}
          data-testid="output-download-btn"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#09090B] dark:bg-[#FFFFFF] text-white dark:text-[#09090B] text-sm font-bold hover:opacity-90 active:scale-[0.97] transition-all max-w-full min-w-0 overflow-hidden"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span className="truncate min-w-0">
            {t('download')} <bdi>{displayButtonName}</bdi>
          </span>
        </button>

        <ContinueInToolDropdown
          bytes={bytes}
          fileName={fileName}
          onContinueInTool={onContinueInTool}
          currentToolId={currentToolId}
        />
      </div>
    </div>
  );
}
