import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText,
  Star,
  MoreVertical,
  Upload,
  FolderPlus,
  Folder,
  FolderOpen,
  FolderInput,
  BookOpen,
  Edit3,
  Download,
  Share2,
  Trash2,
  Wrench,
  X,
  ScanLine,
  Sparkles,
  Loader2,
  ArrowRight,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  ShieldCheck,
  RefreshCw,
  HardDrive,
  Maximize2,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';
import { formatDisplayFilename, formatFileSize } from '../../utils/format.js';
import { formatArabicRelativeTime } from '../../utils/storage.js';
import { filterVaultFiles, inferDocTypeFromName, normalizeSearchString } from '../../utils/fileVault.js';
import { playMivraChime } from '../../utils/soundService.js';
import { getNativePdfThumbnail, vibrateSinglePulse } from '../../utils/ahmedPaperNative.ts';
import { resetAncestorUiScrollTop, shouldOpenMenuUpward } from '../../utils/homeScrollUtils.js';

function extractExactExtension(file) {
  const rawExt = String(file?.extension || '').replace(/^\./, '').trim().toLowerCase();
  if (rawExt) return rawExt;
  const name = String(file?.name || '').trim().toLowerCase();
  const m = name.match(/\.([a-z0-9]+)$/);
  if (m) return m[1];
  const dt = String(file?.docType || '').trim().toLowerCase();
  return dt;
}

function matchesStrictFormatFilter(file, formatFilter) {
  if (!formatFilter || formatFilter === 'all') return true;
  const ext = extractExactExtension(file);
  if (formatFilter === 'pdf') return ext === 'pdf';
  if (formatFilter === 'docx') return ext === 'docx' || ext === 'doc';
  if (formatFilter === 'pptx') return ext === 'pptx' || ext === 'ppt';
  return true;
}

function normalizeDocFormat(file) {
  const ext = extractExactExtension(file);
  if (ext === 'doc' || ext === 'docx') return 'docx';
  if (ext === 'ppt' || ext === 'pptx') return 'pptx';
  if (ext === 'pdf') return 'pdf';
  const raw = String(file?.docType || inferDocTypeFromName(file?.name, 'pdf')).toLowerCase();
  if (raw === 'doc' || raw === 'docx') return 'docx';
  if (raw === 'ppt' || raw === 'pptx') return 'pptx';
  return 'pdf';
}

function getDocTypeBadge(file) {
  const docType = normalizeDocFormat(file);
  const badgeCls =
    docType === 'docx'
      ? 'bg-[#2563EB]'
      : docType === 'pptx'
        ? 'bg-[#EA580C]'
        : 'bg-[#DC2626]';
  return { docType, badgeCls };
}

function stripDocExtension(name = '') {
  const raw = String(name || '').trim();
  const stripped = raw.replace(/\.(pdf|docx?|pptx?)$/i, '').trim();
  return stripped || raw;
}

function resolveOriginLabel(file, folderNameById, lang) {
  if (file?.folderId && folderNameById?.get?.(file.folderId)) {
    return folderNameById.get(file.folderId);
  }
  if (file?.relativeFolder) return file.relativeFolder;
  if (file?.folderName) return file.folderName;
  if (file?.sourceTool) return file.sourceTool;
  if (file?.isGenerated) return 'Download/MIRVA/AhmedsPaper';
  if (file?.path) {
    const clean = String(file.path).replace(/^\/+/, '');
    if (clean) return clean;
  }
  return lang === 'en' ? 'Recent Documents' : 'المستندات الأخيرة';
}

function formatFriendlyDeviceFolderName(folder, lang = 'ar') {
  const rawName = String(folder?.folderName || '').trim();
  const relPath = String(folder?.relativePath || folder?.folderPath || '').toLowerCase();
  const nameLower = rawName.toLowerCase();
  const combined = `${nameLower} ${relPath}`;
  const isEn = lang === 'en';

  if (combined.includes('whatsapp business')) {
    return isEn ? 'WhatsApp Business' : 'واتساب للأعمال';
  }
  if (combined.includes('whatsapp')) {
    return isEn ? 'WhatsApp Documents' : 'مستندات واتساب';
  }
  if (combined.includes('telegram')) {
    return isEn ? 'Telegram' : 'تيليغرام';
  }
  if (combined.includes('ahmedspaper') || combined.includes('mirva')) {
    return isEn ? "Ahmed's Paper" : 'أوراق أحمد';
  }
  if (nameLower === 'download' || nameLower === 'downloads') {
    return isEn ? 'Downloads' : 'التنزيلات';
  }
  if (nameLower === 'documents' || nameLower === 'document') {
    return isEn ? 'Documents' : 'المستندات';
  }
  if (nameLower === 'dcim' || nameLower === 'pictures') {
    return isEn ? 'Pictures' : 'الصور';
  }
  if (nameLower === 'screenshots') {
    return isEn ? 'Screenshots' : 'لقطات الشاشة';
  }
  if (nameLower === 'bluetooth') {
    return isEn ? 'Bluetooth' : 'البلوتوث';
  }
  return rawName || (isEn ? 'Documents' : 'المستندات');
}

function FormatCountPills({ pdfCount = 0, docxCount = 0, pptxCount = 0, compact = false }) {
  if (!pdfCount && !docxCount && !pptxCount) return null;
  return (
    <div dir="ltr" className={`flex flex-wrap items-center gap-1.5 ${compact ? 'mt-1' : 'mt-2'}`}>
      {pdfCount > 0 && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#DC2626]/12 text-[#DC2626] dark:bg-[#DC2626]/20 dark:text-[#F87171] text-[10px] font-black tabular-nums">
          <span>PDF</span>
          <span>{pdfCount}</span>
        </span>
      )}
      {docxCount > 0 && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#2563EB]/20 dark:text-[#60A5FA] text-[10px] font-black tabular-nums">
          <span>DOCX</span>
          <span>{docxCount}</span>
        </span>
      )}
      {pptxCount > 0 && (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#EA580C]/12 text-[#EA580C] dark:bg-[#EA580C]/20 dark:text-[#FB923C] text-[10px] font-black tabular-nums">
          <span>PPTX</span>
          <span>{pptxCount}</span>
        </span>
      )}
    </div>
  );
}

