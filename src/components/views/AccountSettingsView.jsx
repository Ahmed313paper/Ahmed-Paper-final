import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import {
  Moon,
  Sun,
  ShieldCheck,
  Trash2,
  Clock,
  CheckCircle2,
  Info,
  Globe,
  Smartphone,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  Share2,
  Copy,
  Check,
  X,
  ArrowRight,
  ArrowLeft,
  RefreshCw,
  WifiOff,
  Type,
  Loader2,
  Volume2,
  Vibrate,
  Download,
  Upload,
  BookOpen,
  ScrollText,
  SunMedium,
  Sparkles,
  ZoomIn,
  Palette,
  Sliders,
  ExternalLink,
  QrCode,
  FileCheck2,
  FolderSync,
} from 'lucide-react';
import QRCode from 'qrcode';
import { APP_ICON_URL } from '../../utils/toolsRegistry.js';
import {
  AHMED_PAPER_PUBLIC_URL,
  APP_CURRENT_VERSION,
  MIRVA_ECOSYSTEM_URL,
} from '../../utils/appUpdater.ts';
import {
  clearNativeThumbnailCache,
  downloadAndInstallApk,
  onApkDownloadProgress,
} from '../../utils/ahmedPaperNative.ts';
import { detectOfflineReadiness } from '../../utils/externalFileHandler.js';
import { useI18n } from '../../utils/i18n.js';
import { formatFileSize } from '../../utils/format.js';
import { playMivraChime } from '../../utils/soundService.js';
import { computeStorageBreakdown } from '../../utils/storageBreakdown.js';
import {
  PDF_ZOOM_MODES,
  loadPdfZoomMode,
  savePdfZoomMode,
} from '../../utils/readerViewportEngine.js';
import { isWakeLockSupported } from '../../utils/wakeLockEngine.js';
import { MivraLogo } from '../MivraLogo.jsx';
import ModuleErrorBoundary from '../ModuleErrorBoundary.jsx';
import { HistoryView } from './HistoryView.jsx';

const TextFontsManagerView = lazy(() => import('./TextFontsManagerView.jsx'));

