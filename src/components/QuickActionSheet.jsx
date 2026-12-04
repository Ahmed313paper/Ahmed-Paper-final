import React, { useEffect, useRef } from 'react';
import {
  X,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useI18n } from '../utils/i18n.js';

/**
 * V3.0 Upgraded Quick-Action Bottom Sheet (Center Crimson + FAB)
 * Strictly 3 non-duplicate Arabic actions:
 * 1) استيراد مستند (.pdf, .docx, .pptx)
 * 2) إنشاء PDF مخطط (دفتر ملاحظات)
 * 3) إنشاء مجلد جديد
 */
export function QuickActionSheet({
  isOpen,
  onClose,
  onOpenBlankCreator,
  onCreateFolderRequest,
  onImportPdfFiles,
}) {
  const { isRtl, t } = useI18n();
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const ChevronIcon = isRtl ? ChevronLeft : ChevronRight;

  const handleFileChange = (e) => {
    // Mobile pickers often omit file.type or return application/octet-stream;
    // rely on binary signature validation instead of MIME alone.
    const files = Array.from(e.target.files || []).filter(Boolean);
    e.target.value = '';
    if (files.length > 0) {
      onClose();
      onImportPdfFiles?.(files, { openFirstInReader: true });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-action-sheet-title"
      data-testid="quick-action-sheet"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up ui-chrome w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2A2A30] mx-auto -mt-1" />

        <div className="flex items-center justify-between gap-3">
          <h2
            id="quick-action-sheet-title"
            className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]"
          >
            {t('navQuickAction')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
          multiple
          onChange={handleFileChange}
          className="sr-only"
          data-testid="quick-import-pdf-input"
          aria-label={t('quickActionImportDoc')}
        />

        <div className="space-y-2.5">
          {/* 1. استيراد مستند */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="quick-create-import"
            className="w-full min-h-[66px] flex items-center gap-3.5 p-3.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] hover:border-[#E52521]/60 active:scale-[0.985] transition-all text-start group"
          >
            <span className="w-11 h-11 rounded-xl bg-[#E52521] text-white flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                {t('quickActionImportDoc')}
              </span>
              <span className="block text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                {t('quickActionImportDocDesc')}
              </span>
            </span>
            <ChevronIcon className="w-4 h-4 text-[#A1A1AA] group-hover:text-[#E52521] shrink-0" />
          </button>

          {/* 2. إنشاء PDF مخطط (دفتر ملاحظات) */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenBlankCreator?.();
            }}
            data-testid="quick-create-blank-btn"
            className="w-full min-h-[66px] flex items-center gap-3.5 p-3.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] hover:border-[#E52521]/60 active:scale-[0.985] transition-all text-start group"
          >
            <span className="w-11 h-11 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
              <FilePlus2 className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                {t('quickActionBlankPdf')}
              </span>
              <span className="block text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                {t('quickActionBlankPdfDesc')}
              </span>
            </span>
            <ChevronIcon className="w-4 h-4 text-[#A1A1AA] group-hover:text-[#E52521] shrink-0" />
          </button>

          {/* 3. إنشاء مجلد جديد */}
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateFolderRequest?.();
            }}
            data-testid="quick-create-folder-btn"
            className="w-full min-h-[66px] flex items-center gap-3.5 p-3.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] hover:border-[#E52521]/60 active:scale-[0.985] transition-all text-start group"
          >
            <span className="w-11 h-11 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
              <FolderPlus className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                {t('quickActionNewFolder')}
              </span>
              <span className="block text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                {t('quickActionNewFolderDesc')}
              </span>
            </span>
            <ChevronIcon className="w-4 h-4 text-[#A1A1AA] group-hover:text-[#E52521] shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
}