const FileRowCard = React.memo(function FileRowCard({
  file,
  folderName = null,
  isFavorite = false,
  onOpenInReader,
  onToggleFavorite,
  onOpenOptionsSheet,
}) {
  const { lang, t } = useI18n();
  const [popping, setPopping] = useState(false);
  const [nativeThumbUrl, setNativeThumbUrl] = useState(null);
  const [isVisibleForThumb, setIsVisibleForThumb] = useState(false);
  const cardRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const longPressOriginRef = useRef(null);
  const longPressFiredRef = useRef(false);

  const starred = Boolean(isFavorite || file.favorite);
  const { docType, badgeCls } = getDocTypeBadge(file);

  // Lazy IntersectionObserver trigger so native PdfRenderer only runs for visible rows
  useEffect(() => {
    if (file.thumbnailDataUrl || docType !== 'pdf' || isVisibleForThumb) return undefined;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsVisibleForThumb(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisibleForThumb(true);
          observer.disconnect();
        }
      },
      { rootMargin: '180px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [file.thumbnailDataUrl, docType, isVisibleForThumb]);

  useEffect(() => {
    if (!isVisibleForThumb || file.thumbnailDataUrl || docType !== 'pdf') return undefined;
    const candidatePath =
      file.nativePath ||
      (typeof file.path === 'string' && file.path.startsWith('/storage/') ? file.path : null);
    if (!candidatePath) return undefined;
    let cancelled = false;
    getNativePdfThumbnail(candidatePath, 240).then((url) => {
      if (!cancelled && url) setNativeThumbUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [isVisibleForThumb, file.thumbnailDataUrl, file.nativePath, file.path, docType]);

  const resolvedThumbnailSrc = file.thumbnailDataUrl || nativeThumbUrl || '';

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => clearLongPress, []);

  const handleCardPointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    if (e.target?.closest?.('button[data-no-longpress="true"]')) return;
    longPressFiredRef.current = false;
    longPressOriginRef.current = { x: e.clientX, y: e.clientY };
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      longPressFiredRef.current = true;
      vibrateSinglePulse().catch(() => {});
      onOpenOptionsSheet?.(file);
    }, 420);
  };

  const handleCardPointerMove = (e) => {
    if (!longPressOriginRef.current || !longPressTimerRef.current) return;
    if (
      Math.hypot(
        e.clientX - longPressOriginRef.current.x,
        e.clientY - longPressOriginRef.current.y
      ) > 14
    ) {
      clearLongPress();
    }
  };

  const handleCardPointerUp = () => {
    clearLongPress();
  };

  const handleStar = (e) => {
    e.stopPropagation();
    setPopping(true);
    window.setTimeout(() => setPopping(false), 240);
    vibrateSinglePulse().catch(() => {});
    onToggleFavorite?.(file);
  };

  const relDate = formatArabicRelativeTime(
    new Date(file.lastOpened || file.lastModified || file.createdAt || Date.now()).toISOString(),
    lang
  );

  const hasPageMeta = Number(file.pageCount) > 0;
  const totalPages = Math.max(1, Number(file.pageCount) || 1);
  const readPage = Math.max(1, Math.min(totalPages, Number(file.lastReadPage) || 1));
  const progressPercent = hasPageMeta
    ? Math.max(0, Math.min(100, Math.round((readPage / totalPages) * 100)))
    : 0;
  const progressLabel =
    lang === 'en' ? `p. ${readPage} / ${totalPages}` : `ص ${readPage} / ${totalPages}`;

  return (
    <div
      ref={cardRef}
      data-testid={`vault-file-row-${file.id}`}
      onPointerDown={handleCardPointerDown}
      onPointerMove={handleCardPointerMove}
      onPointerUp={handleCardPointerUp}
      onPointerCancel={handleCardPointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        clearLongPress();
        vibrateSinglePulse().catch(() => {});
        onOpenOptionsSheet?.(file);
      }}
      style={{
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto 88px',
      }}
      className="ui-chrome group relative flex flex-col gap-2.5 min-w-0 max-w-full rounded-2xl border border-[#E5E7EB]/90 dark:border-white/[0.07] bg-white dark:bg-[#0D0D0F] hover:border-[#DC2626]/40 dark:hover:border-white/[0.15] p-3 select-none transition-colors"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => {
            if (longPressFiredRef.current) {
              longPressFiredRef.current = false;
              return;
            }
            onOpenInReader?.(file);
          }}
          data-testid={`open-file-${file.id}`}
          className="flex-1 min-w-0 flex items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] rounded-xl select-none"
        >
          <div className="w-11 h-14 rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden flex items-center justify-center shrink-0 relative">
            {resolvedThumbnailSrc ? (
              <img
                src={resolvedThumbnailSrc}
                alt={file.name}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            ) : (
              <FileText
                className={`w-5 h-5 ${
                  docType === 'docx'
                    ? 'text-[#2563EB]'
                    : docType === 'pptx'
                      ? 'text-[#EA580C]'
                      : 'text-[#DC2626]'
                }`}
              />
            )}
            <span
              dir="ltr"
              className={`absolute bottom-0.5 right-0.5 px-1 rounded ${badgeCls} text-[8px] font-black text-white leading-tight uppercase`}
            >
              {docType}
            </span>
          </div>

          <div className="min-w-0 flex-1 overflow-hidden">
            <p
              dir="auto"
              title={file.name}
              style={{
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] leading-snug break-words"
            >
              {stripDocExtension(file.name)}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
              {hasPageMeta && (
                <>
                  <span
                    data-testid={`file-progress-${file.id}`}
                    className="font-medium text-[#52525B] dark:text-[#A1A1AA] shrink-0"
                  >
                    {progressLabel}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="shrink-0">{formatFileSize(file.size)}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{relDate}</span>
              {folderName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#09090B] dark:text-[#E4E4E7] font-semibold truncate max-w-[130px]">
                    <Folder className="w-3 h-3 text-[#DC2626] shrink-0" />
                    <span className="truncate">{folderName}</span>
                  </span>
                </>
              )}
            </div>
          </div>
        </button>

        {/* Favorite Star Toggle */}
        <button
          type="button"
          data-no-longpress="true"
          onClick={handleStar}
          data-testid={`fav-file-${file.id}`}
          aria-label={starred ? t('homeFavRemove') : t('homeFavAdd')}
          aria-pressed={starred}
          className={`w-10 h-10 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors select-none ${
            starred
              ? 'text-amber-500 bg-amber-500/10'
              : 'text-[#71717A] hover:text-amber-500 hover:bg-black/5 dark:hover:bg-white/5'
          }`}
        >
          <Star
            className={`w-4 h-4 ${starred ? 'fill-amber-500' : ''} ${
              popping ? 'animate-star-pop' : ''
            }`}
          />
        </button>

        {/* Enlarged 44x44 (w-11 h-11) ⋮ Options Sheet Trigger */}
        <button
          type="button"
          data-no-longpress="true"
          onClick={(e) => {
            e.stopPropagation();
            vibrateSinglePulse().catch(() => {});
            onOpenOptionsSheet?.(file);
          }}
          data-testid={`file-menu-btn-${file.id}`}
          aria-label={t('readerActionsTitle')}
          className="w-11 h-11 rounded-xl text-[#71717A] hover:text-[#09090B] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center justify-center shrink-0 transition-colors select-none"
        >
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>

      {hasPageMeta && (
        <div
          aria-hidden="true"
          className="w-full h-[3px] rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden flex justify-start"
        >
          <div
            data-testid={`file-progress-bar-${file.id}`}
            className="h-full transition-all duration-300"
            style={{
              width: `${progressPercent}%`,
              backgroundColor: '#DC2626',
              borderRadius: '9999px',
            }}
          />
        </div>
      )}
    </div>
  );
});

function DownloadOutputCard({
  file,
  isFavorite = false,
  onOpenInReader,
  onShareFile,
  onToggleFavorite,
  onOpenOptionsSheet,
}) {
  const { lang, t } = useI18n();
  const [nativeThumbUrl, setNativeThumbUrl] = useState(null);
  const { docType, badgeCls } = getDocTypeBadge(file);

  useEffect(() => {
    if (file.thumbnailDataUrl || docType !== 'pdf') return undefined;
    const candidatePath =
      file.nativePath ||
      (typeof file.path === 'string' && file.path.startsWith('/storage/') ? file.path : null);
    if (!candidatePath) return undefined;
    let cancelled = false;
    getNativePdfThumbnail(candidatePath, 240).then((url) => {
      if (!cancelled && url) setNativeThumbUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [file.thumbnailDataUrl, file.nativePath, file.path, docType]);

  const resolvedThumb = file.thumbnailDataUrl || nativeThumbUrl || '';
  const relDate = formatArabicRelativeTime(
    new Date(file.createdAt || file.lastModified || file.lastOpened || Date.now()).toISOString(),
    lang
  );
  const sourceBadge = file.sourceTool
    ? `${t('homeDownloadsFromToolPrefix')} ${file.sourceTool}`
    : file.nativePath
      ? t('homeDownloadsNativePathHint')
      : null;
  const starred = Boolean(isFavorite || file.favorite);

  return (
    <div
      data-testid={`download-output-card-${file.id}`}
      onContextMenu={(e) => {
        e.preventDefault();
        vibrateSinglePulse().catch(() => {});
        onOpenOptionsSheet?.(file);
      }}
      className="ui-chrome relative rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-3.5 space-y-3 hover:border-[#DC2626]/50 transition-colors select-none"
    >
      <div className="flex items-start gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onOpenInReader?.(file)}
          className="w-10 h-12 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden flex items-center justify-center shrink-0 relative"
        >
          {resolvedThumb ? (
            <img
              src={resolvedThumb}
              alt={file.name}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          ) : (
            <FileText className="w-4 h-4 text-[#DC2626]" />
          )}
          <span
            dir="ltr"
            className={`absolute bottom-0.5 right-0.5 px-1 rounded ${badgeCls} text-[8px] font-black text-white leading-tight uppercase`}
          >
            {docType}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => onOpenInReader?.(file)}
            title={file.name}
            className="text-start text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] truncate block w-full"
          >
            <bdi>{formatDisplayFilename(file.name, 34)}</bdi>
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
            {sourceBadge && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#DC2626]/10 text-[#DC2626] font-bold text-[10px]">
                {sourceBadge}
              </span>
            )}
            <span>{formatFileSize(file.size)}</span>
            <span aria-hidden="true">·</span>
            <span>{relDate}</span>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              vibrateSinglePulse().catch(() => {});
              onToggleFavorite?.(file);
            }}
            aria-label={starred ? t('homeFavRemove') : t('homeFavAdd')}
            aria-pressed={starred}
            className={`w-10 h-10 rounded-xl inline-flex items-center justify-center transition-colors ${
              starred
                ? 'text-amber-500 bg-amber-500/10'
                : 'text-[#71717A] hover:text-amber-500 hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <Star className={`w-4 h-4 ${starred ? 'fill-amber-500' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              vibrateSinglePulse().catch(() => {});
              onOpenOptionsSheet?.(file);
            }}
            data-testid={`download-menu-btn-${file.id}`}
            aria-label={t('readerActionsTitle')}
            className="w-11 h-11 rounded-xl text-[#71717A] hover:text-[#09090B] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center justify-center transition-colors"
          >
            <MoreVertical className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Primary Action Strip: Open in Reader | Native Share */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onOpenInReader?.(file)}
          data-testid={`download-open-${file.id}`}
          className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span>{t('homeDownloadsOpenBtn')}</span>
        </button>

        <button
          type="button"
          onClick={() => onShareFile?.(file)}
          data-testid={`download-share-${file.id}`}
          className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#DC2626]/50 text-[#09090B] dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <Share2 className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
          <span>{t('homeDownloadsShareBtn')}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Elevated z-[110] Document Options Bottom Sheet (layered cleanly above Bottom Nav Bar).
 */
function DocumentOptionsBottomSheet({
  file,
  isFavorite,
  onClose,
  onOpenInReader,
  onOpenFocusMode,
  onShareFile,
  onToggleFavorite,
  onMoveToFolder,
  onRename,
  onProcessInTool,
  onDelete,
}) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const { docType, badgeCls } = getDocTypeBadge(file);
  const isDeviceOnly = file.sourceType === 'device' || file.sourceType === 'mirva-download';

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sheetNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      data-testid="doc-options-bottom-sheet"
      onClick={onClose}
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up ui-chrome w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#121216] p-5 pb-[calc(24px+env(safe-area-inset-bottom))] shadow-2xl space-y-3"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2A2A30] mx-auto -mt-1" />

        {/* File Header Summary */}
        <div className="flex items-center gap-3 pb-2 border-b border-[#E5E7EB] dark:border-[#222226]">
          <span
            dir="ltr"
            className={`px-2 py-1 rounded-lg ${badgeCls} text-[10px] font-black text-white uppercase shrink-0`}
          >
            {docType}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-[#09090B] dark:text-white truncate">
              <bdi>{stripDocExtension(file.name)}</bdi>
            </p>
            <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
              {formatFileSize(file.size)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] dark:border-[#222226] inline-flex items-center justify-center text-[#71717A] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Full Action List */}
        <div className="space-y-1">
          <button
            type="button"
            data-testid="sheet-action-open"
            onClick={() => {
              onClose();
              onOpenInReader?.(file);
            }}
            className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <BookOpen className="w-4 h-4 text-[#DC2626] shrink-0" />
            <span>{isEn ? 'Open in Reader' : 'فتح في القارئ'}</span>
          </button>

          <button
            type="button"
            data-testid="sheet-action-focus"
            onClick={() => {
              onClose();
              onOpenFocusMode?.(file);
            }}
            className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <Maximize2 className="w-4 h-4 text-[#DC2626] shrink-0" />
            <span>{isEn ? 'Focus Mode' : 'وضع التركيز'}</span>
          </button>

          <button
            type="button"
            data-testid="sheet-action-share"
            onClick={() => {
              onClose();
              onShareFile?.(file);
            }}
            className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <Share2 className="w-4 h-4 text-[#DC2626] shrink-0" />
            <span>{isEn ? 'Share File' : 'مشاركة الملف'}</span>
          </button>

          <button
            type="button"
            data-testid="sheet-action-favorite"
            onClick={() => {
              vibrateSinglePulse().catch(() => {});
              onToggleFavorite?.(file);
              onClose();
            }}
            className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <Star
              className={`w-4 h-4 shrink-0 ${
                isFavorite ? 'text-amber-500 fill-amber-500' : 'text-[#71717A]'
              }`}
            />
            <span>
              {isFavorite
                ? isEn
                  ? 'Remove from Favorites'
                  : 'إزالة من المفضلة'
                : isEn
                  ? 'Add to Favorites'
                  : 'إضافة إلى المفضلة'}
            </span>
          </button>

          {!isDeviceOnly && file.sourceType !== 'linked' && (
            <button
              type="button"
              data-testid="sheet-action-move"
              onClick={() => {
                onClose();
                onMoveToFolder?.(file);
              }}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <FolderInput className="w-4 h-4 text-[#DC2626] shrink-0" />
              <span>{isEn ? 'Move to Folder' : 'نقل إلى مجلد'}</span>
            </button>
          )}

          {!isDeviceOnly && (
            <button
              type="button"
              data-testid="sheet-action-tool"
              onClick={() => {
                onClose();
                onProcessInTool?.(file);
              }}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <Wrench className="w-4 h-4 text-[#52525B] dark:text-[#A1A1AA] shrink-0" />
              <span>{t('homeFileMenuTool')}</span>
            </button>
          )}

          {file.sourceType !== 'linked' && file.sourceType !== 'device' && (
            <button
              type="button"
              data-testid="sheet-action-rename"
              onClick={() => {
                onClose();
                onRename?.(file);
              }}
              className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              <Edit3 className="w-4 h-4 text-[#52525B] dark:text-[#A1A1AA] shrink-0" />
              <span>{isEn ? 'Rename' : 'إعادة تسمية'}</span>
            </button>
          )}

          {file.sourceType !== 'device' && (
            <>
              <div className="my-1 border-t border-[#E5E7EB] dark:border-[#222226]" />
              <button
                type="button"
                data-testid="sheet-action-delete"
                onClick={() => {
                  onClose();
                  onDelete?.(file);
                }}
                className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-bold text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>{isEn ? 'Delete' : 'حذف'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheetNode, document.body) : sheetNode;
}

/**
 * V4.0 Stage 2 — MIRVA 4-Tab Home Screen Architecture:
 * Exact Order:
 *   1) الأخيرة (Recent) — Top Hero Resume Card + Recent Activity List
 *   2) التحميلات (Downloads) — Studio outputs in /Download/MIRVA/AhmedsPaper/ + local Vault outputs
 *   3) مكتبتي (My Library) — Native Device Folder Discovery + Custom Folders + Format Filter Pills
 *   4) المفضلة (Favorites) — Unified starred documents across Device, Downloads, and Recent
 */
export function HomeHubView({
  files = [],
  linkedFiles = [],
  folders = [],
  openReaderTabs = [],
  searchQuery = '',
  isImporting = false,
  openCreateFolderSignal = 0,
  isNativeAndroid = false,
  storagePermissionGranted = true,
  isScanningDevice = false,
  deviceFolders = [],
  mirvaDownloads = [],
  deviceFavorites = {},
  homeBackHandlerRef = null,
  onRequestStoragePermission,
  onRescanDeviceDocuments,
  onOpenDeviceFile,
  onToggleDeviceFavorite,
  onImportPdfFiles,
  onLinkLocalFolder,
  onOpenSamplePdf,
  onOpenFileInReader,
  onResumeReaderTab,
  onToggleFileFavorite,
  onRenameFile,
  onDownloadFile,
  onShareFile,
  onDeleteFile,
  onProcessFileInTool,
  onOpenScanner,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onAssignFileToFolder,
  onLibraryContextChange,
}) {
  const { lang, isRtl, t } = useI18n();
  const [filterTab, setFilterTab] = useState('recent'); // 'recent' | 'downloads' | 'library' | 'favorites'
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'name' | 'size'
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' | 'asc'
  const [formatFilter, setFormatFilter] = useState('all'); // 'all' | 'pdf' | 'docx' | 'pptx'
  const [activeCustomFolderId, setActiveCustomFolderId] = useState(null);
  const [activeDeviceFolderPath, setActiveDeviceFolderPath] = useState(null);

  const [renamingFile, setRenamingFile] = useState(null);
  const [renameInput, setRenameInput] = useState('');

  const [folderModalMode, setFolderModalMode] = useState(null);
  const [folderNameInput, setFolderNameInput] = useState('');

  const [movingFile, setMovingFile] = useState(null);
  const [optionsSheetFile, setOptionsSheetFile] = useState(null);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  // Wire `mirva:nativeBack` hierarchy: Item Options Sheet -> Rename/Move/Folder Modal -> Library Folder Drill-down
  useEffect(() => {
    if (!homeBackHandlerRef) return undefined;
    homeBackHandlerRef.current = () => {
      if (optionsSheetFile) {
        setOptionsSheetFile(null);
        return true;
      }
      if (renamingFile) {
        setRenamingFile(null);
        return true;
      }
      if (movingFile) {
        setMovingFile(null);
        return true;
      }
      if (folderModalMode) {
        setFolderModalMode(null);
        return true;
      }
      if (activeCustomFolderId || activeDeviceFolderPath) {
        setActiveCustomFolderId(null);
        setActiveDeviceFolderPath(null);
        return true;
      }
      return false;
    };
    return () => {
      if (homeBackHandlerRef) homeBackHandlerRef.current = null;
    };
  }, [
    homeBackHandlerRef,
    optionsSheetFile,
    renamingFile,
    movingFile,
    folderModalMode,
    activeCustomFolderId,
    activeDeviceFolderPath,
  ]);
  const sortMenuRef = useRef(null);
  const importInputRef = useRef(null);
  const homeRootRef = useRef(null);
  const lastFolderSignalRef = useRef(openCreateFolderSignal);

  useEffect(() => {
    if (!sortMenuOpen) return undefined;
    const onOutside = (e) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target)) {
        setSortMenuOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (openCreateFolderSignal > lastFolderSignalRef.current) {
      lastFolderSignalRef.current = openCreateFolderSignal;
      setFilterTab('library');
      setActiveCustomFolderId(null);
      setActiveDeviceFolderPath(null);
      setSortMenuOpen(false);
      setFolderNameInput('');
      setFolderModalMode({ type: 'create' });
    }
  }, [openCreateFolderSignal]);

  const supportsDirectoryPicker =
    !isNativeAndroid &&
    typeof window !== 'undefined' &&
    typeof window.showDirectoryPicker === 'function';

  const combinedFiles = useMemo(() => {
    const map = new Map();
    for (const f of files) map.set(f.id, f);
    for (const lf of linkedFiles) {
      if (!map.has(lf.id)) map.set(lf.id, lf);
    }
    return Array.from(map.values());
  }, [files, linkedFiles]);

  const folderNameById = useMemo(() => {
    const map = new Map();
    for (const folder of folders) {
      map.set(folder.id, folder.name);
    }
    return map;
  }, [folders]);

  const customFolderStatsById = useMemo(() => {
    const map = new Map();
    for (const f of combinedFiles) {
      if (!f.folderId) continue;
      const entry = map.get(f.folderId) || { total: 0, pdf: 0, docx: 0, pptx: 0 };
      entry.total += 1;
      const fmt = normalizeDocFormat(f);
      entry[fmt] = (entry[fmt] || 0) + 1;
      map.set(f.folderId, entry);
    }
    return map;
  }, [combinedFiles]);

  const activeCustomFolder = useMemo(
    () => folders.find((f) => f.id === activeCustomFolderId) || null,
    [folders, activeCustomFolderId]
  );

  const activeDeviceFolder = useMemo(
    () => deviceFolders.find((df) => df.folderPath === activeDeviceFolderPath) || null,
    [deviceFolders, activeDeviceFolderPath]
  );

  useEffect(() => {
    if (activeCustomFolderId && !folders.some((f) => f.id === activeCustomFolderId)) {
      setActiveCustomFolderId(null);
    }
  }, [activeCustomFolderId, folders]);

  useEffect(() => {
    if (
      activeDeviceFolderPath &&
      !deviceFolders.some((df) => df.folderPath === activeDeviceFolderPath)
    ) {
      setActiveDeviceFolderPath(null);
    }
  }, [activeDeviceFolderPath, deviceFolders]);

  const normQuery = useMemo(() => normalizeSearchString(searchQuery), [searchQuery]);

  // Tab 1 (Recent): All recently opened documents sorted by lastOpened descending
  const recentFiles = useMemo(
    () =>
      filterVaultFiles(combinedFiles, {
        filterTab: 'library',
        sortBy,
        sortOrder,
        query: searchQuery,
      }),
    [combinedFiles, sortBy, sortOrder, searchQuery]
  );

  // Top Hero Continue Reading Card on Tab 1 (Recent)
  const heroContinueDoc = useMemo(() => {
    if (filterTab !== 'recent' || searchQuery.trim()) return null;

    const fileById = new Map();
    for (const f of combinedFiles) {
      fileById.set(f.id, f);
    }

    const candidates = [];
    const seenIds = new Set();

    openReaderTabs.forEach((tab, idx) => {
      const vaultFile = fileById.get(tab.id);
      const totalPages = Math.max(1, Number(tab.pageCount) || Number(vaultFile?.pageCount) || 1);
      const currentPage = Math.max(
        1,
        Math.min(totalPages, Number(tab.currentPage) || Number(vaultFile?.lastReadPage) || 1)
      );
      seenIds.add(tab.id);
      const lastOpened =
        Number(vaultFile?.lastOpened) ||
        Number(tab.lastOpened) ||
        Number(vaultFile?.createdAt) ||
        Date.now() - idx;

      candidates.push({
        id: tab.id,
        name: vaultFile?.name || tab.name,
        docType: normalizeDocFormat(vaultFile || tab),
        originLabel: resolveOriginLabel(vaultFile || tab, folderNameById, lang),
        currentPage,
        totalPages,
        lastOpened,
        onOpen: () => onResumeReaderTab?.(tab.id),
      });
    });

    for (const file of combinedFiles) {
      if (seenIds.has(file.id)) continue;
      const totalPages = Math.max(1, Number(file.pageCount) || 1);
      const currentPage = Math.max(1, Math.min(totalPages, Number(file.lastReadPage) || 1));

      candidates.push({
        id: file.id,
        name: file.name,
        docType: normalizeDocFormat(file),
        originLabel: resolveOriginLabel(file, folderNameById, lang),
        currentPage,
        totalPages,
        lastOpened: Number(file.lastOpened) || Number(file.createdAt) || 0,
        onOpen: () => onOpenFileInReader?.(file),
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.lastOpened - a.lastOpened);
    return candidates[0];
  }, [
    filterTab,
    searchQuery,
    combinedFiles,
    openReaderTabs,
    folderNameById,
    lang,
    onResumeReaderTab,
    onOpenFileInReader,
  ]);

  // Tab 2 (Downloads): Merge local Vault generated outputs + native /Download/MIRVA/AhmedsPaper/
  const mergedDownloadFiles = useMemo(() => {
    const vaultGenerated = combinedFiles.filter((f) => Boolean(f.isGenerated));
    const seenPaths = new Set();
    const seenNames = new Set();
    const result = [];

    for (const vf of vaultGenerated) {
      if (vf.nativePath) seenPaths.add(vf.nativePath);
      seenNames.add(String(vf.name || '').toLowerCase());
      result.push(vf);
    }

    for (const nf of mirvaDownloads) {
      if (!nf?.path) continue;
      if (seenPaths.has(nf.path)) continue;
      if (seenNames.has(String(nf.name || '').toLowerCase())) continue;
      seenPaths.add(nf.path);
      result.push({
        id: `mirva-dl-${nf.path}`,
        name: nf.name,
        path: nf.path,
        nativePath: nf.path,
        webUrl: nf.webUrl,
        nativeWebUrl: nf.webUrl,
        extension: nf.extension,
        docType: normalizeDocFormat(nf),
        mimeType: nf.mimeType,
        size: nf.size,
        createdAt: nf.lastModified,
        lastModified: nf.lastModified,
        lastOpened: nf.lastModified,
        folderName: nf.folderName || 'AhmedsPaper',
        relativeFolder: nf.relativeFolder || 'Download/MIRVA/AhmedsPaper',
        sourceType: 'mirva-download',
        isGenerated: true,
        isMirvaDownload: true,
        favorite: Boolean(deviceFavorites?.[nf.path]),
      });
    }

    const filtered = normQuery
      ? result.filter((f) =>
          normalizeSearchString(`${f.name || ''} ${f.sourceTool || ''}`).includes(normQuery)
        )
      : result;

    return filtered.sort(
      (a, b) =>
        (Number(b.createdAt) || Number(b.lastModified) || 0) -
        (Number(a.createdAt) || Number(a.lastModified) || 0)
    );
  }, [combinedFiles, mirvaDownloads, deviceFavorites, normQuery]);

  // Tab 3 (My Library): Filtered Custom Folders & Device Folders + Drill-down files
  const filteredCustomFolders = useMemo(() => {
    return folders.filter((folder) => {
      if (normQuery && !normalizeSearchString(folder.name).includes(normQuery)) {
        return false;
      }
      if (formatFilter === 'all') return true;
      const stats = customFolderStatsById.get(folder.id);
      return Boolean(stats && (stats[formatFilter] || 0) > 0);
    });
  }, [folders, customFolderStatsById, formatFilter, normQuery]);

  const filteredDeviceFolders = useMemo(() => {
    return deviceFolders.filter((df) => {
      const pdfCount = Number(df.counts?.pdf) || 0;
      const docxCount = (Number(df.counts?.docx) || 0) + (Number(df.counts?.doc) || 0);
      const pptxCount = (Number(df.counts?.pptx) || 0) + (Number(df.counts?.ppt) || 0);

      if (formatFilter === 'pdf' && pdfCount === 0) return false;
      if (formatFilter === 'docx' && docxCount === 0) return false;
      if (formatFilter === 'pptx' && pptxCount === 0) return false;

      if (normQuery) {
        const folderHay = normalizeSearchString(`${df.folderName} ${df.relativePath}`);
        const hasMatchingFile = (df.files || []).some((f) =>
          normalizeSearchString(f.name).includes(normQuery)
        );
        return folderHay.includes(normQuery) || hasMatchingFile;
      }
      return true;
    });
  }, [deviceFolders, formatFilter, normQuery]);

  const activeFolderDrillFiles = useMemo(() => {
    if (activeCustomFolder) {
      return combinedFiles
        .filter((f) => f.folderId === activeCustomFolder.id)
        .filter((f) => matchesStrictFormatFilter(f, formatFilter))
        .filter((f) => !normQuery || normalizeSearchString(f.name).includes(normQuery))
        .sort((a, b) => (b.lastOpened || b.createdAt || 0) - (a.lastOpened || a.createdAt || 0));
    }
    if (activeDeviceFolder) {
      return (activeDeviceFolder.files || [])
        .map((nf) => ({
          id: `device-${nf.path}`,
          name: nf.name,
          path: nf.path,
          nativePath: nf.path,
          webUrl: nf.webUrl,
          nativeWebUrl: nf.webUrl,
          extension: nf.extension,
          docType: normalizeDocFormat(nf),
          mimeType: nf.mimeType,
          size: nf.size,
          lastModified: nf.lastModified,
          folderName: nf.folderName,
          folderPath: nf.folderPath,
          relativeFolder: nf.relativeFolder,
          sourceType: 'device',
          favorite: Boolean(deviceFavorites?.[nf.path]),
        }))
        .filter((f) => matchesStrictFormatFilter(f, formatFilter))
        .filter((f) => !normQuery || normalizeSearchString(f.name).includes(normQuery));
    }
    return [];
  }, [activeCustomFolder, activeDeviceFolder, combinedFiles, deviceFavorites, formatFilter, normQuery]);

  // Strict format-filtered flat file list in My Library whenever PDF, DOCX, or PPTX pill is active
  const formatFilteredLibraryFiles = useMemo(() => {
    if (formatFilter === 'all') return [];
    const seen = new Set();
    const list = [];

    const pushIfMatches = (item, originLabel) => {
      if (!item || !item.name) return;
      if (!matchesStrictFormatFilter(item, formatFilter)) return;
      if (normQuery && !normalizeSearchString(item.name).includes(normQuery)) return;
      const key = item.nativePath
        ? `path:${String(item.nativePath).toLowerCase()}`
        : item.id
          ? `id:${item.id}`
          : `name:${String(item.name).toLowerCase()}:${Number(item.size) || 0}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ ...item, _displayOrigin: originLabel });
    };

    // 1. All discovered device folders
    (deviceFolders || []).forEach((df) => {
      const originLabel = formatFriendlyDeviceFolderName(df, lang);
      (df.files || []).forEach((nf) => {
        pushIfMatches(
          {
            id: `device-${nf.path}`,
            name: nf.name,
            path: nf.path,
            nativePath: nf.path,
            webUrl: nf.webUrl,
            nativeWebUrl: nf.webUrl,
            extension: nf.extension,
            docType: normalizeDocFormat(nf),
            mimeType: nf.mimeType,
            size: nf.size,
            lastModified: nf.lastModified,
            folderName: nf.folderName,
            folderPath: nf.folderPath,
            relativeFolder: nf.relativeFolder,
            sourceType: 'device',
            favorite: Boolean(deviceFavorites?.[nf.path]),
          },
          originLabel
        );
      });
    });

    // 2. MIRVA Downloads
    (mirvaDownloads || []).forEach((nf) => {
      pushIfMatches(
        {
          id: `mirva-dl-${nf.path}`,
          name: nf.name,
          path: nf.path,
          nativePath: nf.path,
          webUrl: nf.webUrl,
          nativeWebUrl: nf.webUrl,
          extension: nf.extension,
          docType: normalizeDocFormat(nf),
          mimeType: nf.mimeType,
          size: nf.size,
          lastModified: nf.lastModified,
          sourceType: 'mirva-download',
          favorite: Boolean(deviceFavorites?.[nf.path]),
        },
        lang === 'en' ? 'Downloads • MIRVA' : 'التحميلات • ميرفا'
      );
    });

    // 3. Vault / Custom Folder files
    (combinedFiles || []).forEach((vf) => {
      const originLabel =
        (vf.folderId && folderNameById.get(vf.folderId)) ||
        (vf.folderName ? formatFriendlyDeviceFolderName({ folderName: vf.folderName }, lang) : null) ||
        (lang === 'en' ? 'My Library' : 'مكتبتي');
      pushIfMatches(vf, originLabel);
    });

    return list.sort(
      (a, b) =>
        (Number(b.lastModified) || Number(b.lastOpened) || Number(b.createdAt) || 0) -
        (Number(a.lastModified) || Number(a.lastOpened) || Number(a.createdAt) || 0)
    );
  }, [
    formatFilter,
    deviceFolders,
    mirvaDownloads,
    combinedFiles,
    deviceFavorites,
    folderNameById,
    normQuery,
    lang,
  ]);

  // Tab 4 (Favorites): Unified across Vault/Recent, Downloads, and Device Folders
  const unifiedFavorites = useMemo(() => {
    const result = [];
    const seenPaths = new Set();

    for (const vf of combinedFiles) {
      if (!vf.favorite) continue;
      if (vf.nativePath) seenPaths.add(vf.nativePath);
      result.push(vf);
    }

    for (const [pathKey, df] of Object.entries(deviceFavorites || {})) {
      if (!df || seenPaths.has(pathKey)) continue;
      seenPaths.add(pathKey);
      result.push({
        ...df,
        id: df.id || `device-fav-${pathKey}`,
        nativePath: pathKey,
        sourceType: df.sourceType || 'device',
        docType: normalizeDocFormat(df),
        favorite: true,
      });
    }

    const filtered = normQuery
      ? result.filter((f) => normalizeSearchString(f.name).includes(normQuery))
      : result;

    return filtered.sort(
      (a, b) =>
        (Number(b.lastOpened) || Number(b.lastModified) || Number(b.createdAt) || 0) -
        (Number(a.lastOpened) || Number(a.lastModified) || Number(a.createdAt) || 0)
    );
  }, [combinedFiles, deviceFavorites, normQuery]);

  const handleOpenAnyFile = (file) => {
    if (!file) return;
    if (file.sourceType === 'device' || file.sourceType === 'mirva-download') {
      onOpenDeviceFile?.(file);
    } else {
      onOpenFileInReader?.(file);
    }
  };

  const handleToggleAnyFavorite = (file) => {
    if (!file) return;
    if (file.sourceType === 'device' || file.sourceType === 'mirva-download') {
      onToggleDeviceFavorite?.(file);
    } else {
      onToggleFileFavorite?.(file.id);
    }
  };

  const isFileFavorited = (file) => {
    if (!file) return false;
    if (file.favorite) return true;
    const key = file.nativePath || file.path;
    return Boolean(key && deviceFavorites?.[key]);
  };

  const handleFileInput = (e) => {
    const picked = Array.from(e.target.files || []).filter(Boolean);
    e.target.value = '';
    if (picked.length > 0) {
      onImportPdfFiles?.(picked, { openFirstInReader: true });
    }
  };

  const openRenameModal = (file) => {
    setRenamingFile(file);
    setRenameInput(stripDocExtension(file.name));
  };

  const submitRename = (e) => {
    e.preventDefault();
    if (!renamingFile || !renameInput.trim()) return;
    if (renamingFile.sourceType === 'mirva-download') {
      onRenameFile?.(renamingFile, renameInput.trim());
    } else {
      onRenameFile?.(renamingFile.id, renameInput.trim());
    }
    setRenamingFile(null);
    setRenameInput('');
  };

  const submitFolderModal = async (e) => {
    e.preventDefault();
    const clean = folderNameInput.trim();
    if (!clean || !folderModalMode) return;
    if (folderModalMode.type === 'create') {
      await onCreateFolder?.(clean);
    } else if (folderModalMode.type === 'rename' && folderModalMode.folder) {
      await onRenameFolder?.(folderModalMode.folder.id, clean);
    }
    setFolderModalMode(null);
    setFolderNameInput('');
  };

  // EXACT 4-TAB ORDER: الأخيرة / Recent | التحميلات / Downloads | مكتبتي / My Library | المفضلة / Favorites
  const filterTabs = [
    { id: 'recent', label: t('homeTabRecent') },
    {
      id: 'downloads',
      label: t('homeTabDownloads'),
      badge: mergedDownloadFiles.length > 0 ? mergedDownloadFiles.length : null,
    },
    { id: 'library', label: t('homeTabLibrary') },
    { id: 'favorites', label: t('homeTabFavorites') },
  ];

  const formatPills = [
    { id: 'all', label: t('homeLibraryFilterAll'), activeCls: 'bg-[#09090B] dark:bg-white text-white dark:text-[#09090B]' },
    { id: 'pdf', label: 'PDF', activeCls: 'bg-[#DC2626] text-white' },
    { id: 'docx', label: 'DOCX', activeCls: 'bg-[#2563EB] text-white' },
    { id: 'pptx', label: 'PPTX', activeCls: 'bg-[#EA580C] text-white' },
  ];

  const sortOptions = [
    { id: 'recent', label: t('homeSortRecent') },
    { id: 'name', label: t('homeSortName') },
    { id: 'size', label: t('homeSortSize') },
  ];

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const RowChevron = isRtl ? ChevronLeft : ChevronRight;
  const hasAnyFiles = combinedFiles.length > 0;
  const activeSortOption = sortOptions.find((opt) => opt.id === sortBy) || sortOptions[0];
  const isInsideLibraryFolder = filterTab === 'library' && Boolean(activeCustomFolder || activeDeviceFolder);

  // Inform App header whether contextual "+ مجلد جديد" button should appear (strictly on My Library root)
  useEffect(() => {
    onLibraryContextChange?.({
      isLibraryTab: filterTab === 'library',
      isInsideFolder: isInsideLibraryFolder,
    });
  }, [filterTab, isInsideLibraryFolder, onLibraryContextChange]);

  const subHeaderLabel =
    filterTab === 'downloads'
      ? t('homeTabDownloads')
      : filterTab === 'library'
        ? activeCustomFolder
          ? activeCustomFolder.name
          : activeDeviceFolder
            ? activeDeviceFolder.folderName
            : t('homeTabLibrary')
        : filterTab === 'favorites'
          ? t('homeTabFavorites')
          : t('homeTabRecent');

  const subHeaderCount =
    filterTab === 'downloads'
      ? mergedDownloadFiles.length
      : filterTab === 'library'
        ? isInsideLibraryFolder
          ? activeFolderDrillFiles.length
          : filteredCustomFolders.length + filteredDeviceFolders.length
        : filterTab === 'favorites'
          ? unifiedFavorites.length
          : recentFiles.length;

  return (
    <div
      ref={homeRootRef}
      data-ui-scroll="true"
      data-testid="home-library-container"
      className="no-scrollbar space-y-4"
    >
      <input
        ref={importInputRef}
        type="file"
        accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        multiple
        onChange={handleFileInput}
        className="sr-only"
        data-testid="home-import-pdf-input"
        aria-label={t('homeImportPdf')}
      />

      {/* Row 1 + Row 2 — 4-Tab Switcher & Balanced Utility Sub-Header */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label={t('navHome')}
            data-testid="home-filter-segmented"
            className="ui-chrome grid grid-cols-4 p-[3px] rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] w-full sm:w-auto sm:min-w-[380px]"
          >
            {filterTabs.map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`home-filter-${tab.id}`}
                  onClick={() => {
                    setFilterTab(tab.id);
                    setSortMenuOpen(false);
                    if (tab.id !== 'library') {
                      setActiveCustomFolderId(null);
                      setActiveDeviceFolderPath(null);
                    }
                    resetAncestorUiScrollTop(homeRootRef.current);
                  }}
                  className={`min-h-[34px] px-2 sm:px-3 py-1 rounded-[9px] text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1 select-none ${
                    active
                      ? 'bg-[#DC2626] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#DC2626]/12 text-[#DC2626]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {supportsDirectoryPicker && filterTab === 'library' && (
            <button
              type="button"
              onClick={onLinkLocalFolder}
              data-testid="home-link-folder-btn"
              className="hidden sm:inline-flex min-h-[34px] items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#DC2626]/60 text-xs font-bold text-[#09090B] dark:text-white whitespace-nowrap transition-colors shrink-0 select-none"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#DC2626]" />
              <span>{t('homeLinkFolder')}</span>
            </button>
          )}
        </div>

        {/* Utility Sub-Header — Compact Single Row (merged title + actions for مكتبتي) */}
        <div
          data-testid="home-utility-subheader"
          className="flex items-center justify-between gap-2 min-h-[34px]"
        >
          <div
            data-testid="home-sub-header-label"
            className={`select-none truncate min-w-0 ${
              filterTab === 'library' && !isInsideLibraryFolder
                ? 'text-sm font-extrabold text-[#09090B] dark:text-white'
                : 'text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]'
            }`}
          >
            <span>{subHeaderLabel}</span>{' '}
            <span className="tabular-nums text-xs font-bold text-[#71717A] dark:text-[#A1A1AA]">
              ({subHeaderCount})
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {filterTab === 'recent' && hasAnyFiles && (
              <div ref={sortMenuRef} className="relative">
                <button
                  type="button"
                  data-testid="home-sort-trigger"
                  aria-haspopup="menu"
                  aria-expanded={sortMenuOpen}
                  aria-label={t('homeSortTriggerAria')}
                  onClick={() => setSortMenuOpen((prev) => !prev)}
                  className="ui-chrome h-8 px-3 rounded-full border border-[#E5E7EB] dark:border-white/12 bg-[#F4F4F6] dark:bg-[#141418] text-[#18181B] dark:text-[#F4F4F5] hover:border-[#D4D4D8] dark:hover:border-white/25 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap select-none transition-colors"
                >
                  {sortOrder === 'desc' ? (
                    <ArrowDown className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                  ) : (
                    <ArrowUp className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                  )}
                  <span>{activeSortOption.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 opacity-65 shrink-0 transition-transform duration-150 ${
                      sortMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {sortMenuOpen && (
                  <div
                    role="menu"
                    data-testid="home-sort-popover"
                    className={`ui-chrome absolute top-full mt-1.5 ${
                      isRtl ? 'left-0' : 'right-0'
                    } z-50 min-w-[188px] rounded-2xl border border-[#E5E7EB] dark:border-white/14 bg-white dark:bg-[#121216] shadow-[0_14px_34px_rgba(0,0,0,0.18)] dark:shadow-[0_14px_38px_rgba(0,0,0,0.78)] p-1.5 select-none`}
                  >
                    <div className="space-y-0.5">
                      {sortOptions.map((opt) => {
                        const active = sortBy === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={active}
                            data-testid={`home-sort-${opt.id}`}
                            onClick={() => {
                              setSortBy(opt.id);
                              setSortMenuOpen(false);
                            }}
                            className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 transition-colors ${
                              active
                                ? 'bg-[#DC2626]/10 text-[#DC2626]'
                                : 'text-[#18181B] dark:text-[#E4E4E7] hover:bg-black/5 dark:hover:bg-white/5'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && <Check className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    <div className="h-px bg-[#E5E7EB] dark:bg-white/10 my-1.5" />

                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={sortOrder === 'desc'}
                        data-testid="home-sort-order-desc"
                        onClick={() => {
                          if (sortOrder !== 'desc') {
                            vibrateSinglePulse().catch(() => {});
                            playMivraChime();
                            setSortOrder('desc');
                          }
                          setSortMenuOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                          sortOrder === 'desc'
                            ? 'bg-[#DC2626]/12 text-[#DC2626]'
                            : 'text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <ArrowDown className="w-3 h-3 shrink-0" />
                        <span>{t('homeSortDescLabel')}</span>
                      </button>
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={sortOrder === 'asc'}
                        data-testid="home-sort-order-asc"
                        onClick={() => {
                          if (sortOrder !== 'asc') {
                            vibrateSinglePulse().catch(() => {});
                            playMivraChime();
                            setSortOrder('asc');
                          }
                          setSortMenuOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                          sortOrder === 'asc'
                            ? 'bg-[#DC2626]/12 text-[#DC2626]'
                            : 'text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/5'
                        }`}
                      >
                        <ArrowUp className="w-3 h-3 shrink-0" />
                        <span>{t('homeSortAscLabel')}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1 — الأخيرة (Recent): Hero Continue Reading + Recent Activity */}
      {/* ================================================================= */}
      {filterTab === 'recent' && (
        <div className="space-y-4">
          {heroContinueDoc && (() => {
            const { docType, badgeCls } = getDocTypeBadge(heroContinueDoc);
            const progressPercent = Math.max(
              0,
              Math.min(100, Math.round((heroContinueDoc.currentPage / heroContinueDoc.totalPages) * 100))
            );
            const progressText =
              lang === 'en'
                ? `Page ${heroContinueDoc.currentPage} of ${heroContinueDoc.totalPages}`
                : `صفحة ${heroContinueDoc.currentPage} من ${heroContinueDoc.totalPages}`;

            return (
              <button
                type="button"
                data-testid="continue-reading-hero"
                onClick={heroContinueDoc.onOpen}
                className="ui-chrome group relative overflow-hidden w-full text-start rounded-2xl border border-[#DC2626]/35 bg-white dark:bg-[#111115] hover:border-[#DC2626]/65 shadow-[0_8px_24px_rgba(0,0,0,0.06)] dark:shadow-[0_12px_30px_rgba(0,0,0,0.65)] p-4 select-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_90%_15%,rgba(220,38,38,0.10),transparent_68%)] ltr:bg-[radial-gradient(circle_at_10%_15%,rgba(220,38,38,0.10),transparent_68%)]"
                />

                <div className="relative z-10">
                  {/* Top eyebrow: Continue Reading + Format Badge + Source Origin */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-[#71717A] dark:text-[#A1A1AA] mb-2.5">
                    <BookOpen className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                    <span>{t('homeContinueReading')}</span>
                    <span
                      dir="ltr"
                      className={`px-1.5 py-0.5 rounded ${badgeCls} text-[9px] font-black text-white leading-none uppercase`}
                    >
                      {docType}
                    </span>
                    {heroContinueDoc.originLabel && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/[0.04] dark:bg-white/[0.06] text-[10px] font-semibold text-[#52525B] dark:text-[#D4D4D8] truncate max-w-[180px]">
                        <Folder className="w-2.5 h-2.5 text-[#DC2626] shrink-0" />
                        <span className="truncate">{heroContinueDoc.originLabel}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                    <div className="flex-1 min-w-0 flex items-center gap-3">
                      <div
                        data-testid="continue-reading-hero-badge"
                        className="w-12 h-12 rounded-xl bg-[#DC2626] text-white flex items-center justify-center shrink-0 shadow-[0_6px_18px_rgba(220,38,38,0.35)]"
                      >
                        <BookOpen className="w-6 h-6 text-white" strokeWidth={2.2} />
                      </div>

                      <div className="flex-1 min-w-0">
                        <p
                          dir="auto"
                          title={heroContinueDoc.name}
                          className="text-sm sm:text-[15px] font-extrabold text-[#09090B] dark:text-white leading-snug line-clamp-2 break-words"
                        >
                          {stripDocExtension(heroContinueDoc.name)}
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                          <span>{progressText}</span>
                          <span className="font-extrabold text-[#DC2626]">{progressPercent}%</span>
                        </div>

                        <div
                          role="progressbar"
                          aria-valuemin={1}
                          aria-valuemax={heroContinueDoc.totalPages}
                          aria-valuenow={heroContinueDoc.currentPage}
                          className="mt-1.5 w-full h-[4px] rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden flex justify-start"
                        >
                          <div
                            style={{
                              width: `${Math.max(4, progressPercent)}%`,
                              backgroundColor: '#DC2626',
                              borderRadius: '9999px',
                            }}
                            className="h-full transition-[width] duration-300"
                          />
                        </div>
                      </div>
                    </div>

                    <span
                      data-testid="continue-reading-cta"
                      className="shrink-0 inline-flex items-center justify-center px-4 py-2 rounded-full bg-[#DC2626] group-hover:bg-[#B91C1C] text-white text-xs font-extrabold shadow-[0_4px_12px_rgba(220,38,38,0.28)] transition-colors whitespace-nowrap self-end sm:self-center"
                    >
                      {t('homeContinueResumeBtn')}
                    </span>
                  </div>
                </div>
              </button>
            );
          })()}

          {recentFiles.length === 0 ? (
            <div
              data-testid="home-files-empty"
              className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center mb-4">
                <FileText className="w-6 h-6" />
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                {searchQuery.trim() ? t('homeNoResults') : t('homeEmptyTitle')}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md leading-relaxed">
                {t('homeEmptyDesc')}
              </p>

              {!hasAnyFiles && !searchQuery.trim() && (
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => importInputRef.current?.click()}
                    data-testid="home-import-pdf-btn"
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-60"
                  >
                    {isImporting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span>{t('homeImportPdf')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenScanner}
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#DC2626]/60 text-xs sm:text-sm font-bold text-[#09090B] dark:text-white transition-colors"
                  >
                    <ScanLine className="w-4 h-4 text-[#DC2626]" />
                    <span>{t('quickCreateScanTitle')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenSamplePdf}
                    data-testid="home-try-sample-pdf-btn"
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#DC2626]/60 text-xs sm:text-sm font-bold text-[#09090B] dark:text-white transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-[#DC2626]" />
                    <span>{t('homeTrySampleBtn')}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div data-testid="home-files-list" className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {recentFiles.map((file) => (
                <FileRowCard
                  key={file.id}
                  file={file}
                  folderName={file.folderId ? folderNameById.get(file.folderId) || null : null}
                  isFavorite={isFileFavorited(file)}
                  onOpenInReader={handleOpenAnyFile}
                  onToggleFavorite={handleToggleAnyFavorite}
                  onOpenOptionsSheet={setOptionsSheetFile}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2 — التحميلات (Downloads): Studio Outputs & MIRVA/AhmedsPaper */}
      {/* ================================================================= */}
      {filterTab === 'downloads' && (
        <div className="space-y-3">
          {isNativeAndroid && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-white dark:bg-[#0D0D0F] text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA]">
              <HardDrive className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
              <span dir="ltr" className="truncate">
                /Download/MIRVA/AhmedsPaper/
              </span>
            </div>
          )}

          {mergedDownloadFiles.length === 0 ? (
            <div
              data-testid="home-downloads-empty"
              className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center mb-4">
                <Download className="w-6 h-6" />
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                {searchQuery.trim() ? t('homeNoResults') : t('homeDownloadsEmptyTitle')}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md leading-relaxed">
                {t('homeDownloadsEmptyDesc')}
              </p>
            </div>
          ) : (
            <div data-testid="home-downloads-list" className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {mergedDownloadFiles.map((file) => (
                <DownloadOutputCard
                  key={file.id}
                  file={file}
                  isFavorite={isFileFavorited(file)}
                  onOpenInReader={handleOpenAnyFile}
                  onShareFile={onShareFile}
                  onToggleFavorite={handleToggleAnyFavorite}
                  onOpenOptionsSheet={setOptionsSheetFile}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3 — مكتبتي (My Library): Device Folder Discovery + Custom     */}
      {/* ================================================================= */}
      {filterTab === 'library' && (
        <div className="space-y-4">
          {/* Format Filter Pills: الكل | PDF | DOCX | PPTX */}
          <div
            data-testid="library-format-filters"
            className="flex flex-wrap items-center gap-2"
          >
            {formatPills.map((pill) => {
              const active = formatFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  data-testid={`library-format-pill-${pill.id}`}
                  onClick={() => setFormatFilter(pill.id)}
                  className={`h-8 px-3.5 rounded-full text-xs font-extrabold transition-colors select-none ${
                    active
                      ? pill.activeCls
                      : 'border border-[#E5E7EB] dark:border-white/10 bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* Non-blocking MIRVA Storage Permission Card on Android */}
          {isNativeAndroid && !storagePermissionGranted && (
            <div
              data-testid="library-storage-permission-card"
              className="ui-chrome rounded-2xl border border-[#DC2626]/35 bg-white dark:bg-[#111115] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-[#DC2626]/12 text-[#DC2626] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-[#09090B] dark:text-white leading-snug">
                    {t('homeLibraryStorageCardTitle')}
                  </h3>
                  <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {t('homeLibraryStorageCardDesc')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="library-grant-storage-btn"
                onClick={() => onRequestStoragePermission?.()}
                className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold transition-colors whitespace-nowrap"
              >
                {t('homeLibraryGrantAccessBtn')}
              </button>
            </div>
          )}

          {isInsideLibraryFolder ? (
            /* Folder Drill-Down View (Custom Folder OR Discovered Device Folder) */
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-1">
                <button
                  type="button"
                  data-testid="folder-back-btn"
                  onClick={() => {
                    setActiveCustomFolderId(null);
                    setActiveDeviceFolderPath(null);
                    resetAncestorUiScrollTop(homeRootRef.current);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#DC2626]/60 transition-colors"
                >
                  <BackIcon className="w-3.5 h-3.5 text-[#DC2626]" />
                  <span>{t('homeFoldersBackAll')}</span>
                </button>
                <div className="min-w-0 text-end">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#09090B] dark:text-white truncate max-w-[240px]">
                    <FolderOpen className="w-4 h-4 text-[#DC2626] shrink-0" />
                    <span className="truncate">
                      {activeCustomFolder?.name || formatFriendlyDeviceFolderName(activeDeviceFolder, lang)}
                    </span>
                  </div>
                </div>
              </div>

              {activeFolderDrillFiles.length === 0 ? (
                <div
                  data-testid="home-files-empty"
                  className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-10 text-center flex flex-col items-center"
                >
                  <Folder className="w-8 h-8 text-[#DC2626] mb-3" />
                  <p className="text-sm font-bold text-[#09090B] dark:text-white">
                    {formatFilter !== 'all'
                      ? t('homeLibraryNoFormatFiles')
                      : t('homeFoldersEmptyFolder')}
                  </p>
                </div>
              ) : (
                <div data-testid="home-files-list" className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {activeFolderDrillFiles.map((file) => (
                    <FileRowCard
                      key={file.id}
                      file={file}
                      folderName={activeCustomFolder?.name || activeDeviceFolder?.folderName || null}
                      isFavorite={isFileFavorited(file)}
                      onOpenInReader={handleOpenAnyFile}
                      onToggleFavorite={handleToggleAnyFavorite}
                      onOpenOptionsSheet={setOptionsSheetFile}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : formatFilter !== 'all' ? (
            /* Specific Format Pill Active (PDF / DOCX / PPTX): Strict flat file list with folder origin */
            <div className="space-y-2.5">
              <h3
                data-scrollbar-top-anchor="true"
                data-testid="library-format-files-header"
                className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] uppercase tracking-wide px-0.5"
              >
                {lang === 'en'
                  ? `${formatFilter.toUpperCase()} Files (${formatFilteredLibraryFiles.length})`
                  : `ملفات ${formatFilter.toUpperCase()} (${formatFilteredLibraryFiles.length})`}
              </h3>
              {formatFilteredLibraryFiles.length === 0 ? (
                <div
                  data-testid="home-files-empty"
                  className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-10 text-center flex flex-col items-center"
                >
                  <FileText className="w-8 h-8 text-[#DC2626] mb-3" />
                  <p className="text-sm font-bold text-[#09090B] dark:text-white">
                    {t('homeLibraryNoFormatFiles')}
                  </p>
                </div>
              ) : (
                <div
                  data-testid="library-format-files-list"
                  className="grid grid-cols-1 lg:grid-cols-2 gap-3"
                >
                  {formatFilteredLibraryFiles.map((file) => (
                    <FileRowCard
                      key={file.id}
                      file={file}
                      folderName={file._displayOrigin || null}
                      isFavorite={isFileFavorited(file)}
                      onOpenInReader={handleOpenAnyFile}
                      onToggleFavorite={handleToggleAnyFavorite}
                      onOpenOptionsSheet={setOptionsSheetFile}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Folders Overview (الكل / All): Custom Folders pinned at top + Real Discovered Device Folders */
            <div className="space-y-5">
              {/* Pinned Custom Folders Section (Compact Horizontal Rows) */}
              {filteredCustomFolders.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] uppercase tracking-wide px-0.5">
                    {t('homeLibraryCustomFoldersLabel')}
                  </h3>
                  <div
                    data-testid="home-folders-grid"
                    className="grid grid-cols-1 md:grid-cols-2 gap-2.5"
                  >
                    {filteredCustomFolders.map((folder) => {
                      const stats = customFolderStatsById.get(folder.id) || {
                        total: 0,
                        pdf: 0,
                        docx: 0,
                        pptx: 0,
                      };
                      return (
                        <div
                          key={folder.id}
                          data-testid={`folder-card-${folder.id}`}
                          className="ui-chrome group relative min-h-[68px] p-3 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#DC2626]/60 transition-colors flex items-center gap-3 select-none"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCustomFolderId(folder.id);
                              setActiveDeviceFolderPath(null);
                              resetAncestorUiScrollTop(homeRootRef.current);
                            }}
                            data-testid={`open-folder-${folder.id}`}
                            className="flex-1 min-w-0 flex items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] rounded-xl"
                          >
                            <span className="w-11 h-11 rounded-xl bg-[#DC2626]/12 text-[#DC2626] flex items-center justify-center shrink-0 group-hover:bg-[#DC2626] group-hover:text-white transition-colors">
                              <FolderOpen className="w-5 h-5" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-extrabold text-[#09090B] dark:text-white truncate">
                                {folder.name}
                              </span>
                              <FormatCountPills
                                pdfCount={stats.pdf}
                                docxCount={stats.docx}
                                pptxCount={stats.pptx}
                                compact
                              />
                            </span>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[11px] font-black text-[#09090B] dark:text-white tabular-nums whitespace-nowrap">
                              {stats.total} {t('filesWord')}
                            </span>
                            <button
                              type="button"
                              data-testid={`rename-folder-btn-${folder.id}`}
                              aria-label={`${t('homeFoldersRenameTitle')} ${folder.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFolderNameInput(folder.name);
                                setFolderModalMode({ type: 'rename', folder });
                              }}
                              className="w-7 h-7 rounded-lg text-[#71717A] hover:text-[#09090B] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center justify-center transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              data-testid={`delete-folder-btn-${folder.id}`}
                              aria-label={`${t('homeFileMenuDelete')} ${folder.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteFolder?.(folder.id);
                              }}
                              className="w-7 h-7 rounded-lg text-[#71717A] hover:text-[#DC2626] hover:bg-[#DC2626]/10 inline-flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <RowChevron className="w-4 h-4 text-[#A1A1AA] shrink-0" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Real Discovered Android Device Folders (Compact Horizontal Rows) */}
              {isScanningDevice && filteredDeviceFolders.length === 0 ? (
                <div className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-10 flex items-center justify-center gap-3 text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#DC2626]" />
                  <span>{t('homeLibraryScanningLabel')}</span>
                </div>
              ) : filteredDeviceFolders.length > 0 ? (
                <div className="space-y-2">
                  <h3
                    data-scrollbar-top-anchor="true"
                    data-testid="device-folders-section-header"
                    className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] uppercase tracking-wide px-0.5"
                  >
                    {t('homeLibraryDeviceFoldersLabel')}
                  </h3>
                  <div
                    data-testid="device-folders-grid"
                    className="grid grid-cols-1 md:grid-cols-2 gap-2.5"
                  >
                    {filteredDeviceFolders.map((df) => {
                      const pdfCount = Number(df.counts?.pdf) || 0;
                      const docxCount =
                        (Number(df.counts?.docx) || 0) + (Number(df.counts?.doc) || 0);
                      const pptxCount =
                        (Number(df.counts?.pptx) || 0) + (Number(df.counts?.ppt) || 0);
                      const friendlyLabel = formatFriendlyDeviceFolderName(df, lang);
                      return (
                        <button
                          key={df.folderPath}
                          type="button"
                          data-testid={`device-folder-card-${df.folderName}`}
                          onClick={() => {
                            setActiveDeviceFolderPath(df.folderPath);
                            setActiveCustomFolderId(null);
                            resetAncestorUiScrollTop(homeRootRef.current);
                          }}
                          className="ui-chrome group select-none text-start min-h-[68px] p-3 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#DC2626]/60 active:scale-[0.99] transition-all flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                        >
                          {/* Start (Right in RTL): 44x44 crimson-tinted folder badge */}
                          <span className="w-11 h-11 rounded-xl bg-[#DC2626]/12 text-[#DC2626] flex items-center justify-center shrink-0 group-hover:bg-[#DC2626] group-hover:text-white transition-colors">
                            <Folder className="w-5 h-5" />
                          </span>

                          {/* Center: Friendly folder display name + inline format pills (no raw Android paths) */}
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-extrabold text-[#09090B] dark:text-white truncate">
                              {friendlyLabel}
                            </span>
                            <FormatCountPills
                              pdfCount={pdfCount}
                              docxCount={docxCount}
                              pptxCount={pptxCount}
                              compact
                            />
                          </span>

                          {/* End (Left in RTL): Compact file count pill + chevron */}
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2 py-0.5 rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[11px] font-black text-[#09090B] dark:text-white tabular-nums whitespace-nowrap">
                              {df.total} {t('filesWord')}
                            </span>
                            <RowChevron className="w-4 h-4 text-[#A1A1AA] group-hover:text-[#DC2626] transition-colors shrink-0" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                filteredCustomFolders.length === 0 && (
                  <div
                    data-testid="home-folders-empty"
                    className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
                  >
                    <div className="w-14 h-14 rounded-2xl bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center mb-4">
                      <FolderPlus className="w-6 h-6" />
                    </div>
                    <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                      {formatFilter !== 'all'
                        ? t('homeLibraryNoFormatFiles')
                        : t('homeFoldersEmptyTitle')}
                    </h2>
                    <p className="mt-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md leading-relaxed">
                      {t('homeFoldersEmptyDesc')}
                    </p>
                    <button
                      type="button"
                      data-testid="folders-empty-create-btn"
                      onClick={() => {
                        setFolderNameInput('');
                        setFolderModalMode({ type: 'create' });
                      }}
                      className="mt-5 min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs sm:text-sm font-bold transition-colors"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>{t('homeFoldersCreateTitle')}</span>
                    </button>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4 — المفضلة (Favorites): Unified Starred Documents            */}
      {/* ================================================================= */}
      {filterTab === 'favorites' && (
        unifiedFavorites.length === 0 ? (
          <div
            data-testid="home-files-empty"
            className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center mb-4">
              <Star className="w-6 h-6" />
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
              {searchQuery.trim() ? t('homeNoResults') : t('homeEmptyFavTitle')}
            </h2>
            <p className="mt-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md leading-relaxed">
              {t('homeEmptyFavDesc')}
            </p>
          </div>
        ) : (
          <div data-testid="home-favorites-list" className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {unifiedFavorites.map((file) => (
              <FileRowCard
                key={file.id}
                file={file}
                folderName={
                  file.folderId
                    ? folderNameById.get(file.folderId) || null
                    : file.folderName || null
                }
                isFavorite
                onOpenInReader={handleOpenAnyFile}
                onToggleFavorite={handleToggleAnyFavorite}
                onOpenOptionsSheet={setOptionsSheetFile}
              />
            ))}
          </div>
        )
      )}

      {/* Elevated z-[110] Document Options Bottom Sheet */}
      {optionsSheetFile && (
        <DocumentOptionsBottomSheet
          file={optionsSheetFile}
          isFavorite={isFileFavorited(optionsSheetFile)}
          onClose={() => setOptionsSheetFile(null)}
          onOpenInReader={handleOpenAnyFile}
          onOpenFocusMode={handleOpenAnyFile}
          onShareFile={onShareFile}
          onToggleFavorite={handleToggleAnyFavorite}
          onMoveToFolder={(f) => setMovingFile(f)}
          onRename={openRenameModal}
          onProcessInTool={onProcessFileInTool}
          onDelete={onDeleteFile}
        />
      )}

      {/* Clean Rename File Modal */}
      {renamingFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-file-title"
          data-testid="rename-file-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          onClick={() => setRenamingFile(null)}
        >
          <form
            onSubmit={submitRename}
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-sm rounded-3xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="rename-file-title"
                className="text-base font-extrabold text-[#09090B] dark:text-white"
              >
                {t('homeRenameTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setRenamingFile(null)}
                aria-label={t('close')}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] dark:border-[#222226] inline-flex items-center justify-center text-[#71717A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={renameInput}
              onChange={(e) => setRenameInput(e.target.value)}
              placeholder={t('homeRenamePlaceholder')}
              autoFocus
              data-testid="rename-file-input"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-sm text-[#09090B] dark:text-white focus:outline-none focus:border-[#DC2626]"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenamingFile(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                data-testid="rename-file-save-btn"
                className="px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold"
              >
                {t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Rename Folder Modal */}
      {folderModalMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="folder-modal-title"
          data-testid="folder-editor-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          onClick={() => setFolderModalMode(null)}
        >
          <form
            onSubmit={submitFolderModal}
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-sm rounded-3xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="folder-modal-title"
                className="text-base font-extrabold text-[#09090B] dark:text-white"
              >
                {folderModalMode.type === 'create'
                  ? t('homeFoldersCreateTitle')
                  : t('homeFoldersRenameTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setFolderModalMode(null)}
                aria-label={t('close')}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] dark:border-[#222226] inline-flex items-center justify-center text-[#71717A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={folderNameInput}
              onChange={(e) => setFolderNameInput(e.target.value)}
              placeholder={t('homeFoldersNamePlaceholder')}
              autoFocus
              data-testid="folder-name-input"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-sm text-[#09090B] dark:text-white focus:outline-none focus:border-[#DC2626]"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setFolderModalMode(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={!folderNameInput.trim()}
                data-testid="folder-save-btn"
                className="px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-45 text-white text-xs font-bold"
              >
                {folderModalMode.type === 'create' ? t('homeFoldersCreateConfirm') : t('save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move Document to Folder Modal */}
      {movingFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="move-folder-modal-title"
          data-testid="move-to-folder-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          onClick={() => setMovingFile(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-sm rounded-3xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="move-folder-modal-title"
                className="text-base font-extrabold text-[#09090B] dark:text-white"
              >
                {t('homeFolderMoveModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setMovingFile(null)}
                aria-label={t('close')}
                className="w-8 h-8 rounded-xl border border-[#E5E7EB] dark:border-[#222226] inline-flex items-center justify-center text-[#71717A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
              <bdi>{movingFile.name}</bdi>
            </p>

            <div
              data-ui-scroll="true"
              className="space-y-1.5 max-h-60 overflow-y-auto no-scrollbar"
            >
              <button
                type="button"
                data-testid="assign-folder-none"
                onClick={async () => {
                  await onAssignFileToFolder?.(movingFile.id, null);
                  setMovingFile(null);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                  !movingFile.folderId
                    ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                    : 'border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#DC2626]/50'
                }`}
              >
                <span>{t('homeFolderNoneOption')}</span>
                {!movingFile.folderId && <Check className="w-4 h-4 shrink-0" />}
              </button>

              {folders.map((folder) => {
                const selected = movingFile.folderId === folder.id;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    data-testid={`assign-folder-${folder.id}`}
                    onClick={async () => {
                      await onAssignFileToFolder?.(movingFile.id, folder.id);
                      setMovingFile(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                      selected
                        ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                        : 'border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-white hover:border-[#DC2626]/50'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Folder className="w-4 h-4 text-[#DC2626] shrink-0" />
                      <span className="truncate">{folder.name}</span>
                    </span>
                    {selected && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setMovingFile(null);
                setFilterTab('library');
                setFolderNameInput('');
                setFolderModalMode({ type: 'create' });
              }}
              className="w-full min-h-[38px] rounded-xl border border-dashed border-[#DC2626]/50 text-[#DC2626] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#DC2626]/5 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>{t('homeFoldersCreateTitle')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
