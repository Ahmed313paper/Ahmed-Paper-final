import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Folder, Search, X } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import { inferDocTypeFromName, normalizeSearchString } from '../utils/fileVault.js';
import { formatFileSize } from '../utils/format.js';

function getFriendlyFolderOrigin(rawName = '', rawPath = '', lang = 'ar') {
  const combined = `${String(rawName || '').toLowerCase()} ${String(rawPath || '').toLowerCase()}`;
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
    return isEn ? 'Downloads • MIRVA' : 'التحميلات • ميرفا';
  }
  if (combined.includes('download')) {
    return isEn ? 'Downloads' : 'التنزيلات';
  }
  if (combined.includes('document')) {
    return isEn ? 'Documents' : 'المستندات';
  }
  return String(rawName || '').trim() || (isEn ? 'My Library' : 'مكتبتي');
}

function getFormatMeta(file) {
  const ext = String(
    file?.extension || file?.docType || inferDocTypeFromName(file?.name, 'pdf')
  )
    .replace(/^\./, '')
    .toLowerCase();

  if (ext === 'docx' || ext === 'doc') {
    return {
      label: ext === 'doc' ? 'DOC' : 'DOCX',
      badgeCls: 'bg-[#2563EB]/12 text-[#2563EB] dark:bg-[#2563EB]/20 dark:text-[#60A5FA]',
    };
  }
  if (ext === 'pptx' || ext === 'ppt') {
    return {
      label: ext === 'ppt' ? 'PPT' : 'PPTX',
      badgeCls: 'bg-[#EA580C]/12 text-[#EA580C] dark:bg-[#EA580C]/20 dark:text-[#FB923C]',
    };
  }
  return {
    label: 'PDF',
    badgeCls: 'bg-[#DC2626]/12 text-[#DC2626] dark:bg-[#DC2626]/20 dark:text-[#F87171]',
  };
}

/**
 * Global Files-Only Search Modal (z-[110])
 * Searches exclusively documents across all formats (PDF, DOCX, DOC, PPTX, PPT) from
 * device folders (`scanDeviceDocuments`), MIRVA Downloads, Recent, and Favorites — zero tools.
 */
