import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Check,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';
import { formatDisplayFilename, formatFileSize } from '../../utils/format.js';
import { formatArabicRelativeTime } from '../../utils/storage.js';
import { filterVaultFiles, inferDocTypeFromName } from '../../utils/fileVault.js';
import { playMivraChime } from '../../utils/soundService.js';
import { resetAncestorUiScrollTop, shouldOpenMenuUpward } from '../../utils/homeScrollUtils.js';

function getDocTypeBadge(file) {
  const docType = file.docType || inferDocTypeFromName(file.name, 'pdf');
  const badgeCls =
    docType === 'docx'
      ? 'bg-[#2563EB]'
      : docType === 'pptx'
        ? 'bg-[#D97706]'
        : 'bg-[#E52521]';
  return { docType, badgeCls };
}

function stripDocExtension(name = '') {
  const raw = String(name || '').trim();
  const stripped = raw.replace(/\.(pdf|docx|pptx)$/i, '').trim();
  return stripped || raw;
}

const FileRowCard = React.memo(function FileRowCard({
  file,
  folderName = null,
  onOpenInReader,
  onToggleFavorite,
  onRenameRequest,
  onMoveToFolderRequest,
  onDownloadFile,
  onDeleteFile,
  onProcessInTool,
}) {
  const { lang, isRtl, t } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuOpenUpward, setMenuOpenUpward] = useState(false);
  const [popping, setPopping] = useState(false);
  const menuRef = useRef(null);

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

  const handleStar = (e) => {
    e.stopPropagation();
    setPopping(true);
    window.setTimeout(() => setPopping(false), 240);
    onToggleFavorite?.(file.id);
  };

  const relDate = formatArabicRelativeTime(
    new Date(file.lastOpened || file.createdAt || Date.now()).toISOString(),
    lang
  );

  const { docType, badgeCls } = getDocTypeBadge(file);
  const totalPages = Math.max(1, Number(file.pageCount) || 1);
  const readPage = Math.max(0, Math.min(totalPages, Number(file.lastReadPage) || 1));
  const progressPercent = Math.max(0, Math.min(100, Math.round((readPage / totalPages) * 100)));
  const progressLabel =
    lang === 'en' ? `p. ${readPage} / ${totalPages}` : `ص ${readPage} / ${totalPages}`;

  return (
    <div
      data-testid={`vault-file-row-${file.id}`}
      style={{
        contentVisibility: menuOpen ? 'visible' : 'auto',
        containIntrinsicSize: 'auto 88px',
      }}
      className="ui-chrome group relative flex flex-col gap-2.5 min-w-0 max-w-full rounded-2xl border border-[#E5E7EB]/90 dark:border-white/[0.07] bg-white dark:bg-[#0D0D0F] hover:border-[#E60026]/40 dark:hover:border-white/[0.15] p-3 select-none transition-colors"
    >
      <div className="flex items-center gap-3 min-w-0">
        {/* Main clickable area -> opens immediately in Focus PDF Reader */}
        <button
          type="button"
          onClick={() => onOpenInReader?.(file)}
          data-testid={`open-file-${file.id}`}
          className="flex-1 min-w-0 flex items-center gap-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E60026] rounded-xl"
        >
          {/* Crisp mini thumbnail with file-type badge */}
          <div className="w-11 h-14 rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#FAFAFA] dark:bg-[#141416] overflow-hidden flex items-center justify-center shrink-0 relative">
            {file.thumbnailDataUrl ? (
              <img
                src={file.thumbnailDataUrl}
                alt={file.name}
                className="w-full h-full object-cover"
                loading="lazy"
              />
            ) : (
              <FileText className="w-5 h-5 text-[#E60026]" />
            )}
            <span
              dir="ltr"
              className={`absolute bottom-0.5 right-0.5 px-1 rounded ${badgeCls} text-[8px] font-black text-white leading-tight uppercase`}
            >
              {docType}
            </span>
          </div>

          {/* File title, calm metadata (NO extension, NO middle truncation, NO fake file path) */}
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
              <span
                data-testid={`file-progress-${file.id}`}
                className="font-medium text-[#52525B] dark:text-[#A1A1AA] shrink-0"
              >
                {progressLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{formatFileSize(file.size)}</span>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{relDate}</span>
              {folderName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#09090B] dark:text-[#E4E4E7] font-semibold truncate max-w-[110px]">
                    <Folder className="w-3 h-3 text-[#E60026] shrink-0" />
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
          onClick={handleStar}
          data-testid={`fav-file-${file.id}`}
          aria-label={file.favorite ? t('homeFavRemove') : t('homeFavAdd')}
          aria-pressed={Boolean(file.favorite)}
          className={`w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 transition-colors ${
            file.favorite
              ? 'text-amber-500 bg-amber-500/10'
              : 'text-[#71717A] hover:text-amber-500 hover:bg-black/5 dark:hover:bg-white/5'
          }`}
        >
          <Star
            className={`w-4 h-4 ${file.favorite ? 'fill-amber-500' : ''} ${
              popping ? 'animate-star-pop' : ''
            }`}
          />
        </button>

        {/* Quick ⋮ Action Menu */}
        <div ref={menuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (!menuOpen && typeof window !== 'undefined' && menuRef.current) {
                const rect = menuRef.current.getBoundingClientRect();
                setMenuOpenUpward(
                  shouldOpenMenuUpward({
                    triggerBottom: rect.bottom,
                    viewportHeight: window.innerHeight,
                  })
                );
              }
              setMenuOpen((prev) => !prev);
            }}
            data-testid={`file-menu-btn-${file.id}`}
            aria-label={t('readerActionsTitle')}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="w-9 h-9 rounded-xl text-[#71717A] hover:text-[#09090B] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center justify-center transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              data-testid={`file-menu-${file.id}`}
              className={`animate-tab-fade absolute ${
                menuOpenUpward ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'
              } ${
                isRtl ? 'left-0' : 'right-0'
              } w-52 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] shadow-2xl p-1.5 z-40`}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenInReader?.(file);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <BookOpen className="w-4 h-4 text-[#E52521]" />
                <span>{t('homeFileMenuOpen')}</span>
              </button>

              {file.sourceType !== 'linked' && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`file-move-folder-btn-${file.id}`}
                  onClick={() => {
                    setMenuOpen(false);
                    onMoveToFolderRequest?.(file);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <FolderInput className="w-4 h-4 text-[#E52521]" />
                  <span>{t('homeFolderMoveMenuItem')}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onProcessInTool?.(file);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <Wrench className="w-4 h-4 text-[#52525B] dark:text-[#A1A1AA]" />
                <span>{t('homeFileMenuTool')}</span>
              </button>

              {file.sourceType !== 'linked' && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid={`file-rename-btn-${file.id}`}
                  onClick={() => {
                    setMenuOpen(false);
                    onRenameRequest?.(file);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <Edit3 className="w-4 h-4 text-[#52525B] dark:text-[#A1A1AA]" />
                  <span>{t('homeFileMenuRename')}</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onDownloadFile?.(file);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-[#09090B] dark:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
              >
                <Download className="w-4 h-4 text-[#52525B] dark:text-[#A1A1AA]" />
                <span>{t('homeFileMenuDownload')}</span>
              </button>

              <div className="my-1 border-t border-[#E5E7EB] dark:border-[#222226]" />

              <button
                type="button"
                role="menuitem"
                data-testid={`file-delete-btn-${file.id}`}
                onClick={() => {
                  setMenuOpen(false);
                  onDeleteFile?.(file);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold text-[#E52521] hover:bg-[#E52521]/10 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{t('homeFileMenuDelete')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Rounded 3px inner reading progress bar aligned inside card padding */}
      <div
        aria-hidden="true"
        className="w-full h-[3px] rounded-full bg-black/[0.08] dark:bg-white/[0.08] overflow-hidden flex justify-start"
      >
        <div
          data-testid={`file-progress-bar-${file.id}`}
          className="h-full transition-all duration-300"
          style={{
            width: `${progressPercent}%`,
            backgroundColor: '#E60026',
            borderRadius: '9999px',
          }}
        />
      </div>
    </div>
  );
});

function DownloadOutputCard({
  file,
  onOpenInReader,
  onDownloadFile,
  onShareFile,
  onDeleteFile,
}) {
  const { lang, t } = useI18n();
  const { docType, badgeCls } = getDocTypeBadge(file);
  const relDate = formatArabicRelativeTime(
    new Date(file.createdAt || file.lastOpened || Date.now()).toISOString(),
    lang
  );
  const sourceBadge = file.sourceTool
    ? `${t('homeDownloadsFromToolPrefix')} ${file.sourceTool}`
    : null;

  return (
    <div
      data-testid={`download-output-card-${file.id}`}
      className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-3.5 space-y-3 hover:border-[#E52521]/50 transition-colors"
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-10 h-12 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] flex items-center justify-center shrink-0 relative">
          <FileText className="w-4 h-4 text-[#E52521]" />
          <span
            dir="ltr"
            className={`absolute bottom-0.5 right-0.5 px-1 rounded ${badgeCls} text-[8px] font-black text-white leading-tight uppercase`}
          >
            {docType}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p
            title={file.name}
            className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] truncate"
          >
            <bdi>{formatDisplayFilename(file.name, 34)}</bdi>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
            {sourceBadge && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#E52521]/10 text-[#E52521] font-bold text-[10px]">
                {sourceBadge}
              </span>
            )}
            <span>{formatFileSize(file.size)}</span>
            <span aria-hidden="true">·</span>
            <span>{relDate}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onDeleteFile?.(file)}
          aria-label={t('homeFileMenuDelete')}
          className="w-8 h-8 rounded-lg text-[#71717A] hover:text-[#E52521] hover:bg-[#E52521]/10 inline-flex items-center justify-center shrink-0 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 3 Quick Actions: فتح | تنزيل للجهاز | مشاركة */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onOpenInReader?.(file)}
          data-testid={`download-open-${file.id}`}
          className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span>{t('homeDownloadsOpenBtn')}</span>
        </button>

        <button
          type="button"
          onClick={() => onDownloadFile?.(file)}
          data-testid={`download-save-${file.id}`}
          className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#E52521]/50 text-[#09090B] dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <Download className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
          <span className="truncate">{t('homeDownloadsSaveDeviceBtn')}</span>
        </button>

        <button
          type="button"
          onClick={() => onShareFile?.(file)}
          data-testid={`download-share-${file.id}`}
          className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#E52521]/50 text-[#09090B] dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
        >
          <Share2 className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
          <span>{t('homeDownloadsShareBtn')}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * V3.0 Upgraded File-First Home Screen:
 * - 4 balanced Arabic tabs: مكتبتي | التحميلات | المجلدات | المفضلة
 * - Compact sort toggle (الأحدث / الاسم / الحجم) inside مكتبتي
 * - Hides large red "استيراد PDF" banner when library has 1+ files (shown ONLY inside empty state)
 * - Upgraded cards with reading progress bar, crisp file-type badge, and NO fake file paths
 * - Full custom Folders management & single-copy Downloads outputs list
 */
export function HomeHubView({
  files = [],
  linkedFiles = [],
  folders = [],
  openReaderTabs = [],
  searchQuery = '',
  isImporting = false,
  openCreateFolderSignal = 0,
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
}) {
  const { lang, isRtl, t } = useI18n();
  const [filterTab, setFilterTab] = useState('library'); // 'library' | 'downloads' | 'folders' | 'favorites'
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'name' | 'size'
  const [sortOrder, setSortOrder] = useState('desc'); // 'desc' | 'asc'
  const [activeFolderId, setActiveFolderId] = useState(null);

  const [renamingFile, setRenamingFile] = useState(null);
  const [renameInput, setRenameInput] = useState('');

  const [folderModalMode, setFolderModalMode] = useState(null); // null | { type: 'create' } | { type: 'rename', folder }
  const [folderNameInput, setFolderNameInput] = useState('');

  const [movingFile, setMovingFile] = useState(null);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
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
      setFilterTab('folders');
      setActiveFolderId(null);
      setSortMenuOpen(false);
      setFolderNameInput('');
      setFolderModalMode({ type: 'create' });
    }
  }, [openCreateFolderSignal]);

  const supportsDirectoryPicker =
    typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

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

  const folderCountById = useMemo(() => {
    const counts = new Map();
    for (const f of combinedFiles) {
      if (f.folderId) {
        counts.set(f.folderId, (counts.get(f.folderId) || 0) + 1);
      }
    }
    return counts;
  }, [combinedFiles]);

  const activeFolder = useMemo(
    () => folders.find((f) => f.id === activeFolderId) || null,
    [folders, activeFolderId]
  );

  // If active folder was deleted, return to root folders grid
  useEffect(() => {
    if (activeFolderId && !folders.some((f) => f.id === activeFolderId)) {
      setActiveFolderId(null);
    }
  }, [activeFolderId, folders]);

  const visibleFiles = useMemo(
    () =>
      filterVaultFiles(combinedFiles, {
        filterTab,
        sortBy: filterTab === 'library' ? sortBy : 'recent',
        sortOrder,
        folderId: filterTab === 'folders' ? activeFolderId : null,
        query: searchQuery,
      }),
    [combinedFiles, filterTab, sortBy, sortOrder, activeFolderId, searchQuery]
  );

  const downloadsCount = useMemo(
    () => combinedFiles.filter((f) => Boolean(f.isGenerated)).length,
    [combinedFiles]
  );

  const heroContinueDoc = useMemo(() => {
    if (filterTab !== 'library' || searchQuery.trim()) return null;

    const fileById = new Map();
    for (const f of combinedFiles) {
      fileById.set(f.id, f);
    }

    const candidates = [];
    const seenIds = new Set();

    openReaderTabs.forEach((tab, idx) => {
      const vaultFile = fileById.get(tab.id);
      const totalPages = Math.max(
        1,
        Number(tab.pageCount) || Number(vaultFile?.pageCount) || 1
      );
      const currentPage = Math.max(
        1,
        Math.min(totalPages, Number(tab.currentPage) || Number(vaultFile?.lastReadPage) || 1)
      );
      seenIds.add(tab.id);
      if (totalPages <= 1 || currentPage >= totalPages) return;

      const lastOpened =
        Number(vaultFile?.lastOpened) ||
        Number(tab.lastOpened) ||
        Number(vaultFile?.createdAt) ||
        Date.now() - idx;

      candidates.push({
        id: tab.id,
        name: vaultFile?.name || tab.name,
        docType: vaultFile?.docType || tab.docType || inferDocTypeFromName(tab.name, 'pdf'),
        thumbnailDataUrl: vaultFile?.thumbnailDataUrl || tab.thumbnailDataUrl || '',
        currentPage,
        totalPages,
        lastOpened,
        hasProgress: currentPage > 1,
        isOpenTab: true,
        onOpen: () => onResumeReaderTab?.(tab.id),
      });
    });

    for (const file of combinedFiles) {
      if (seenIds.has(file.id)) continue;
      const totalPages = Math.max(1, Number(file.pageCount) || 1);
      const currentPage = Math.max(1, Math.min(totalPages, Number(file.lastReadPage) || 1));
      if (totalPages <= 1 || currentPage <= 1 || currentPage >= totalPages) continue;

      candidates.push({
        id: file.id,
        name: file.name,
        docType: file.docType || inferDocTypeFromName(file.name, 'pdf'),
        thumbnailDataUrl: file.thumbnailDataUrl || '',
        currentPage,
        totalPages,
        lastOpened: Number(file.lastOpened) || Number(file.createdAt) || 0,
        hasProgress: true,
        isOpenTab: false,
        onOpen: () => onOpenFileInReader?.(file),
      });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (b.lastOpened !== a.lastOpened) return b.lastOpened - a.lastOpened;
      if (b.hasProgress !== a.hasProgress) return Number(b.hasProgress) - Number(a.hasProgress);
      return Number(b.isOpenTab) - Number(a.isOpenTab);
    });
    return candidates[0];
  }, [filterTab, searchQuery, combinedFiles, openReaderTabs, onResumeReaderTab, onOpenFileInReader]);

  const handleFileInput = (e) => {
    const picked = Array.from(e.target.files || []).filter(Boolean);
    e.target.value = '';
    if (picked.length > 0) {
      onImportPdfFiles?.(picked, { openFirstInReader: true });
    }
  };

  const openRenameModal = (file) => {
    setRenamingFile(file);
    setRenameInput(file.name.replace(/\.(pdf|docx|pptx)$/i, ''));
  };

  const submitRename = (e) => {
    e.preventDefault();
    if (!renamingFile || !renameInput.trim()) return;
    onRenameFile?.(renamingFile.id, renameInput.trim());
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

  const filterTabs = [
    { id: 'library', label: t('homeTabLibrary') },
    { id: 'downloads', label: t('homeTabDownloads'), badge: downloadsCount > 0 ? downloadsCount : null },
    { id: 'folders', label: t('homeTabFolders') },
    { id: 'favorites', label: t('homeTabFavorites') },
  ];

  const sortOptions = [
    { id: 'recent', label: t('homeSortRecent') },
    { id: 'name', label: t('homeSortName') },
    { id: 'size', label: t('homeSortSize') },
  ];

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const hasAnyFiles = combinedFiles.length > 0;
  const activeSortOption = sortOptions.find((opt) => opt.id === sortBy) || sortOptions[0];
  const subHeaderLabel =
    filterTab === 'downloads'
      ? t('homeTabDownloads')
      : filterTab === 'folders'
        ? activeFolder
          ? activeFolder.name
          : t('homeTabFolders')
        : filterTab === 'favorites'
          ? t('homeTabFavorites')
          : t('homeAllFilesLabel');
  const subHeaderCount =
    filterTab === 'folders' && !activeFolder ? folders.length : visibleFiles.length;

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

      {/* Sleek 2-Row Home Controls: Category Switcher + Balanced Utility Sub-Header */}
      <div className="space-y-2.5">
        {/* Row 1 — Sleeker 4-Tab Category Switcher */}
        <div className="flex items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label={t('navHome')}
            data-testid="home-filter-segmented"
            className="ui-chrome grid grid-cols-4 p-[3px] rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] w-full sm:w-auto sm:min-w-[360px]"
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
                    if (tab.id !== 'folders') setActiveFolderId(null);
                    resetAncestorUiScrollTop(homeRootRef.current);
                  }}
                  className={`min-h-[32px] px-2 sm:px-3 py-1 rounded-[9px] text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1 select-none ${
                    active
                      ? 'bg-[#E52521] text-white'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-black tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#E52521]/10 text-[#E52521]'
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
              className="hidden sm:inline-flex min-h-[34px] items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#E52521]/60 text-xs font-bold text-[#09090B] dark:text-white whitespace-nowrap transition-colors shrink-0 select-none"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#E52521]" />
              <span>{t('homeLinkFolder')}</span>
            </button>
          )}
        </div>

        {/* Row 2 — Single Balanced Utility Sub-Header */}
        <div
          data-testid="home-utility-subheader"
          className="flex items-center justify-between gap-2 min-h-[32px]"
        >
          {/* Right Side (RTL Start): Subtle section context label + live item count */}
          <div
            data-testid="home-sub-header-label"
            className="text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] select-none truncate min-w-0"
          >
            <span>{subHeaderLabel}</span>{' '}
            <span className="tabular-nums">({subHeaderCount})</span>
          </div>

          {/* Left Side (RTL End): Compact dark pill sort trigger + opaque popover OR New Folder */}
          <div className="flex items-center gap-2 shrink-0">
            {filterTab === 'library' && hasAnyFiles && (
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
                    <ArrowDown className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
                  ) : (
                    <ArrowUp className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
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
                                ? 'bg-[#E52521]/10 text-[#E52521]'
                                : 'text-[#18181B] dark:text-[#E4E4E7] hover:bg-black/5 dark:hover:bg-white/5'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {active && <Check className="w-3.5 h-3.5 text-[#E52521] shrink-0" />}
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
                            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                              navigator.vibrate(15);
                            }
                            playMivraChime();
                            setSortOrder('desc');
                          }
                          setSortMenuOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                          sortOrder === 'desc'
                            ? 'bg-[#E52521]/12 text-[#E52521]'
                            : 'text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#18181B] dark:hover:text-white'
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
                            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                              navigator.vibrate(15);
                            }
                            playMivraChime();
                            setSortOrder('asc');
                          }
                          setSortMenuOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                          sortOrder === 'asc'
                            ? 'bg-[#E52521]/12 text-[#E52521]'
                            : 'text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#18181B] dark:hover:text-white'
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

            {filterTab === 'folders' && !activeFolder && (
              <button
                type="button"
                data-testid="folders-new-btn"
                onClick={() => {
                  setFolderNameInput('');
                  setFolderModalMode({ type: 'create' });
                }}
                className="h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-full bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-bold whitespace-nowrap transition-colors select-none"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{t('homeFoldersNewBtn')}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Elevated Hero Continue Reading Card (مكتبتي tab only, no search query, unfinished doc) */}
      {heroContinueDoc && (() => {
        const { docType, badgeCls } = getDocTypeBadge(heroContinueDoc);
        const progressPercent = Math.max(
          2,
          Math.min(100, Math.round((heroContinueDoc.currentPage / heroContinueDoc.totalPages) * 100))
        );
        const progressText =
          lang === 'en'
            ? `Page ${heroContinueDoc.currentPage} of ${heroContinueDoc.totalPages}`
            : `ص ${heroContinueDoc.currentPage} من ${heroContinueDoc.totalPages}`;

        return (
          <button
            type="button"
            data-testid="continue-reading-hero"
            onClick={heroContinueDoc.onOpen}
            className="ui-chrome group relative overflow-hidden w-full text-start rounded-2xl border border-[#E60026]/30 bg-white dark:bg-[#111115] hover:border-[#E60026]/55 dark:hover:border-[#E60026]/60 shadow-[0_8px_24px_rgba(0,0,0,0.06)] dark:shadow-[0_12px_30px_rgba(0,0,0,0.65)] p-3.5 sm:p-4 select-none transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E60026]"
          >
            {/* Subtle ~8% radial crimson surface tint */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_90%_15%,rgba(230,0,38,0.08),transparent_68%)] ltr:bg-[radial-gradient(circle_at_10%_15%,rgba(230,0,38,0.08),transparent_68%)]"
            />

            <div className="relative z-10">
              {/* Top eyebrow label */}
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#71717A] dark:text-[#A1A1AA] mb-2.5">
                <BookOpen className="w-3.5 h-3.5 text-[#E60026]/85 shrink-0" />
                <span>{t('homeContinueReading')}</span>
                <span
                  dir="ltr"
                  className={`ms-1 px-1.5 py-0.5 rounded ${badgeCls} text-[9px] font-black text-white leading-none uppercase`}
                >
                  {docType}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 min-w-0">
                {/* Crimson Rounded Reading Icon Badge + Title + Progress */}
                <div className="flex-1 min-w-0 flex items-center gap-3">
                  <div
                    data-testid="continue-reading-hero-badge"
                    className="w-12 h-12 rounded-xl bg-[#E60026] text-white flex items-center justify-center shrink-0 shadow-[0_6px_18px_rgba(230,0,38,0.35)]"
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
                    <p className="mt-1 text-[11px] font-semibold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                      {progressText}
                    </p>

                    {/* Rounded 3px RTL-aware progress bar */}
                    <div
                      role="progressbar"
                      aria-valuemin={1}
                      aria-valuemax={heroContinueDoc.totalPages}
                      aria-valuenow={heroContinueDoc.currentPage}
                      className="mt-2 w-full h-[3px] rounded-full bg-black/[0.08] dark:bg-white/[0.1] overflow-hidden flex justify-start"
                    >
                      <div
                        style={{
                          width: `${progressPercent}%`,
                          backgroundColor: '#E60026',
                          borderRadius: '9999px',
                        }}
                        className="h-full transition-[width] duration-300"
                      />
                    </div>
                  </div>
                </div>

                {/* Compact Crimson Pill CTA on the left side (RTL End) */}
                <span
                  data-testid="continue-reading-cta"
                  className="shrink-0 inline-flex items-center justify-center px-3.5 py-1.5 rounded-full bg-[#E60026] group-hover:bg-[#C80020] text-white text-xs font-extrabold shadow-[0_4px_12px_rgba(230,0,38,0.28)] transition-colors whitespace-nowrap"
                >
                  {t('homeContinueCta')}
                </span>
              </div>
            </div>
          </button>
        );
      })()}

      {/* TAB 3: Custom Folders Grid OR Inside Selected Folder */}
      {filterTab === 'folders' && !activeFolder ? (
        folders.length === 0 ? (
          <div
            data-testid="home-folders-empty"
            className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center mb-4">
              <FolderPlus className="w-6 h-6" />
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
              {t('homeFoldersEmptyTitle')}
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
              className="mt-5 min-h-[42px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs sm:text-sm font-bold transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              <span>{t('homeFoldersCreateTitle')}</span>
            </button>
          </div>
        ) : (
          <div
            data-testid="home-folders-grid"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3"
          >
            {folders.map((folder) => {
              const count = folderCountById.get(folder.id) || 0;
              return (
                <div
                  key={folder.id}
                  data-testid={`folder-card-${folder.id}`}
                  className="ui-chrome group relative rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#E52521]/60 transition-colors flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFolderId(folder.id);
                      resetAncestorUiScrollTop(homeRootRef.current);
                    }}
                    data-testid={`open-folder-${folder.id}`}
                    className="w-full p-4 text-start flex flex-col items-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E52521] rounded-2xl"
                  >
                    <span className="w-10 h-10 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center mb-3 group-hover:bg-[#E52521] group-hover:text-white transition-colors">
                      <FolderOpen className="w-5 h-5" />
                    </span>
                    <span className="text-sm font-extrabold text-[#09090B] dark:text-white truncate w-full">
                      {folder.name}
                    </span>
                    <span className="mt-1 text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                      {count} {t('filesWord')}
                    </span>
                  </button>

                  <div
                    className={`absolute top-2.5 ${
                      isRtl ? 'left-2.5' : 'right-2.5'
                    } flex items-center gap-1`}
                  >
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
                      className="w-7 h-7 rounded-lg text-[#71717A] hover:text-[#E52521] hover:bg-[#E52521]/10 inline-flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filterTab === 'downloads' ? (
        /* TAB 2: التحميلات (Outputs / Generated Files) */
        visibleFiles.length === 0 ? (
          <div
            data-testid="home-downloads-empty"
            className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
          >
            <div className="w-14 h-14 rounded-2xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center mb-4">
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
            {visibleFiles.map((file) => (
              <DownloadOutputCard
                key={file.id}
                file={file}
                onOpenInReader={onOpenFileInReader}
                onDownloadFile={onDownloadFile}
                onShareFile={onShareFile}
                onDeleteFile={onDeleteFile}
              />
            ))}
          </div>
        )
      ) : (
        /* TAB 1 (مكتبتي), TAB 3 Inside Folder, or TAB 4 (المفضلة) */
        <div className="space-y-3">
          {filterTab === 'folders' && activeFolder && (
            <div className="flex items-center justify-between gap-2 pb-1">
              <button
                type="button"
                data-testid="folder-back-btn"
                onClick={() => {
                  setActiveFolderId(null);
                  resetAncestorUiScrollTop(homeRootRef.current);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60 transition-colors"
              >
                <BackIcon className="w-3.5 h-3.5 text-[#E52521]" />
                <span>{t('homeFoldersBackAll')}</span>
              </button>
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#09090B] dark:text-white">
                <FolderOpen className="w-4 h-4 text-[#E52521]" />
                <span>{activeFolder.name}</span>
              </div>
            </div>
          )}

          {visibleFiles.length === 0 ? (
            <div
              data-testid="home-files-empty"
              className="ui-chrome rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] px-6 py-12 text-center flex flex-col items-center"
            >
              <div className="w-14 h-14 rounded-2xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center mb-4">
                {filterTab === 'favorites' ? (
                  <Star className="w-6 h-6" />
                ) : filterTab === 'folders' ? (
                  <Folder className="w-6 h-6" />
                ) : (
                  <FileText className="w-6 h-6" />
                )}
              </div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                {searchQuery.trim()
                  ? t('homeNoResults')
                  : filterTab === 'favorites'
                    ? t('homeEmptyFavTitle')
                    : filterTab === 'folders'
                      ? activeFolder?.name || t('homeTabFolders')
                      : t('homeEmptyTitle')}
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md leading-relaxed">
                {filterTab === 'favorites'
                  ? t('homeEmptyFavDesc')
                  : filterTab === 'folders'
                    ? t('homeFoldersEmptyFolder')
                    : t('homeEmptyDesc')}
              </p>

              {/* Show prominent red "استيراد PDF" button ONLY inside the welcoming empty state when library is completely empty */}
              {filterTab === 'library' && !hasAnyFiles && !searchQuery.trim() && (
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => importInputRef.current?.click()}
                    data-testid="home-import-pdf-btn"
                    className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs sm:text-sm font-bold transition-colors disabled:opacity-60"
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
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#E52521]/60 text-xs sm:text-sm font-bold text-[#09090B] dark:text-white transition-colors"
                  >
                    <ScanLine className="w-4 h-4 text-[#E52521]" />
                    <span>{t('quickCreateScanTitle')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenSamplePdf}
                    data-testid="home-try-sample-pdf-btn"
                    className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#E52521]/60 text-xs sm:text-sm font-bold text-[#09090B] dark:text-white transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-[#E52521]" />
                    <span>{t('homeTrySampleBtn')}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div data-testid="home-files-list" className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {visibleFiles.map((file) => (
                <FileRowCard
                  key={file.id}
                  file={file}
                  folderName={file.folderId ? folderNameById.get(file.folderId) || null : null}
                  onOpenInReader={onOpenFileInReader}
                  onToggleFavorite={onToggleFileFavorite}
                  onRenameRequest={openRenameModal}
                  onMoveToFolderRequest={(f) => setMovingFile(f)}
                  onDownloadFile={onDownloadFile}
                  onDeleteFile={onDeleteFile}
                  onProcessInTool={onProcessFileInTool}
                />
              ))}
            </div>
          )}
        </div>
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
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-sm text-[#09090B] dark:text-white focus:outline-none focus:border-[#E52521]"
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
                className="px-4 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-bold"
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
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-sm text-[#09090B] dark:text-white focus:outline-none focus:border-[#E52521]"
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
                className="px-4 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] disabled:opacity-45 text-white text-xs font-bold"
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
                    ? 'border-[#E52521] bg-[#E52521]/10 text-[#E52521]'
                    : 'border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:border-[#E52521]/50'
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
                        ? 'border-[#E52521] bg-[#E52521]/10 text-[#E52521]'
                        : 'border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-white hover:border-[#E52521]/50'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <Folder className="w-4 h-4 text-[#E52521] shrink-0" />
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
                setFilterTab('folders');
                setFolderNameInput('');
                setFolderModalMode({ type: 'create' });
              }}
              className="w-full min-h-[38px] rounded-xl border border-dashed border-[#E52521]/50 text-[#E52521] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#E52521]/5 transition-colors"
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
