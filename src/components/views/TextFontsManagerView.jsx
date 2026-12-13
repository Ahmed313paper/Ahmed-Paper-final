import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  Download,
  FileArchive,
  Loader2,
  Plus,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n';
import {
  READY_FONTS_PACK_URL,
  classifyImportedFont,
  detectFontFormat,
  extractFontsFromZipBuffer,
  getMergedFontsByCategory,
  inferFontDisplayName,
  isSupportedFontFile,
  isZipArchiveFile,
  normalizeFontNameKey,
  registerFontFaceInDocument,
  sanitizeFontFamilyKey,
  unregisterFontFaceInDocument,
} from '../../utils/fontVaultEngine';
import {
  deleteCustomFontFromVault,
  saveCustomFontToVault,
} from '../../utils/fileVault';
import { validateFileSignature } from '../../utils/fileSecurityValidator.js';
import { playMivraChime } from '../../utils/soundService';

export default function TextFontsManagerView({
  customFonts = [],
  onFontsChanged,
  onClose,
  onNotify,
  hideBackButton = false,
}) {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const [activeTab, setActiveTab] = useState('ar');

  // Single-font confirmation state
  const [pendingImport, setPendingImport] = useState(null);
  const [importName, setImportName] = useState('');
  const [importCategory, setImportCategory] = useState('ar');

  // Multi-file / ZIP batch confirmation state
  const [batchImport, setBatchImport] = useState(null); // { items: [], skippedDuplicates: 0, limitReached: false }
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef(null);

  const visibleFonts = useMemo(
    () => getMergedFontsByCategory(customFonts, activeTab),
    [customFonts, activeTab]
  );

  const customCountInTab = useMemo(
    () => visibleFonts.filter((f) => !f.isDefault).length,
    [visibleFonts]
  );

  const existingNormalizedNames = useMemo(() => {
    const names = [];
    for (const f of customFonts || []) {
      if (f?.name) names.push(f.name);
    }
    return names;
  }, [customFonts]);

  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    // Single standalone font file (non-ZIP) -> open crisp single-font modal with auto-classified category
    if (files.length === 1 && !isZipArchiveFile(files[0])) {
      const file = files[0];
      if (!isSupportedFontFile(file)) {
        onNotify?.(t('fontsInvalidFileError'), 'error');
        return;
      }
      const sigCheck = await validateFileSignature(file, 'font');
      if (!sigCheck.valid) {
        onNotify?.(t('securitySpoofedFileToast'), 'error');
        return;
      }
      try {
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        const inferredName = inferFontDisplayName(file.name);
        const { category } = classifyImportedFont({
          path: file.name,
          bytes,
          fallbackCategory: activeTab,
        });
        setPendingImport({
          fileName: file.name,
          format: detectFontFormat(file.name),
          bytes,
          size: file.size || bytes.byteLength,
        });
        setImportName(inferredName);
        setImportCategory(category);
      } catch {
        onNotify?.(t('fontsInvalidFileError'), 'error');
      }
      return;
    }

    // ZIP archive(s) or multiple font files -> Batch Extract + Auto Arabic/English Classification
    setIsExtracting(true);
    try {
      const seenKeys = new Set(
        existingNormalizedNames.map((n) => normalizeFontNameKey(n)).filter(Boolean)
      );
      const collected = [];
      let totalSkippedDuplicates = 0;
      let anyLimitReached = false;

      for (const file of files) {
        if (isZipArchiveFile(file)) {
          const zipSig = await validateFileSignature(file, 'zip');
          if (!zipSig.valid) {
            onNotify?.(t('securitySpoofedFileToast'), 'error');
            continue;
          }
          const buf = new Uint8Array(await file.arrayBuffer());
          const res = await extractFontsFromZipBuffer(buf, {
            fallbackCategory: activeTab,
            existingNames: Array.from(seenKeys),
          });
          if (res.rejectedReason === 'ZIP_BOMB_RATIO' || res.rejectedReason === 'ZIP_TOO_MANY_ENTRIES' || res.rejectedReason === 'ZIP_TOTAL_SIZE_EXCEEDED') {
            onNotify?.(t('securityZipBombToast'), 'error');
            continue;
          }
          totalSkippedDuplicates += res.skippedDuplicates;
          if (res.limitReached) anyLimitReached = true;
          for (const item of res.items) {
            const key = normalizeFontNameKey(item.name);
            if (key) seenKeys.add(key);
            collected.push(item);
          }
        } else if (isSupportedFontFile(file)) {
          const fontSig = await validateFileSignature(file, 'font');
          if (!fontSig.valid) {
            onNotify?.(t('securitySpoofedFileToast'), 'error');
            continue;
          }
          const displayName = inferFontDisplayName(file.name);
          const normKey = normalizeFontNameKey(displayName);
          if (normKey && seenKeys.has(normKey)) {
            totalSkippedDuplicates++;
            continue;
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          const { category, reason } = classifyImportedFont({
            path: file.webkitRelativePath || file.name,
            bytes,
            fallbackCategory: activeTab,
          });
          if (normKey) seenKeys.add(normKey);
          collected.push({
            tempId: `mfont-${collected.length}-${Math.random().toString(36).slice(2, 6)}`,
            fileName: file.name,
            entryPath: file.name,
            name: displayName,
            format: detectFontFormat(file.name),
            category,
            classificationReason: reason,
            size: bytes.byteLength,
            bytes,
          });
        }
      }

      if (collected.length === 0) {
        onNotify?.(
          totalSkippedDuplicates > 0
            ? `${t('fontsBatchDuplicatesSkipped')} ${totalSkippedDuplicates}`
            : t('fontsBatchNoNewFonts'),
          'info'
        );
        return;
      }

      setBatchImport({
        items: collected,
        skippedDuplicates: totalSkippedDuplicates,
        limitReached: anyLimitReached,
      });
    } catch (err) {
      if (err?.code === 'ZIP_SECURITY_LIMIT') {
        onNotify?.(t('securityZipBombToast'), 'error');
      } else {
        onNotify?.(t('fontsInvalidFileError'), 'error');
      }
    } finally {
      setIsExtracting(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport || isSaving) return;
    const cleanName = importName.trim() || inferFontDisplayName(pendingImport.fileName);
    setIsSaving(true);
    try {
      const id = `font-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const cssFamilyKey = sanitizeFontFamilyKey(id, cleanName);
      const saved = await saveCustomFontToVault({
        id,
        name: cleanName,
        cssFamilyKey,
        category: importCategory === 'en' ? 'en' : 'ar',
        format: pendingImport.format,
        fileName: pendingImport.fileName,
        buffer: pendingImport.bytes,
      });
      if (!saved) throw new Error('Font save failed');
      await registerFontFaceInDocument(saved);
      setActiveTab(saved.category);
      setPendingImport(null);
      setImportName('');
      await onFontsChanged?.();
      playMivraChime();
      onNotify?.(t('fontsImportedToast'), 'success');
    } catch {
      onNotify?.(t('fontsInvalidFileError'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleBatchItemCategory = (tempId) => {
    setBatchImport((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((item) =>
          item.tempId === tempId
            ? { ...item, category: item.category === 'ar' ? 'en' : 'ar' }
            : item
        ),
      };
    });
  };

  const handleRemoveBatchItem = (tempId) => {
    setBatchImport((prev) => {
      if (!prev) return prev;
      const next = prev.items.filter((item) => item.tempId !== tempId);
      return next.length === 0 ? null : { ...prev, items: next };
    });
  };

  const handleConfirmBatchImport = async () => {
    if (!batchImport || batchImport.items.length === 0 || isSaving) return;
    setIsSaving(true);
    try {
      let savedCount = 0;
      let firstSavedCategory = activeTab;
      for (const item of batchImport.items) {
        const id = `font-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${savedCount}`;
        const cssFamilyKey = sanitizeFontFamilyKey(id, item.name);
        const saved = await saveCustomFontToVault({
          id,
          name: item.name,
          cssFamilyKey,
          category: item.category === 'en' ? 'en' : 'ar',
          format: item.format,
          fileName: item.fileName,
          buffer: item.bytes,
        });
        if (saved) {
          await registerFontFaceInDocument(saved);
          if (savedCount === 0) firstSavedCategory = saved.category;
          savedCount++;
        }
      }
      setBatchImport(null);
      setActiveTab(firstSavedCategory);
      await onFontsChanged?.();
      playMivraChime();
      onNotify?.(
        isEn
          ? `${savedCount} fonts imported & activated!`
          : `تم استيراد وتفعيل ${savedCount} خط بنجاح!`,
        'success'
      );
    } catch {
      onNotify?.(t('fontsInvalidFileError'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCustomFont = async (font) => {
    if (!font || font.isDefault) return;
    try {
      unregisterFontFaceInDocument(font);
      await deleteCustomFontFromVault(font.id);
      await onFontsChanged?.();
      onNotify?.(t('fontsDeletedToast'), 'info');
    } catch {
      // ignore
    }
  };

  const batchArCount = batchImport
    ? batchImport.items.filter((i) => i.category === 'ar').length
    : 0;
  const batchEnCount = batchImport
    ? batchImport.items.filter((i) => i.category === 'en').length
    : 0;

  return (
    <div
      data-testid="text-fonts-manager"
      className="space-y-4 animate-in fade-in duration-150"
    >
      {/* Hidden multi-file + .ZIP font picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".ttf,.otf,.woff2,.woff,.zip"
        multiple
        className="hidden"
        onChange={handleFileChange}
        data-testid="fonts-file-input"
      />

      {/* Top Action Bar — Single "+ إدراج" button when embedded in unified Settings sub-page */}
      {hideBackButton ? (
        <div className="flex items-center justify-end">
          <button
            type="button"
            disabled={isExtracting}
            onClick={() => fileInputRef.current?.click()}
            data-testid="fonts-import-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-hover)] text-white text-xs sm:text-sm font-extrabold shadow-md shadow-[var(--accent-crimson)]/25 active:scale-95 disabled:opacity-60 transition-all shrink-0"
          >
            {isExtracting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>{lang === 'ar' ? 'إدراج خط جديد' : 'Import Font'}</span>
          </button>
        </div>
      ) : (
        <div
          dir="ltr"
          className="flex items-center justify-between gap-2 pb-1 border-b border-[var(--border-subtle)]"
        >
          <button
            type="button"
            onClick={onClose}
            data-testid="fonts-back-btn"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:scale-95 transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('back')}</span>
          </button>

          <h2
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            className="text-base font-black text-[var(--text-primary)] truncate text-center"
          >
            {t('fontsManagerTitle')}
          </h2>

          <button
            type="button"
            disabled={isExtracting}
            onClick={() => fileInputRef.current?.click()}
            data-testid="fonts-import-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-hover)] text-white text-xs sm:text-sm font-extrabold shadow-md shadow-[var(--accent-crimson)]/25 active:scale-95 disabled:opacity-60 transition-all shrink-0"
          >
            {isExtracting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            <span>{lang === 'ar' ? 'إدراج' : 'Import'}</span>
          </button>
        </div>
      )}

      {/* Ready Font Pack Download Card (.ZIP) */}
      <div
        data-testid="fonts-ready-pack-card"
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <span className="w-9 h-9 rounded-xl bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)] flex items-center justify-center shrink-0">
            <FileArchive className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)]">
              {t('fontsDownloadReadyPackTitle')}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)] leading-relaxed">
              {t('fontsDownloadReadyPackDesc')}
            </p>
          </div>
        </div>
        <a
          href={READY_FONTS_PACK_URL}
          download="mivra-fonts-pack.zip"
          data-testid="fonts-download-ready-pack-btn"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--accent-crimson)]/50 bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)] hover:bg-[var(--accent-crimson)] hover:text-white text-xs font-extrabold transition-colors shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('fontsDownloadPackBtn')}</span>
        </a>
      </div>

      {/* Segmented Category Tabs: Arabic Fonts | English Fonts */}
      <div
        className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
        role="tablist"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ar'}
          onClick={() => setActiveTab('ar')}
          data-testid="fonts-tab-ar"
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
            activeTab === 'ar'
              ? 'bg-[var(--accent-crimson)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('fontsTabArabic')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'en'}
          onClick={() => setActiveTab('en')}
          data-testid="fonts-tab-en"
          className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
            activeTab === 'en'
              ? 'bg-[var(--accent-crimson)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('fontsTabEnglish')}
        </button>
      </div>

      {/* Extracting status banner */}
      {isExtracting && (
        <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)] text-xs font-bold">
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{t('fontsBatchExtracting')}</span>
        </div>
      )}

      {/* Helper note when user hasn't imported custom fonts yet in this tab */}
      {!isExtracting && customCountInTab === 0 && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-dashed border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
          <Upload className="w-4 h-4 text-[var(--accent-crimson)] shrink-0" />
          <span>{t('fontsEmptyCustom')}</span>
        </div>
      )}

      {/* Live Font Specimen Cards */}
      <div className="space-y-2.5" data-testid="fonts-specimen-list">
        {visibleFonts.map((font) => {
          const isArabicSpecimen = font.category === 'ar';
          const specimenText =
            font.sample ||
            (isArabicSpecimen
              ? 'أبجد هوز — ورقة أحمد 2026'
              : 'The quick brown fox — 123');
          return (
            <div
              key={font.id}
              data-testid={`font-card-${font.id}`}
              className="p-3.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-crimson)]/40 transition-all"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-[var(--bg-surface-hover)] flex items-center justify-center shrink-0">
                    <Type className="w-3.5 h-3.5 text-[var(--accent-crimson)]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[var(--text-primary)] truncate">
                      {font.name}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {font.isDefault ? (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                      {t('fontsDefaultBadge')}
                    </span>
                  ) : (
                    <>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--accent-crimson-soft)] text-[var(--accent-crimson)]">
                        {t('fontsCustomBadge')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomFont(font)}
                        data-testid={`font-delete-${font.id}`}
                        title={t('fontsDeleteFont')}
                        aria-label={t('fontsDeleteFont')}
                        className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10 active:scale-95 transition-all"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div
                dir={isArabicSpecimen ? 'rtl' : 'ltr'}
                style={{ fontFamily: font.cssFamily }}
                className="px-3 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-base sm:text-lg text-[var(--text-primary)] leading-relaxed truncate"
              >
                {isArabicSpecimen ? (font.sampleAr || specimenText) : (font.sampleEn || specimenText)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Single-Font Confirmation Modal */}
      {pendingImport &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            data-ui-scroll="true"
            data-testid="fonts-import-modal"
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
            onClick={() => !isSaving && setPendingImport(null)}
          >
            <div
              data-ui-scroll="true"
              className="no-scrollbar w-full max-w-md max-h-[84dvh] overflow-y-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-black text-[var(--text-primary)]">
                {t('fontsConfirmTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                disabled={isSaving}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                  {t('fontsNameLabel')}
                </label>
                <input
                  type="text"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                  data-testid="fonts-import-name-input"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm font-bold text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-crimson)]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[var(--text-secondary)] mb-1.5">
                  {t('fontsCategoryLabel')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setImportCategory('ar')}
                    data-testid="fonts-import-cat-ar"
                    className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border transition-all flex items-center justify-center gap-1.5 ${
                      importCategory === 'ar'
                        ? 'bg-[var(--accent-crimson-soft)] border-[var(--accent-crimson)] text-[var(--accent-crimson)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {importCategory === 'ar' && <Check className="w-3.5 h-3.5" />}
                    <span>{t('fontsTabArabic')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportCategory('en')}
                    data-testid="fonts-import-cat-en"
                    className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border transition-all flex items-center justify-center gap-1.5 ${
                      importCategory === 'en'
                        ? 'bg-[var(--accent-crimson-soft)] border-[var(--accent-crimson)] text-[var(--accent-crimson)]'
                        : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {importCategory === 'en' && <Check className="w-3.5 h-3.5" />}
                    <span>{t('fontsTabEnglish')}</span>
                  </button>
                </div>
              </div>

              <div className="text-[11px] text-[var(--text-muted)] truncate">
                {pendingImport.fileName} • {Math.max(1, Math.round(pendingImport.size / 1024))} KB
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                disabled={isSaving}
                data-testid="fonts-confirm-save-btn"
                className="px-4 py-2 rounded-xl bg-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-hover)] text-white text-xs font-extrabold shadow-sm disabled:opacity-50"
              >
                {isSaving ? t('processing') : t('fontsSaveBtn')}
              </button>
            </div>
          </div>
          </div>,
          document.body
        )}

      {/* Batch / ZIP Summary & Deduplication Sheet */}
      {batchImport &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            data-ui-scroll="true"
            data-testid="fonts-batch-modal"
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
            onClick={() => !isSaving && setBatchImport(null)}
          >
            <div
              className="animate-sheet-up w-full max-w-lg max-h-[84dvh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-[var(--text-primary)]">
                  {t('fontsBatchModalTitle')}
                </h3>
                <p
                  data-testid="fonts-batch-summary-text"
                  className="mt-1 text-xs font-bold text-[var(--text-secondary)]"
                >
                  {t('fontsBatchDetectedSummary')}{' '}
                  <span className="text-[var(--accent-crimson)] font-extrabold">
                    {batchArCount} {t('fontsBatchArCount')}
                  </span>{' '}
                  {isEn ? 'and' : 'و'}{' '}
                  <span className="text-[var(--text-primary)] font-extrabold">
                    {batchEnCount} {t('fontsBatchEnCount')}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBatchImport(null)}
                disabled={isSaving}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Notices (skipped duplicates / safety limit) */}
            {(batchImport.skippedDuplicates > 0 || batchImport.limitReached) && (
              <div className="px-4 py-2.5 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] space-y-1 text-[11px] text-[var(--text-secondary)]">
                {batchImport.skippedDuplicates > 0 && (
                  <p>
                    {t('fontsBatchDuplicatesSkipped')}{' '}
                    <strong className="text-[var(--text-primary)]">
                      {batchImport.skippedDuplicates}
                    </strong>
                  </p>
                )}
                {batchImport.limitReached && (
                  <p className="text-amber-500 font-semibold">{t('fontsBatchLimitNote')}</p>
                )}
              </div>
            )}

            {/* Scrollable detected fonts list with 1-tap category toggle pills */}
            <div data-ui-scroll="true" className="no-scrollbar flex-1 overflow-y-auto p-4 space-y-2">
              {batchImport.items.map((item) => {
                const reasonLabel =
                  item.classificationReason === 'folder-hint'
                    ? t('fontsAutoReasonFolder')
                    : item.classificationReason === 'cmap-arabic' ||
                        item.classificationReason === 'cmap-latin'
                      ? t('fontsAutoReasonGlyph')
                      : t('fontsAutoReasonFallback');
                return (
                  <div
                    key={item.tempId}
                    data-testid={`batch-font-row-${item.tempId}`}
                    className="px-3 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-extrabold text-[var(--text-primary)] truncate">
                        {item.name}
                      </div>
                      <div className="text-[10px] text-[var(--text-muted)] truncate">
                        {item.fileName} • {Math.max(1, Math.round(item.size / 1024))} KB •{' '}
                        {reasonLabel}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleBatchItemCategory(item.tempId)}
                        data-testid={`batch-font-toggle-${item.tempId}`}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition-colors ${
                          item.category === 'ar'
                            ? 'bg-[var(--accent-crimson-soft)] border-[var(--accent-crimson)]/50 text-[var(--accent-crimson)]'
                            : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                        }`}
                      >
                        {item.category === 'ar'
                          ? isEn
                            ? 'Arabic'
                            : 'عربي'
                          : 'English'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveBatchItem(item.tempId)}
                        aria-label={t('close')}
                        className="p-1 rounded-lg text-[var(--text-muted)] hover:text-red-500 hover:bg-red-500/10"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBatchImport(null)}
                disabled={isSaving}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmBatchImport}
                disabled={isSaving || batchImport.items.length === 0}
                data-testid="fonts-batch-confirm-btn"
                className="px-4 py-2.5 rounded-xl bg-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-hover)] text-white text-xs font-extrabold shadow-sm inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isSaving
                    ? t('processing')
                    : `${t('fontsBatchSaveAllBtn')} (${batchImport.items.length})`}
                </span>
              </button>
            </div>
          </div>
          </div>,
          document.body
        )}
    </div>
  );
}