export function FileSearchModal({
  isOpen,
  onClose,
  vaultFiles = [],
  deviceFolders = [],
  mirvaDownloads = [],
  linkedFiles = [],
  folders = [],
  onSelectFile,
}) {
  const { lang, isRtl } = useI18n();
  const isEn = lang === 'en';
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    setQuery('');
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  const folderNameById = useMemo(() => {
    const map = new Map();
    (folders || []).forEach((f) => {
      if (f?.id) map.set(f.id, f.name);
    });
    return map;
  }, [folders]);

  // Aggregate and deduplicate all documents across Device Folders, Downloads, Recent, Favorites, and Linked
  const allDocuments = useMemo(() => {
    const map = new Map();

    const addDoc = (doc) => {
      if (!doc || !doc.name) return;
      const canonicalKey = doc.nativePath
        ? `path:${String(doc.nativePath).toLowerCase()}`
        : doc.id
          ? `id:${doc.id}`
          : `name:${String(doc.name).toLowerCase()}:${Number(doc.size) || 0}`;
      if (!map.has(canonicalKey)) {
        map.set(canonicalKey, doc);
      }
    };

    // 1. Vault files (Recent / Favorites / Local Studio outputs)
    (vaultFiles || []).forEach((f) => {
      const origin =
        (f.folderId && folderNameById.get(f.folderId)) ||
        getFriendlyFolderOrigin(f.folderName || f.sourceTool || '', f.nativePath || f.path || '', lang);
      addDoc({
        ...f,
        _kind: f.nativePath && !f.id ? 'device' : 'vault',
        _origin: origin,
        _sortTs: Number(f.lastOpenedAt || f.updatedAt || f.createdAt || 0),
      });
    });

    // 2. MIRVA Downloads (/Download/MIRVA/AhmedsPaper/)
    (mirvaDownloads || []).forEach((df) => {
      addDoc({
        ...df,
        id: `device:${df.path}`,
        nativePath: df.path,
        nativeWebUrl: df.webUrl,
        docType: inferDocTypeFromName(df.name),
        _kind: 'device',
        _origin: isEn ? 'Downloads • MIRVA' : 'التحميلات • ميرفا',
        _sortTs: Number(df.lastModified || 0),
      });
    });

    // 3. Discovered Device Folders from scanDeviceDocuments()
    (deviceFolders || []).forEach((folder) => {
      const origin = getFriendlyFolderOrigin(
        folder.folderName,
        folder.relativePath || folder.folderPath,
        lang
      );
      (folder.files || []).forEach((df) => {
        addDoc({
          ...df,
          id: `device:${df.path}`,
          nativePath: df.path,
          nativeWebUrl: df.webUrl,
          docType: inferDocTypeFromName(df.name),
          _kind: 'device',
          _origin: origin,
          _sortTs: Number(df.lastModified || 0),
        });
      });
    });

    // 4. Desktop Linked Folder files (if any)
    (linkedFiles || []).forEach((lf) => {
      addDoc({
        ...lf,
        _kind: 'vault',
        _origin: lf.path || (isEn ? 'Linked Folder' : 'مجلد مرتبط'),
        _sortTs: Number(lf.lastOpenedAt || lf.updatedAt || 0),
      });
    });

    return Array.from(map.values()).sort((a, b) => (b._sortTs || 0) - (a._sortTs || 0));
  }, [vaultFiles, mirvaDownloads, deviceFolders, linkedFiles, folderNameById, lang, isEn]);

  const filteredDocs = useMemo(() => {
    const q = normalizeSearchString(query);
    if (!q) return allDocuments.slice(0, 60);
    return allDocuments
      .filter((doc) => {
        const hayName = normalizeSearchString(doc.name || '');
        const hayOrigin = normalizeSearchString(doc._origin || '');
        const hayExt = normalizeSearchString(getFormatMeta(doc).label);
        return hayName.includes(q) || hayOrigin.includes(q) || hayExt.includes(q);
      })
      .slice(0, 80);
  }, [allDocuments, query]);

  if (!isOpen) return null;

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Search Files' : 'البحث في الملفات'}
      data-testid="file-search-modal"
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 pt-[calc(env(safe-area-inset-top)+1rem)] select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[82dvh] rounded-3xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#111114] shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Search Input Header */}
        <div className="shrink-0 p-3.5 border-b border-[#E5E7EB] dark:border-[#222226] flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className={`w-4 h-4 text-[#DC2626] absolute top-1/2 -translate-y-1/2 pointer-events-none ${
                isRtl ? 'right-3.5' : 'left-3.5'
              }`}
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="file-search-input"
              placeholder={
                isEn
                  ? 'Search PDF, Word, PowerPoint files…'
                  : 'ابحث في ملفات PDF و Word و PowerPoint...'
              }
              className={`w-full h-11 ${
                isRtl ? 'pr-10 pl-9' : 'pl-10 pr-9'
              } rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#09090B] text-sm text-[#09090B] dark:text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#DC2626] transition-colors`}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={isEn ? 'Clear search' : 'مسح البحث'}
                className={`absolute top-1/2 -translate-y-1/2 ${
                  isRtl ? 'left-2' : 'right-2'
                } w-7 h-7 rounded-lg text-[#71717A] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="file-search-close"
            aria-label={isEn ? 'Close' : 'إغلاق'}
            className="w-11 h-11 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#09090B] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Result Count Sub-bar */}
        <div className="shrink-0 px-4 py-2 bg-[#FAFAFA] dark:bg-[#0B0B0E] border-b border-[#E5E7EB] dark:border-[#222226] flex items-center justify-between text-[11px] font-bold text-[#71717A]">
          <span>
            {query.trim()
              ? isEn
                ? `Matching documents (${filteredDocs.length})`
                : `المستندات المطابقة (${filteredDocs.length})`
              : isEn
                ? `All documents (${allDocuments.length})`
                : `جميع المستندات (${allDocuments.length})`}
          </span>
          <span className="font-mono text-[10px] opacity-75">PDF • DOCX • PPTX</span>
        </div>

        {/* File Results List (Strictly Files Only — Zero Tools) */}
        <div
          data-ui-scroll="true"
          data-testid="file-search-results"
          className="flex-1 overflow-y-auto no-scrollbar p-2.5 space-y-1.5"
        >
          {filteredDocs.length === 0 ? (
            <div className="py-12 px-4 text-center flex flex-col items-center gap-2">
              <div className="w-12 h-12 rounded-2xl bg-[#DC2626]/10 text-[#DC2626] flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
                {query.trim()
                  ? isEn
                    ? 'No matching files found'
                    : 'لا توجد ملفات مطابقة للبحث'
                  : isEn
                    ? 'No documents discovered yet'
                    : 'لا توجد مستندات بعد'}
              </p>
              <p className="text-xs text-[#71717A] max-w-xs">
                {isEn
                  ? 'Try another file name or open My Library to scan your device folders.'
                  : 'جرّب اسم ملف آخر أو افتح مكتبتي لفحص مجلدات جهازك.'}
              </p>
            </div>
          ) : (
            filteredDocs.map((doc) => {
              const fmt = getFormatMeta(doc);
              return (
                <button
                  key={doc.nativePath || doc.id || doc.name}
                  type="button"
                  data-testid="file-search-result-item"
                  onClick={() => {
                    onClose?.();
                    onSelectFile?.(doc);
                  }}
                  className="w-full p-3 rounded-2xl border border-transparent hover:border-[#DC2626]/45 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] active:scale-[0.99] transition-all flex items-center gap-3 text-start"
                >
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-[10px] font-black tracking-wide shrink-0 ${fmt.badgeCls}`}
                  >
                    {fmt.label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold text-[#09090B] dark:text-white truncate">
                      {doc.name}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 text-[11px] font-medium text-[#71717A] truncate">
                      <span className="inline-flex items-center gap-1 truncate">
                        <Folder className="w-3 h-3 shrink-0 opacity-75" />
                        <span className="truncate">{doc._origin}</span>
                      </span>
                      {Number(doc.size) > 0 && (
                        <>
                          <span>•</span>
                          <span dir="ltr" className="tabular-nums shrink-0">
                            {formatFileSize(doc.size)}
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