function SettingsQrModal({ onClose }) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(AHMED_PAPER_PUBLIC_URL, {
      width: 240,
      margin: 2,
      color: { dark: '#09090B', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(AHMED_PAPER_PUBLIC_URL);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Share App via QR' : 'مشاركة التطبيق عبر QR'}
      data-testid="settings-qr-modal"
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4 select-none"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up ui-chrome w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#121216] p-5 sm:p-6 pb-[calc(22px+env(safe-area-inset-bottom))] shadow-2xl space-y-4"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2A2A30] mx-auto -mt-1" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-white">
              {isEn ? 'Share App via QR' : 'مشاركة التطبيق عبر QR'}
            </h2>
            <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {isEn
                ? "Scan the QR code to open Ahmed's Paper on the web or download the app on another phone."
                : "امسح الرمز لفتح Ahmed's Paper على الويب أو تحميل التطبيق على هاتف آخر"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3 py-2">
          <div className="p-3.5 rounded-2xl bg-white border border-[#E5E7EB] shadow-md">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Ahmed's Paper QR"
                className="w-48 h-48 block rounded-lg"
              />
            ) : (
              <div className="w-48 h-48 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#DC2626]" />
              </div>
            )}
          </div>

          <div
            dir="ltr"
            data-testid="settings-qr-canonical-url"
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-xs font-mono font-bold text-center text-[#09090B] dark:text-white truncate"
          >
            {AHMED_PAPER_PUBLIC_URL}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            data-testid="settings-qr-copy-btn"
            className="w-full min-h-[44px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
          >
            {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>
              {copiedUrl
                ? isEn
                  ? 'Link Copied!'
                  : 'تم نسخ الرابط!'
                : isEn
                  ? 'Copy Link'
                  : 'نسخ الرابط'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}

function ToggleSwitch({ checked, disabled = false, onChange, label, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={() => {
        if (!disabled) onChange?.(!checked);
      }}
      className={`select-none relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] disabled:opacity-40 ${
        checked ? 'bg-[#DC2626]' : 'bg-[#D4D4D8] dark:bg-[#2A2A30]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1'
        }`}
      />
    </button>
  );
}

function SettingsCategoryRow({
  icon: Icon,
  title,
  subtitle,
  badge,
  showRedDot = false,
  onClick,
  testId,
}) {
  const { isRtl } = useI18n();
  const Chevron = isRtl ? ChevronLeft : ChevronRight;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="select-none w-full min-h-[66px] px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.03] active:bg-black/[0.05] dark:active:bg-white/[0.06] transition-colors text-start"
    >
      <span className="flex items-center gap-3.5 min-w-0">
        <span className="relative w-10 h-10 rounded-2xl bg-[#DC2626]/12 text-[#DC2626] flex items-center justify-center shrink-0">
          <Icon className="w-5 h-5" />
          {showRedDot && (
            <span
              data-testid="settings-updates-row-dot"
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-[#0D0D0F] animate-pulse"
            />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-[#09090B] dark:text-white truncate">
            {title}
          </span>
          {subtitle && (
            <span className="block mt-0.5 text-[11px] font-medium text-[#52525B] dark:text-[#A1A1AA] truncate">
              {subtitle}
            </span>
          )}
        </span>
      </span>

      <span className="flex items-center gap-2 shrink-0">
        {badge && (
          <span
            data-testid="settings-updates-row-badge"
            className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-extrabold whitespace-nowrap"
          >
            {badge}
          </span>
        )}
        <Chevron className="w-4 h-4 text-[#A1A1AA] shrink-0" />
      </span>
    </button>
  );
}

/**
 * MIRVA V4.0 — Categorized 5 Sub-Page Settings Hub ("الإعدادات بالصفحات الفرعية")
 * 1. المظهر واللغة (Appearance & Language): OLED / Dark / Light + Arabic / English + Fonts + Audio/Haptics
 * 2. القارئ والأداء (Reader & Performance): Default zoom, Keep screen on, PDF render quality, Thumbnail cache clear
 * 3. التخزين والملفات (Storage & Files): MANAGE_EXTERNAL_STORAGE, /Download/MIRVA/AhmedsPaper/, Rescan, Backup/Restore
 * 4. المشاركة والدعم (Share & Support): Canonical QR Share (https://ahmed-paper.vercel.app/), Default Reader Guide, MIRVA Portal
 * 5. حول التطبيق والتحديثات (About App & Updates): SnapTube-Style Native APK Updater vs Web/PWA view
 */
export function AccountSettingsView({
  settings,
  vaultFiles = [],
  vaultStats = { count: 0, totalBytes: 0, favoritesCount: 0, highlightsCount: 0 },
  history = [],
  customFonts = [],
  isInstalledApp = false,
  hasUpdateAvailable = false,
  updateInfo = null,
  isCheckingUpdates = false,
  storagePermissionGranted = true,
  isScanningDevice = false,
  backHandlerRef = null,
  onCheckUpdates,
  onOpenDownloadCenter,
  onRequestStoragePermission,
  onRescanDeviceDocuments,
  onUpdateSettings,
  onDeleteFile,
  onClearTempCache,
  onExportBackup,
  onImportBackup,
  onOpenTool,
  onDeleteHistoryEntry,
  onClearHistory,
  onFontsChanged,
  onOpenSecretGame,
  onNotify,
  onSubPageOpenChange,
}) {
  const { lang, isRtl, t } = useI18n();
  const isEn = lang === 'en';
  const isNative = useMemo(() => {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  }, []);

  const [activeSubPage, setActiveSubPage] = useState(null); // null | 'appearance' | 'reader' | 'storage' | 'share' | 'about'
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [showHistorySubView, setShowHistorySubView] = useState(false);
  const [showFontsSubView, setShowFontsSubView] = useState(false);

  const [storageBreakdown, setStorageBreakdown] = useState(null);
  const [isClearingTemp, setIsClearingTemp] = useState(false);
  const [isClearingThumbs, setIsClearingThumbs] = useState(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [lastBackupReport, setLastBackupReport] = useState('');
  const [offlineStatus, setOfflineStatus] = useState(null);
  const [pdfZoomMode, setPdfZoomMode] = useState(loadPdfZoomMode);

  // Live APK download state (0% -> 100%)
  const [apkDownloadState, setApkDownloadState] = useState({
    active: false,
    progress: 0,
    error: '',
  });

  const backupInputRef = useRef(null);
  const wakeLockSupported = useMemo(() => isWakeLockSupported(), []);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  // Wire Android hardware/gesture back (`mirva:nativeBack`) hierarchy for Settings sub-pages
  useEffect(() => {
    if (!backHandlerRef) return undefined;
    backHandlerRef.current = () => {
      if (qrModalOpen) {
        setQrModalOpen(false);
        return true;
      }
      if (showFontsSubView) {
        setShowFontsSubView(false);
        return true;
      }
      if (showHistorySubView) {
        setShowHistorySubView(false);
        return true;
      }
      if (activeSubPage) {
        setActiveSubPage(null);
        return true;
      }
      return false;
    };
    return () => {
      if (backHandlerRef) backHandlerRef.current = null;
    };
  }, [backHandlerRef, qrModalOpen, showFontsSubView, showHistorySubView, activeSubPage]);

  useEffect(() => {
    let active = true;
    computeStorageBreakdown({ vaultFiles, customFonts })
      .then((res) => {
        if (active) setStorageBreakdown(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [vaultFiles, customFonts]);

  useEffect(() => {
    if (activeSubPage !== 'about') return undefined;
    let active = true;
    detectOfflineReadiness()
      .then((info) => {
        if (active) setOfflineStatus(info);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeSubPage]);

  useEffect(() => {
    if (!isNative) return undefined;
    return onApkDownloadProgress((evt) => {
      const pct = Number(evt?.progress);
      setApkDownloadState((prev) => ({
        ...prev,
        active: true,
        progress: Number.isFinite(pct) && pct >= 0 ? Math.min(100, pct) : prev.progress,
      }));
    });
  }, [isNative]);

  const effectiveHasUpdate = Boolean(hasUpdateAvailable || updateInfo?.hasUpdate);
  const latestVersion = updateInfo?.latestVersion || APP_CURRENT_VERSION;

  const handleClearThumbnailCache = async () => {
    if (isClearingThumbs) return;
    setIsClearingThumbs(true);
    try {
      await clearNativeThumbnailCache();
      onNotify?.(
        isEn ? 'PDF cover thumbnail cache cleared.' : 'تم مسح كاش مصغّرات أغلفة PDF بنجاح.',
        'success'
      );
    } finally {
      setIsClearingThumbs(false);
    }
  };

  const handleClearTemp = async () => {
    if (isClearingTemp) return;
    setIsClearingTemp(true);
    try {
      await onClearTempCache?.();
      const refreshed = await computeStorageBreakdown({ vaultFiles, customFonts });
      setStorageBreakdown(refreshed);
    } finally {
      setIsClearingTemp(false);
    }
  };

  const handleTriggerExportBackup = async () => {
    if (isExportingBackup || !onExportBackup) return;
    setIsExportingBackup(true);
    try {
      const res = await onExportBackup();
      if (res?.filename) {
        setLastBackupReport(
          isEn
            ? `Exported ${res.filename} (${res.foldersCount} folders, ${res.filesCount} docs)`
            : `تم تصدير ${res.filename} (${res.foldersCount} مجلد، ${res.filesCount} مستند)`
        );
      }
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleTriggerImportBackup = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup || isImportingBackup) return;
    setIsImportingBackup(true);
    try {
      const res = await onImportBackup(file);
      if (res?.ok) {
        setLastBackupReport(
          isEn
            ? `Restored: +${res.foldersAdded} folders, ${res.filesUpdated} documents synced.`
            : `تمت الاستعادة: +${res.foldersAdded} مجلد، وتحديث ${res.filesUpdated} مستند.`
        );
      }
    } finally {
      setIsImportingBackup(false);
    }
  };

  const handleInstallNativeUpdate = async () => {
    const url = updateInfo?.apkDownloadUrl;
    if (!url) {
      if (updateInfo?.html_url) {
        window.open(updateInfo.html_url, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    setApkDownloadState({ active: true, progress: 4, error: '' });
    try {
      const res = await downloadAndInstallApk(url, latestVersion);
      if (res?.needsInstallPermission) {
        setApkDownloadState({ active: false, progress: 0, error: '' });
        onNotify?.(
          isEn
            ? 'Please enable "Install unknown apps" for Ahmed\'s Paper, then tap Update again.'
            : 'يرجى تفعيل صلاحية «تثبيت التطبيقات غير المعروفة» لأحمد بيبر ثم الضغط على تحديث مجدداً.',
          'info'
        );
        return;
      }
      if (res?.started) {
        setApkDownloadState({ active: false, progress: 100, error: '' });
      } else {
        setApkDownloadState({
          active: false,
          progress: 0,
          error: isEn ? 'Could not start APK update download.' : 'تعذّر بدء تنزيل التحديث.',
        });
      }
    } catch {
      setApkDownloadState({
        active: false,
        progress: 0,
        error: isEn ? 'Download failed. Please check your connection.' : 'فشل التنزيل. يرجى التحقق من الاتصال.',
      });
    }
  };

  // Inform App shell whenever any Settings sub-page (including Fonts & History) is active
  // so main TopHeader & Bottom NavShell stay completely hidden inside sub-pages.
  const isAnySubPageOpen = Boolean(activeSubPage || showFontsSubView || showHistorySubView);
  useEffect(() => {
    onSubPageOpenChange?.(isAnySubPageOpen);
    return () => {
      onSubPageOpenChange?.(false);
    };
  }, [isAnySubPageOpen, onSubPageOpenChange]);

  // =========================================================================
  // UNIFIED SUB-PAGE WRAPPER (Title on right in RTL, strictly ONE exit arrow ← on left)
  // =========================================================================
  if (isAnySubPageOpen) {
    const subPageTitles = {
      appearance: isEn ? 'Appearance & Language' : 'المظهر واللغة',
      reader: isEn ? 'Reader & Performance' : 'القارئ والأداء',
      storage: isEn ? 'Storage & Files' : 'التخزين والملفات',
      share: isEn ? 'Share & Support' : 'المشاركة والدعم',
      about: isEn ? 'About App & Updates' : 'حول التطبيق والتحديثات',
    };
    const currentSubPageTitle = showFontsSubView
      ? isEn
        ? 'Custom Document Fonts'
        : 'خطوط النصوص'
      : showHistorySubView
        ? isEn
          ? 'Operation History'
          : 'سجل العمليات'
        : subPageTitles[activeSubPage] || '';

    const handleUnifiedSubPageBack = () => {
      if (showFontsSubView) {
        setShowFontsSubView(false);
      } else if (showHistorySubView) {
        setShowHistorySubView(false);
      } else {
        setActiveSubPage(null);
      }
    };

    // Single exit arrow positioned on the physical left in RTL (←) and mirrored in LTR (→)
    const ExitArrowIcon = isRtl ? ArrowLeft : ArrowRight;

    return (
      <div
        data-testid={`settings-subpage-${showFontsSubView ? 'fonts' : showHistorySubView ? 'history' : activeSubPage}`}
        className="select-none relative min-h-[70vh]"
      >
        {/* Single Unified Sticky Sub-Page Header — opaque surface (zero heavy backdrop-blur) */}
        <div
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 10px)' }}
          className="fixed top-0 inset-x-0 z-50 px-4 pb-3 bg-[#FAFAFA] dark:bg-[#000000] border-b border-[#E5E7EB] dark:border-[#222226] flex items-center justify-between gap-3"
        >
          <h1 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-white truncate">
            {currentSubPageTitle}
          </h1>
          <button
            type="button"
            data-testid="settings-subpage-back-btn"
            onClick={handleUnifiedSubPageBack}
            aria-label={t('back')}
            className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-[#09090B] dark:text-white inline-flex items-center justify-center shrink-0 hover:border-[#DC2626]/60 active:scale-95 transition-colors"
          >
            <ExitArrowIcon className="w-4 h-4 text-[#DC2626]" />
          </button>
        </div>

        {/* Sub-Page Content with strict safe-area top clearance so top card never clips */}
        <div className="pt-[calc(4.25rem+env(safe-area-inset-top))] space-y-4 pb-8">
          {showFontsSubView ? (
            <ModuleErrorBoundary
              moduleName={t('settingsFontsTitle')}
              onBackHome={() => setShowFontsSubView(false)}
            >
              <Suspense
                fallback={
                  <div className="py-12 flex justify-center">
                    <Loader2 className="w-6 h-6 animate-spin text-[#DC2626]" />
                  </div>
                }
              >
                <TextFontsManagerView
                  customFonts={customFonts}
                  hideBackButton
                  onClose={() => setShowFontsSubView(false)}
                  onFontsChanged={onFontsChanged}
                  onNotify={onNotify}
                />
              </Suspense>
            </ModuleErrorBoundary>
          ) : showHistorySubView ? (
            <HistoryView
              history={history}
              onOpenTool={onOpenTool}
              onDeleteEntry={onDeleteHistoryEntry}
              onClearAll={onClearHistory}
            />
          ) : (
            <>
          {/* 1. APPEARANCE & LANGUAGE */}
          {activeSubPage === 'appearance' && (
            <>
              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-[#DC2626]" />
                  <h2 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                    {isEn ? 'App Theme' : 'مظهر التطبيق'}
                  </h2>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    {
                      id: 'oled',
                      label: isEn ? 'OLED' : 'أسود OLED',
                      desc: '#000000',
                      icon: Sparkles,
                      swatch: 'bg-[#000000] border-white/25',
                    },
                    {
                      id: 'light',
                      label: isEn ? 'Light' : 'فاتح',
                      desc: '#FAFAFA',
                      icon: Sun,
                      swatch: 'bg-[#FAFAFA] border-black/15',
                    },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active =
                      opt.id === 'light' ? settings.theme === 'light' : settings.theme !== 'light';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`theme-option-${opt.id}`}
                        onClick={() => onUpdateSettings?.({ theme: opt.id })}
                        className={`p-3.5 rounded-2xl border text-center flex flex-col items-center gap-2 transition-all ${
                          active
                            ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                            : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#09090B] dark:text-white hover:border-[#DC2626]/50'
                        }`}
                      >
                        <span className={`w-9 h-9 rounded-full border ${opt.swatch} flex items-center justify-center`}>
                          <Icon className={`w-4 h-4 ${opt.id === 'light' ? 'text-[#09090B]' : 'text-white'}`} />
                        </span>
                        <span className="text-xs font-extrabold">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#DC2626]" />
                  <h2 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                    {isEn ? 'Language & Direction' : 'اللغة واتجاه الواجهة'}
                  </h2>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { id: 'ar', label: 'العربية', sub: 'RTL • من اليمين لليسار' },
                    { id: 'en', label: 'English', sub: 'LTR • Left to Right' },
                  ].map((opt) => {
                    const active = lang === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`lang-option-${opt.id}`}
                        onClick={() => onUpdateSettings?.({ language: opt.id })}
                        className={`p-3.5 rounded-2xl border text-start transition-all ${
                          active
                            ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                            : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#09090B] dark:text-white hover:border-[#DC2626]/50'
                        }`}
                      >
                        <p className="text-sm font-extrabold">{opt.label}</p>
                        <p className="mt-0.5 text-[11px] opacity-75">{opt.sub}</p>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] divide-y divide-[#E5E7EB] dark:divide-[#222226] overflow-hidden">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Volume2 className="w-4 h-4 text-[#DC2626] shrink-0" />
                    <span className="text-sm font-bold text-[#09090B] dark:text-white">
                      {isEn ? 'MIRVA Sound Effects' : 'نغمات وأصوات ميرفا'}
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={settings.soundEnabled !== false}
                    onChange={(v) => {
                      onUpdateSettings?.({ soundEnabled: v });
                      if (v) playMivraChime({ force: true });
                    }}
                    label="Sound effects"
                  />
                </div>
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Vibrate className="w-4 h-4 text-[#DC2626] shrink-0" />
                    <span className="text-sm font-bold text-[#09090B] dark:text-white">
                      {isEn ? 'Single-Pulse Haptics (18ms)' : 'الاهتزاز اللمسي المنضبط (18ms)'}
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={settings.hapticsEnabled !== false}
                    onChange={(v) => onUpdateSettings?.({ hapticsEnabled: v })}
                    label="Haptics"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowFontsSubView(true)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                >
                  <span className="flex items-center gap-3">
                    <Type className="w-4 h-4 text-[#DC2626]" />
                    <span className="text-sm font-bold text-[#09090B] dark:text-white">
                      {isEn ? 'Custom Document Fonts' : 'إدارة الخطوط المخصصة'}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                    {customFonts.length}
                  </span>
                </button>
              </section>
            </>
          )}

          {/* 2. READER & PERFORMANCE */}
          {activeSubPage === 'reader' && (
            <>
              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-4">
                <div>
                  <p className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] mb-2 flex items-center gap-1.5">
                    <ZoomIn className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{isEn ? 'Default Zoom Behavior' : 'سلوك التكبير الافتراضي'}</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {
                        id: PDF_ZOOM_MODES.XODO_SMOOTH,
                        label: isEn ? 'Smooth GPU Zoom' : 'تكبير سلس (GPU)',
                      },
                      {
                        id: PDF_ZOOM_MODES.CLASSIC_COMMIT,
                        label: isEn ? 'Classic Fit-Width' : 'ملاءمة العرض الكلاسيكي',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          savePdfZoomMode(opt.id);
                          setPdfZoomMode(opt.id);
                        }}
                        className={`p-3 rounded-xl border text-xs font-extrabold transition-colors ${
                          pdfZoomMode === opt.id
                            ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                            : 'border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] mb-2 flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{isEn ? 'PDF Render Quality Mode' : 'جودة عرض صفحات PDF'}</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'balanced', label: isEn ? 'Balanced (Fast Mobile)' : 'متوازن (سريع للهاتف)' },
                      { id: 'high', label: isEn ? 'Ultra Sharp (2.25x DPR)' : 'فائق الدقة (2.25x)' },
                    ].map((opt) => {
                      const active = (settings.pdfRenderQuality || 'balanced') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings?.({ pdfRenderQuality: opt.id })}
                          className={`p-3 rounded-xl border text-xs font-extrabold transition-colors ${
                            active
                              ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                              : 'border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] mb-2 flex items-center gap-1.5">
                    <ScrollText className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{isEn ? 'Default Scroll Mode' : 'وضع التمرير الافتراضي'}</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'continuous', label: isEn ? 'Continuous Vertical' : 'تمرير عمودي مستمر' },
                      { id: 'single', label: isEn ? 'Single Page' : 'صفحة واحدة' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings?.({ defaultScrollMode: opt.id })}
                        className={`p-3 rounded-xl border text-xs font-extrabold transition-colors ${
                          (settings.defaultScrollMode || 'continuous') === opt.id
                            ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                            : 'border-[#E5E7EB] dark:border-[#222226] text-[#09090B] dark:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] divide-y divide-[#E5E7EB] dark:divide-[#222226]">
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <SunMedium className="w-4 h-4 text-[#DC2626] shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-[#09090B] dark:text-white">
                        {isEn ? 'Keep Screen Awake While Reading' : 'إبقاء الشاشة مضاءة أثناء القراءة'}
                      </p>
                      <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                        {wakeLockSupported
                          ? isEn
                            ? 'Prevents screen auto-lock inside the document reader.'
                            : 'يمنع انطفاء الشاشة تلقائياً أثناء قراءة الكتب والمحاضرات.'
                          : isEn
                            ? 'Managed automatically by device browser.'
                            : 'يُدار تلقائياً حسب دعم المتصفح.'}
                      </p>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(settings.keepScreenAwake)}
                    onChange={(v) => onUpdateSettings?.({ keepScreenAwake: v })}
                    label="Keep screen awake"
                  />
                </div>

                <div className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#09090B] dark:text-white">
                      {isEn ? 'Clear PDF Cover Thumbnail Cache' : 'مسح كاش مصغّرات أغلفة PDF'}
                    </p>
                    <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                      {isEn
                        ? 'Frees cached WebP cover images; thumbnails regenerate on demand.'
                        : 'يحرر مساحة مصغّرات WebP المؤقتة ويعاد بناؤها تلقائياً عند الحاجة.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isClearingThumbs}
                    data-testid="settings-clear-thumbs-btn"
                    onClick={handleClearThumbnailCache}
                    className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DC2626]/40 text-[#DC2626] hover:bg-[#DC2626]/10 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    {isClearingThumbs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>{isEn ? 'Clear' : 'مسح'}</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {/* 3. STORAGE & FILES */}
          {activeSubPage === 'storage' && (
            <>
              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-[#DC2626]/12 text-[#DC2626] flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
                        {isEn ? 'All Files Access Permission' : 'صلاحية الوصول الشامل للملفات'}
                      </p>
                      <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                        {storagePermissionGranted
                          ? isEn
                            ? 'Granted — device folders & PDFs are discovered automatically.'
                            : 'ممنوحة — يتم اكتشاف مجلدات ومستندات الهاتف تلقائياً.'
                          : isEn
                            ? 'Required on Android 11+ to discover folders in My Library.'
                            : 'مطلوبة على أندرويد 11+ لاكتشاف مجلدات الهاتف في «مكتبتي».'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold shrink-0 ${
                      storagePermissionGranted
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {storagePermissionGranted
                      ? isEn
                        ? 'Granted'
                        : 'ممنوحة'
                      : isEn
                        ? 'Needed'
                        : 'مطلوبة'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {!storagePermissionGranted && (
                    <button
                      type="button"
                      onClick={() => onRequestStoragePermission?.()}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold inline-flex items-center gap-2"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{isEn ? 'Grant Storage Access' : 'منح صلاحية الوصول'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isScanningDevice}
                    onClick={() => onRescanDeviceDocuments?.()}
                    data-testid="settings-rescan-folders-btn"
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs font-extrabold text-[#09090B] dark:text-white inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <FolderSync className={`w-4 h-4 text-[#DC2626] ${isScanningDevice ? 'animate-spin' : ''}`} />
                    <span>{isEn ? 'Re-scan Device Folders' : 'إعادة فحص مجلدات الهاتف'}</span>
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] space-y-1">
                  <p className="text-[11px] font-bold text-[#52525B] dark:text-[#A1A1AA]">
                    {isEn ? 'Default Studio Output Directory' : 'مجلد حفظ مخرجات أدوات الاستوديو'}
                  </p>
                  <p dir="ltr" className="text-xs font-mono font-bold text-[#09090B] dark:text-white truncate">
                    /storage/emulated/0/Download/MIRVA/AhmedsPaper/
                  </p>
                </div>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-[#DC2626]" />
                    <h2 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                      {isEn ? 'Local Vault & Cache' : 'الخزنة المحلية والكاش المؤقت'}
                    </h2>
                  </div>
                  <span className="text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                    {formatFileSize(storageBreakdown?.totalBytes ?? vaultStats.totalBytes ?? 0)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isClearingTemp}
                    onClick={handleClearTemp}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DC2626]/40 text-[#DC2626] hover:bg-[#DC2626]/10 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    {isClearingTemp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    <span>{t('storageClearTempBtn')}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isExportingBackup}
                    onClick={handleTriggerExportBackup}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-extrabold text-[#09090B] dark:text-white inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{isEn ? 'Export Backup (.json)' : 'تصدير نسخة احتياطية'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isImportingBackup}
                    onClick={() => backupInputRef.current?.click()}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-extrabold text-[#09090B] dark:text-white inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{isEn ? 'Restore Backup' : 'استعادة نسخة'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowHistorySubView(true)}
                    className="min-h-[38px] px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-extrabold text-[#09090B] dark:text-white inline-flex items-center gap-1.5"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#DC2626]" />
                    <span>{isEn ? `Activity Log (${history.length})` : `سجل العمليات (${history.length})`}</span>
                  </button>
                </div>

                {lastBackupReport && (
                  <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {lastBackupReport}
                  </p>
                )}

                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleTriggerImportBackup}
                  className="sr-only"
                />
              </section>
            </>
          )}

          {/* 4. SHARE & SUPPORT */}
          {activeSubPage === 'share' && (
            <>
              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-[#DC2626]/12 text-[#DC2626] flex items-center justify-center shrink-0">
                    <QrCode className="w-5 h-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                      {isEn ? 'Share App via QR' : 'مشاركة التطبيق عبر QR'}
                    </h2>
                    <p dir="ltr" className="text-[11px] font-mono text-[#52525B] dark:text-[#A1A1AA] truncate">
                      {AHMED_PAPER_PUBLIC_URL}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="settings-open-qr-btn"
                  onClick={() => setQrModalOpen(true)}
                  className="w-full min-h-[42px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{isEn ? 'Show QR Share Code' : 'عرض رمز المشاركة QR'}</span>
                </button>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#DC2626]" />
                  <h2 className="text-sm font-extrabold text-[#09090B] dark:text-white">
                    {isEn
                      ? 'Set as Default Reader for PDF / DOCX / PPTX'
                      : 'تعيين كقارئ افتراضي لـ PDF / DOCX / PPTX'}
                  </h2>
                </div>
                <ol className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed list-decimal list-inside">
                  <li>
                    {isEn
                      ? 'Tap any PDF, Word (.docx), or PowerPoint (.pptx) file in WhatsApp, Telegram, or your File Manager.'
                      : 'اضغط على أي ملف PDF أو Word أو PowerPoint من واتساب أو تيليجرام أو مدير الملفات.'}
                  </li>
                  <li>
                    {isEn
                      ? 'Choose "Ahmed\'s Paper" from Android\'s Open With sheet and tap "Always".'
                      : 'اختر «Ahmed\'s Paper» من نافذة «الفتح باستخدام» ثم اضغط «دائماً».'}
                  </li>
                  <li>
                    {isEn
                      ? 'You can also share images directly to Ahmed\'s Paper to launch the Smart Scanner instantly.'
                      : 'يمكنك أيضاً مشاركة أي صورة إلى Ahmed\'s Paper لفتحها مباشرة داخل الماسح الضوئي الذكي.'}
                  </li>
                </ol>
              </section>

              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 sm:p-5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
                    {isEn ? 'MIRVA Ecosystem Portal' : 'بوابة منظومة ميرفا (MIRVA)'}
                  </p>
                  <p dir="ltr" className="text-xs font-mono text-[#52525B] dark:text-[#A1A1AA] truncate">
                    {MIRVA_ECOSYSTEM_URL}
                  </p>
                </div>
                <a
                  href={MIRVA_ECOSYSTEM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DC2626]/40 text-[#DC2626] hover:bg-[#DC2626]/10 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <span>{isEn ? 'Visit' : 'زيارة'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </section>
            </>
          )}

          {/* 5. ABOUT APP & UPDATES */}
          {activeSubPage === 'about' && (
            <>
              {isNative ? (
                /* NATIVE ANDROID APK UPDATE CENTER */
                <section
                  data-testid="native-apk-update-center"
                  className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4"
                >
                  <div className="flex items-center gap-3.5">
                    <img
                      src={APP_ICON_URL}
                      alt="Ahmed's Paper"
                      className="w-12 h-12 rounded-2xl object-cover shrink-0 shadow"
                    />
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base font-extrabold text-[#09090B] dark:text-white">
                        Ahmed&apos;s Paper
                      </h2>
                      <p className="mt-0.5 text-xs font-bold text-[#DC2626]">
                        {isEn
                          ? `Native Android App • Capacitor APK v${APP_CURRENT_VERSION}`
                          : `تطبيق أندرويد أصلي • Capacitor APK v${APP_CURRENT_VERSION}`}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isCheckingUpdates || apkDownloadState.active}
                    data-testid="native-check-updates-btn"
                    onClick={() => onCheckUpdates?.()}
                    className="w-full min-h-[42px] rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#DC2626]/60 text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 text-[#DC2626] ${isCheckingUpdates ? 'animate-spin' : ''}`} />
                    <span>{isEn ? 'Check for Updates Now' : 'فحص التحديثات الآن'}</span>
                  </button>

                  {effectiveHasUpdate ? (
                    <div className="rounded-2xl border border-[#DC2626]/35 bg-[#DC2626]/[0.06] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#DC2626]">
                          {isEn
                            ? `New Release Available: v${latestVersion}`
                            : `تحديث جديد متاح: v${latestVersion}`}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-black">
                          NEW
                        </span>
                      </div>

                      {updateInfo?.body && (
                        <p className="text-xs text-[#52525B] dark:text-[#D4D4D8] whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto">
                          {updateInfo.body}
                        </p>
                      )}

                      {apkDownloadState.active && (
                        <div className="space-y-1.5" data-testid="apk-update-progress">
                          <div className="flex items-center justify-between text-[11px] font-bold text-[#09090B] dark:text-white">
                            <span>{isEn ? 'Downloading signed APK…' : 'جاري تنزيل ملف التحديث...'}</span>
                            <span dir="ltr" className="font-mono tabular-nums">
                              {apkDownloadState.progress}%
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-[#DC2626] transition-all duration-150"
                              style={{ width: `${Math.max(4, apkDownloadState.progress)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {apkDownloadState.error && (
                        <p className="text-xs font-bold text-[#DC2626]">{apkDownloadState.error}</p>
                      )}

                      <button
                        type="button"
                        disabled={apkDownloadState.active}
                        data-testid="native-install-update-btn"
                        onClick={handleInstallNativeUpdate}
                        className="w-full min-h-[44px] rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#DC2626]/25 transition-colors disabled:opacity-55"
                      >
                        {apkDownloadState.active ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span>
                          {isEn
                            ? `Update App Now (v${latestVersion})`
                            : `تحديث التطبيق الآن (v${latestVersion})`}
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {isEn
                          ? `You're on the latest version (v${APP_CURRENT_VERSION}).`
                          : `تستخدم أحدث إصدار متاح (v${APP_CURRENT_VERSION}).`}
                      </span>
                    </div>
                  )}
                </section>
              ) : (
                /* WEB / PWA ABOUT & UPDATES VIEW */
                <section
                  data-testid="web-pwa-update-center"
                  className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4"
                >
                  <div className="flex items-center gap-3.5">
                    <img
                      src={APP_ICON_URL}
                      alt="Ahmed's Paper"
                      className="w-12 h-12 rounded-2xl object-cover shrink-0 shadow"
                    />
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base font-extrabold text-[#09090B] dark:text-white">
                        Ahmed&apos;s Paper v{APP_CURRENT_VERSION}
                      </h2>
                      <p className="text-xs text-[#52525B] dark:text-[#A1A1AA]">
                        {isInstalledApp
                          ? isEn
                            ? 'Installed PWA • 100% Offline Document Studio'
                            : 'تطبيق ويب مثبّت (PWA) • يعمل محلياً 100%'
                          : isEn
                            ? 'Web Studio • Install Android APK or PWA'
                            : 'نسخة الويب • يمكنك تحميل تطبيق أندرويد APK'}
                      </p>
                    </div>
                  </div>

                  {offlineStatus && (
                    <div className="flex items-center gap-2 text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                      {offlineStatus.isOfflineReady ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <WifiOff className="w-4 h-4 text-amber-500" />
                      )}
                      <span>
                        {offlineStatus.isOfflineReady
                          ? isEn
                            ? 'Offline Engine Ready'
                            : 'جاهز للعمل بدون إنترنت'
                          : isEn
                            ? 'Online Mode'
                            : 'وضع الاتصال'}
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isCheckingUpdates}
                      onClick={() => onCheckUpdates?.()}
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-extrabold text-[#09090B] dark:text-white inline-flex items-center gap-2"
                    >
                      <RefreshCw className={`w-4 h-4 text-[#DC2626] ${isCheckingUpdates ? 'animate-spin' : ''}`} />
                      <span>{isEn ? 'Check Updates' : 'فحص التحديثات'}</span>
                    </button>

                    {onOpenDownloadCenter && (
                      <button
                        type="button"
                        onClick={onOpenDownloadCenter}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold inline-flex items-center gap-2"
                      >
                        <Smartphone className="w-4 h-4" />
                        <span>{isEn ? 'Download Android APK' : 'تحميل تطبيق أندرويد APK'}</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* MIRVA Brand Card */}
              <section className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 flex flex-col items-center text-center gap-2.5">
                <MivraLogo size="md" variant="horizontal" showArabic onSecretUnlock={onOpenSecretGame} />
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] max-w-sm leading-relaxed">
                  {t('settingsAboutMivraNote')}
                </p>
                <p dir="ltr" className="text-[11px] font-mono text-[#71717A]">
                  com.mirva.ahmedpaper • v{APP_CURRENT_VERSION} (400)
                </p>
              </section>
            </>
          )}
            </>
          )}
        </div>

        {qrModalOpen && <SettingsQrModal onClose={() => setQrModalOpen(false)} />}
      </div>
    );
  }

  // =========================================================================
  // ROOT SETTINGS SCREEN — Crimson Brand Banner + 5 Clean Categorized Rows
  // =========================================================================
  const themeLabel =
    settings.theme === 'light'
      ? isEn
        ? 'Light'
        : 'فاتح'
      : isEn
        ? 'OLED'
        : 'أسود OLED';

  return (
    <div data-testid="settings-root-hub" className="select-none space-y-4">
      {/* Signature Crimson-Red Ahmed's Paper Brand Banner Card */}
      <div
        data-testid="settings-brand-banner"
        className="relative overflow-hidden bg-gradient-to-l from-[#DC2626] to-[#991B1B] rounded-2xl p-4 shadow-lg text-white flex items-center gap-3.5"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -end-10 w-32 h-32 rounded-full bg-white/10 blur-2xl"
        />
        <div className="relative shrink-0 w-14 h-14 rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur-xs p-1.5 shadow-md flex items-center justify-center overflow-hidden">
          <img
            src={APP_ICON_URL}
            alt="Ahmed's Paper"
            className="w-full h-full object-cover rounded-xl"
            draggable={false}
          />
        </div>
        <div className="relative min-w-0 flex-1">
          <h1
            dir="ltr"
            aria-label="Ahmed's Paper"
            className={`inline-flex items-baseline gap-1 leading-none whitespace-nowrap ${
              isRtl ? 'w-full justify-end' : 'justify-start'
            }`}
          >
            <span className="font-brand text-[1.75rem] font-normal tracking-normal text-white">
              Ahmed&apos;s
            </span>
            <span className="font-brand text-[1.75rem] font-bold tracking-normal text-white">
              Paper
            </span>
            <span
              className="text-xs font-sans font-medium text-white/80 leading-none -ms-0.5"
              aria-hidden="true"
            >
              ©
            </span>
          </h1>
          <p className="mt-1 text-xs font-bold text-white/90 truncate">
            {isEn
              ? `Version v${APP_CURRENT_VERSION} • MIRVA Ecosystem`
              : `الإصدار v${APP_CURRENT_VERSION} • منظومة MIRVA`}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] divide-y divide-[#E5E7EB] dark:divide-[#222226] overflow-hidden">
        <SettingsCategoryRow
          icon={Palette}
          title={isEn ? 'Appearance & Language' : 'المظهر واللغة'}
          subtitle={`${themeLabel} • ${lang === 'en' ? 'English' : 'العربية'}`}
          onClick={() => setActiveSubPage('appearance')}
          testId="settings-cat-appearance"
        />

        <SettingsCategoryRow
          icon={BookOpen}
          title={isEn ? 'Reader & Performance' : 'القارئ والأداء'}
          subtitle={
            isEn
              ? 'Zoom, wake lock, PDF quality & thumbnail cache'
              : 'التكبير، إبقاء الشاشة مضاءة، جودة PDF وكاش المصغّرات'
          }
          onClick={() => setActiveSubPage('reader')}
          testId="settings-cat-reader"
        />

        <SettingsCategoryRow
          icon={HardDrive}
          title={isEn ? 'Storage & Files' : 'التخزين والملفات'}
          subtitle={
            isEn
              ? 'All Files Access, MIRVA output folder & backups'
              : 'صلاحية الملفات، مجلد ميرفا، إعادة الفحص والنسخ الاحتياطي'
          }
          onClick={() => setActiveSubPage('storage')}
          testId="settings-cat-storage"
        />

        <SettingsCategoryRow
          icon={Share2}
          title={isEn ? 'Share & Support' : 'المشاركة والدعم'}
          subtitle={
            isEn
              ? 'QR Share, default reader guide & MIRVA portal'
              : 'مشاركة QR، تعيين كقارئ افتراضي وبوابة ميرفا'
          }
          onClick={() => setActiveSubPage('share')}
          testId="settings-cat-share"
        />

        <SettingsCategoryRow
          icon={Info}
          title={isEn ? 'About App & Updates' : 'حول التطبيق والتحديثات'}
          subtitle={
            effectiveHasUpdate
              ? isEn
                ? `Update v${latestVersion} ready to install`
                : `تحديث جديد v${latestVersion} متاح للتثبيت`
              : `Ahmed's Paper v${APP_CURRENT_VERSION} • MIRVA`
          }
          showRedDot={effectiveHasUpdate}
          badge={
            effectiveHasUpdate
              ? isEn
                ? `Update v${latestVersion}`
                : `تحديث v${latestVersion}`
              : null
          }
          onClick={() => setActiveSubPage('about')}
          testId="settings-cat-about"
        />
      </div>

      {/* Compact Brand Footer */}
      <div className="pt-2 flex flex-col items-center gap-1 text-center opacity-80">
        <MivraLogo size="sm" variant="horizontal" showArabic onSecretUnlock={onOpenSecretGame} />
        <p dir="ltr" className="text-[11px] font-mono text-[#71717A]">
          v{APP_CURRENT_VERSION}
        </p>
      </div>
    </div>
  );
}
