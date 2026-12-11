import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Moon,
  Sun,
  Monitor,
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
  FileText,
  SunMedium,
  Sparkles,
  ZoomIn,
} from 'lucide-react';
import QRCode from 'qrcode';
import { APP_ICON_URL, APP_VERSION, APP_VERSION_SEMVER } from '../../utils/toolsRegistry.js';
import { APP_PUBLIC_URL, forceCheckAndRefreshAppUpdate } from '../../utils/versionUtils.js';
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

function SettingsBottomSheet({ testId, title, subtitle, onClose, children }) {
  const { t } = useI18n();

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
      aria-label={title}
      data-testid={testId}
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-ui-scroll="true"
        className="animate-sheet-up ui-chrome no-scrollbar w-full sm:max-w-md max-h-[86dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 sm:p-6 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-2xl space-y-4"
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-[#D4D4D8] dark:bg-[#2A2A30] mx-auto -mt-1" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">{subtitle}</p>
            )}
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
        {children}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(sheetNode, document.body) : sheetNode;
}

function SettingsRow({ icon: Icon, title, value, badge, onClick, testId }) {
  const { isRtl } = useI18n();
  const Chevron = isRtl ? ChevronLeft : ChevronRight;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 hover:bg-black/[0.025] dark:hover:bg-white/[0.03] active:bg-black/[0.05] dark:active:bg-white/[0.06] transition-colors text-start"
    >
      <span className="flex items-center gap-3 min-w-0">
        <span className="w-9 h-9 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" />
        </span>
        <span className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] truncate">
          {title}
        </span>
      </span>

      <span className="flex items-center gap-2 shrink-0">
        {badge && (
          <span
            dir="ltr"
            className="px-2 py-0.5 rounded-md bg-[#E52521] text-white text-[10px] font-extrabold"
          >
            {badge}
          </span>
        )}
        {value && (
          <span className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA] max-w-[140px] truncate tabular-nums">
            {value}
          </span>
        )}
        <Chevron className="w-4 h-4 text-[#A1A1AA] shrink-0" />
      </span>
    </button>
  );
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
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E52521] disabled:opacity-40 ${
        checked ? 'bg-[#E52521]' : 'bg-[#D4D4D8] dark:bg-[#2A2A30]'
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

/**
 * V3.0 Local-First Settings Hub ("الإعدادات")
 * 100% private on-device architecture — zero Google Sign-In, zero Firebase, zero push notification prompts.
 * Organized into 4 clean sections:
 *  1. Storage Manager (real IndexedDB calculation, largest files one-tap delete, Clear Temp Cache)
 *  2. Local Backup & Restore (.json export & merge-safe import)
 *  3. Reading Preferences & Comfort (default reading theme, scroll mode, Screen Wake Lock, in-app sounds)
 *  4. Updates, Downloads, Appearance/Language/Fonts & About (MIRVA / Ahmed's Paper v3.0)
 */
export function AccountSettingsView({
  settings,
  vaultFiles = [],
  vaultStats = { count: 0, totalBytes: 0, favoritesCount: 0, highlightsCount: 0 },
  history = [],
  customFonts = [],
  isInstalledApp = false,
  hasUpdateAvailable = false,
  isCheckingUpdates = false,
  onCheckUpdates,
  onOpenDownloadCenter,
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
}) {
  const { lang, isRtl, t } = useI18n();
  const isEn = lang === 'en';

  const [activeSheet, setActiveSheet] = useState(null); // 'appearance' | 'language' | 'about' | 'share' | null
  const [showHistorySubView, setShowHistorySubView] = useState(false);
  const [showFontsSubView, setShowFontsSubView] = useState(false);

  const [storageBreakdown, setStorageBreakdown] = useState(null);
  const [isClearingTemp, setIsClearingTemp] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isImportingBackup, setIsImportingBackup] = useState(false);
  const [lastBackupReport, setLastBackupReport] = useState('');

  const [offlineStatus, setOfflineStatus] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [pdfZoomMode, setPdfZoomMode] = useState(loadPdfZoomMode);

  const backupInputRef = useRef(null);
  const wakeLockSupported = useMemo(() => isWakeLockSupported(), []);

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
    if (activeSheet !== 'about') return undefined;
    let active = true;
    detectOfflineReadiness()
      .then((info) => {
        if (active) setOfflineStatus(info);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeSheet]);

  useEffect(() => {
    if (activeSheet !== 'share') return undefined;
    let active = true;
    QRCode.toDataURL(APP_PUBLIC_URL, {
      width: 240,
      margin: 2,
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeSheet]);

  const largestFiles = useMemo(() => {
    return [...(Array.isArray(vaultFiles) ? vaultFiles : [])]
      .sort((a, b) => (Number(b?.size) || 0) - (Number(a?.size) || 0))
      .slice(0, 5);
  }, [vaultFiles]);

  const totalUsedBytes = useMemo(() => {
    const computed = Number(storageBreakdown?.accountedTotal ?? storageBreakdown?.totalBytes);
    if (computed > 0) return computed;
    return Number(vaultStats?.totalBytes) || 0;
  }, [storageBreakdown, vaultStats]);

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

  const handleForceRefreshApp = async () => {
    try {
      await forceCheckAndRefreshAppUpdate();
    } catch {
      window.location.replace(`${window.location.pathname}?v=${Date.now()}`);
    }
  };

  const handleQuickDeleteLargestFile = async (file) => {
    if (!file?.id || deletingFileId) return;
    setDeletingFileId(file.id);
    try {
      await onDeleteFile?.(file.id);
      onNotify?.(t('settingsFileDeletedToast'), 'info');
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleExportClick = async () => {
    if (isExportingBackup) return;
    setIsExportingBackup(true);
    try {
      await onExportBackup?.();
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleBackupFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isImportingBackup) return;
    setIsImportingBackup(true);
    try {
      const result = await onImportBackup?.(file);
      if (result?.ok && result?.stats) {
        const { foldersAdded, documentsMatched, bookmarksAdded, annotationsAdded } = result.stats;
        setLastBackupReport(
          isEn
            ? `Merged ${foldersAdded} folders · ${documentsMatched} docs matched · ${bookmarksAdded} bookmarks · ${annotationsAdded} annotations`
            : `تم دمج ${foldersAdded} مجلد · مطابقة ${documentsMatched} مستند · ${bookmarksAdded} علامة مرجعية · ${annotationsAdded} تعليق`
        );
      }
    } finally {
      setIsImportingBackup(false);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(APP_PUBLIC_URL);
      setCopiedUrl(true);
      onNotify?.(t('copied'), 'success');
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Ahmed's Paper",
          text: t('shareSubtitle'),
          url: APP_PUBLIC_URL,
        });
        return;
      } catch {
        // user dismissed share sheet
      }
    }
    handleCopyLink();
  };

  const themeDisplayValue =
    settings.theme === 'dark'
      ? t('accountThemeValueDark')
      : settings.theme === 'light'
        ? t('accountThemeValueLight')
        : t('accountThemeValueSystem');

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  if (showFontsSubView) {
    return (
      <div data-ui-scroll="true" className="no-scrollbar animate-tab-fade">
        <ModuleErrorBoundary
          moduleName={t('fontsManagerTitle')}
          onBackHome={() => setShowFontsSubView(false)}
        >
          <Suspense
            fallback={
              <div className="py-16 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#E52521]" />
              </div>
            }
          >
            <TextFontsManagerView
              onBack={() => setShowFontsSubView(false)}
              onFontsChanged={onFontsChanged}
              onNotify={onNotify}
            />
          </Suspense>
        </ModuleErrorBoundary>
      </div>
    );
  }

  if (showHistorySubView) {
    return (
      <div data-ui-scroll="true" className="no-scrollbar animate-tab-fade space-y-4">
        <button
          type="button"
          onClick={() => setShowHistorySubView(false)}
          data-testid="settings-history-back"
          className="inline-flex items-center gap-2 px-3.5 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60 transition-colors"
        >
          <BackIcon className="w-4 h-4 text-[#E52521]" />
          <span>{t('settingsTitle')}</span>
        </button>

        <HistoryView
          history={history}
          onOpenTool={(toolId) => {
            setShowHistorySubView(false);
            onOpenTool?.(toolId);
          }}
          onDeleteEntry={onDeleteHistoryEntry}
          onClearHistory={onClearHistory}
        />
      </div>
    );
  }

  const readerThemeOptions = [
    { id: 'normal', label: t('readerToneOriginal') },
    { id: 'smart-dark', label: t('readerToneSmartDark') },
    { id: 'sepia', label: t('readerToneSepia') },
  ];

  const scrollModeOptions = [
    { id: 'continuous', label: t('settingsScrollContinuous'), Icon: ScrollText },
    { id: 'single', label: t('settingsScrollSingle'), Icon: FileText },
  ];

  const activeDefaultReaderTheme =
    settings.defaultReaderTheme === 'original' ? 'normal' : settings.defaultReaderTheme || 'normal';
  const activeDefaultScrollMode = settings.defaultScrollMode || 'continuous';

  return (
    <div
      data-testid="settings-hub-view"
      data-ui-scroll="true"
      className="animate-tab-fade no-scrollbar max-w-3xl mx-auto space-y-5"
    >
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleBackupFileSelected}
        className="sr-only"
        data-testid="settings-backup-import-input"
        aria-label={t('settingsBackupImportBtn')}
      />

      {/* Red MIRVA Top Header Banner Card */}
      <section
        data-testid="settings-mivra-banner"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-l from-[#DC0000] to-[#E60026] ltr:bg-gradient-to-r p-4 sm:p-5 shadow-[0_10px_28px_rgba(220,0,0,0.22)] select-none"
      >
        <div className="flex items-center gap-3.5 sm:gap-4">
          <div className="rounded-xl bg-white/15 border border-white/20 p-1 shrink-0 flex items-center justify-center">
            <img
              src={APP_ICON_URL}
              alt="Ahmed's Paper"
              draggable={false}
              className="w-14 h-14 rounded-xl object-cover block select-none"
            />
          </div>

          <div className="min-w-0 flex-1 flex flex-col items-start justify-center gap-1">
            <img
              src="./ahmed-paper-wordmark.png?v=3.2"
              alt="Ahmed's Paper"
              draggable={false}
              className="h-7 sm:h-8 w-auto max-w-full object-contain block select-none pointer-events-none"
            />
            <p className="text-xs font-bold text-white/90 tracking-tight">
              {isEn
                ? `Version ${APP_VERSION} • MIRVA Ecosystem`
                : `الإصدار ${APP_VERSION} • منظومة MIRVA`}
            </p>
          </div>
        </div>
      </section>

      {/* Page Heading + 100% Local Privacy Banner (No Google Login / No Cloud Account) */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#09090B] dark:text-[#FFFFFF]">
            {t('settingsTitle')}
          </h1>
          <p className="mt-1 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            {t('settingsLocalPrivacyDesc')}
          </p>
        </div>
        <span
          dir="ltr"
          className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA] tabular-nums shrink-0 pt-1"
        >
          {APP_VERSION}
        </span>
      </div>

      {/* Private Local-First Identity Strip */}
      <section
        data-testid="settings-local-privacy-card"
        className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 flex items-center gap-3.5"
      >
        <div className="w-11 h-11 rounded-2xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
            {t('settingsLocalPrivacyTitle')}
          </h2>
          <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
            {isEn
              ? `${vaultStats.count} local files · ${formatFileSize(totalUsedBytes)} on device`
              : `${vaultStats.count} ملف محفوظ محلياً · ${formatFileSize(totalUsedBytes)} على جهازك`}
          </p>
        </div>
      </section>

      {/* GROUP A: Data & Storage (البيانات والتخزين) */}
      <section className="space-y-2" data-testid="settings-group-data-storage">
        <p className="px-1 text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA]">
          {t('settingsGroupDataStorage')}
        </p>
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] divide-y divide-[#E5E7EB] dark:divide-[#1E1E22] overflow-hidden">
          <SettingsRow
            icon={HardDrive}
            title={t('settingsRowStorageManager')}
            value={formatFileSize(totalUsedBytes)}
            onClick={() => setActiveSheet('storage')}
            testId="settings-row-storage"
          />
          <SettingsRow
            icon={Download}
            title={t('settingsRowBackupRestore')}
            badge="JSON"
            onClick={() => setActiveSheet('backup')}
            testId="settings-row-backup"
          />
        </div>
      </section>

      {/* GROUP B: Reading & Personalization (القراءة والتخصيص) */}
      <section className="space-y-2" data-testid="settings-group-reading">
        <p className="px-1 text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA]">
          {t('settingsGroupReadingPersonalization')}
        </p>
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] divide-y divide-[#E5E7EB] dark:divide-[#1E1E22] overflow-hidden">
          <SettingsRow
            icon={BookOpen}
            title={t('settingsRowReadingComfort')}
            value={
              readerThemeOptions.find((o) => o.id === activeDefaultReaderTheme)?.label ||
              t('readerToneOriginal')
            }
            onClick={() => setActiveSheet('reading')}
            testId="settings-row-reading"
          />
          <SettingsRow
            icon={settings.theme === 'light' ? Sun : settings.theme === 'system' ? Monitor : Moon}
            title={t('accountThemeTitle')}
            value={themeDisplayValue}
            onClick={() => setActiveSheet('appearance')}
            testId="settings-row-appearance"
          />
          <SettingsRow
            icon={Globe}
            title={t('accountLanguageTitle')}
            value={lang === 'ar' ? t('arabic') : t('english')}
            onClick={() => setActiveSheet('language')}
            testId="settings-row-language"
          />
          <SettingsRow
            icon={Type}
            title={t('fontsManagerTitle')}
            value={
              customFonts.length > 0
                ? `${customFonts.length} ${isEn ? 'custom' : 'خط مخصّص'}`
                : isEn
                  ? 'Built-in'
                  : 'الافتراضية'
            }
            onClick={() => setShowFontsSubView(true)}
            testId="settings-row-fonts"
          />
        </div>
      </section>

      {/* GROUP C: System & App (النظام والتطبيق) */}
      <section className="space-y-2" data-testid="settings-group-system">
        <p className="px-1 text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA]">
          {t('settingsGroupSystemApp')}
        </p>
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] divide-y divide-[#E5E7EB] dark:divide-[#1E1E22] overflow-hidden">
          <SettingsRow
            icon={Clock}
            title={t('historyTitle')}
            value={history.length > 0 ? String(history.length) : '0'}
            onClick={() => setShowHistorySubView(true)}
            testId="settings-row-history"
          />
          <SettingsRow
            icon={Smartphone}
            title={t('accountAppsUpdatesTitle')}
            value={APP_VERSION}
            badge={hasUpdateAvailable ? (isEn ? 'New' : 'جديد') : undefined}
            onClick={() => onOpenDownloadCenter?.()}
            testId="settings-row-downloads"
          />
          <SettingsRow
            icon={RefreshCw}
            title={isEn ? 'Check & Refresh App Now' : 'فحص وتحديث التطبيق الآن'}
            value={isEn ? 'Reload' : 'تحديث فوري'}
            onClick={handleForceRefreshApp}
            testId="settings-row-force-refresh"
          />
          <SettingsRow
            icon={Share2}
            title={t('accountShareApp')}
            value="QR"
            onClick={() => setActiveSheet('share')}
            testId="settings-row-share"
          />
          <SettingsRow
            icon={Info}
            title={t('settingsAboutCardTitle')}
            value={APP_VERSION_SEMVER}
            onClick={() => setActiveSheet('about')}
            testId="settings-row-about"
          />
        </div>
      </section>

      {/* Clean Compact About & MIRVA Footer */}
      <section
        data-testid="settings-about-mivra-card"
        className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 flex flex-col sm:flex-row items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={APP_ICON_URL}
            alt="Ahmed's Paper"
            className="w-11 h-11 rounded-2xl object-cover bg-[#DC0000] shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-[#09090B] dark:text-white">
                Ahmed&apos;s Paper
              </span>
              <span dir="ltr" className="text-xs font-bold text-[#E52521] tabular-nums">
                {APP_VERSION}
              </span>
            </div>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {t('settingsAboutMivraNote')}
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <MivraLogo size="sm" onOpenSecretGame={onOpenSecretGame} />
        </div>
      </section>

      {/* Storage & Cache Manager Sub-View Sheet */}
      {activeSheet === 'storage' && (
        <SettingsBottomSheet
          testId="sheet-storage"
          title={t('settingsRowStorageManager')}
          subtitle={t('settingsStorageSubViewDesc')}
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] font-bold">
                  {t('settingsStorageUsedLabel')}
                </p>
                <p
                  data-testid="settings-storage-used-text"
                  className="text-base font-black text-[#09090B] dark:text-white tabular-nums mt-0.5"
                >
                  {formatFileSize(totalUsedBytes)}
                </p>
              </div>
              <button
                type="button"
                disabled={isClearingTemp}
                onClick={handleClearTemp}
                data-testid="settings-clear-temp-btn"
                className="min-h-[40px] px-3.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] hover:border-[#E52521]/60 text-xs font-bold text-[#09090B] dark:text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 shrink-0"
              >
                {isClearingTemp ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E52521]" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5 text-[#E52521]" />
                )}
                <span>{t('settingsClearTempCacheBtn')}</span>
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                {t('settingsLargestFilesTitle')}
              </p>
              {largestFiles.length === 0 ? (
                <p className="text-xs text-[#71717A] py-2">{t('settingsLargestFilesEmpty')}</p>
              ) : (
                <div
                  data-testid="settings-largest-files-list"
                  className="divide-y divide-[#E5E7EB] dark:divide-[#1E1E22] rounded-xl border border-[#E5E7EB] dark:border-[#1E1E22] overflow-hidden"
                >
                  {largestFiles.map((file) => (
                    <div
                      key={file.id}
                      data-testid={`settings-largest-file-${file.id}`}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[#FAFAFA]/60 dark:bg-[#0D0D0F]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white truncate">
                          {file.name}
                        </p>
                        <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                          {formatFileSize(file.size || 0)}
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          {String(file.docType || 'pdf').toUpperCase()}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={deletingFileId === file.id}
                        onClick={() => handleQuickDeleteLargestFile(file)}
                        data-testid={`settings-delete-file-${file.id}`}
                        aria-label={`${t('editDelete')} ${file.name}`}
                        className="min-h-[38px] min-w-[38px] px-2.5 rounded-lg border border-transparent hover:border-[#E52521]/40 text-[#52525B] dark:text-[#A1A1AA] hover:text-[#E52521] hover:bg-[#E52521]/10 inline-flex items-center justify-center gap-1 text-xs font-bold transition-colors shrink-0"
                      >
                        {deletingFileId === file.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>{t('editDelete')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SettingsBottomSheet>
      )}

      {/* Backup & Restore Sub-View Sheet */}
      {activeSheet === 'backup' && (
        <SettingsBottomSheet
          testId="sheet-backup"
          title={t('settingsRowBackupRestore')}
          subtitle={t('settingsBackupDesc')}
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                disabled={isExportingBackup}
                onClick={handleExportClick}
                data-testid="settings-backup-export-btn"
                className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {isExportingBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{t('settingsBackupExportBtn')}</span>
              </button>

              <button
                type="button"
                disabled={isImportingBackup}
                onClick={() => backupInputRef.current?.click()}
                data-testid="settings-backup-import-btn"
                className="min-h-[48px] px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] hover:border-[#E52521]/60 text-[#09090B] dark:text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {isImportingBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#E52521]" />
                ) : (
                  <Upload className="w-4 h-4 text-[#E52521]" />
                )}
                <span>{t('settingsBackupImportBtn')}</span>
              </button>
            </div>

            {lastBackupReport && (
              <p
                data-testid="settings-backup-report"
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{lastBackupReport}</span>
              </p>
            )}
          </div>
        </SettingsBottomSheet>
      )}

      {/* Reading & Comfort Sub-View Sheet */}
      {activeSheet === 'reading' && (
        <SettingsBottomSheet
          testId="sheet-reading"
          title={t('settingsRowReadingComfort')}
          subtitle={t('settingsReadingSubViewDesc')}
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-4">
            {/* Default Reading Theme */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                {t('settingsDefaultReaderTheme')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {readerThemeOptions.map((opt) => {
                  const active = activeDefaultReaderTheme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`settings-reader-theme-${opt.id}`}
                      onClick={() => onUpdateSettings?.({ defaultReaderTheme: opt.id })}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-extrabold transition-colors ${
                        active
                          ? 'border-[#E52521] bg-[#E52521]/10 text-[#E52521]'
                          : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-[#09090B] dark:text-white hover:border-[#E52521]/50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Default Scroll Mode */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                {t('settingsDefaultScrollMode')}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {scrollModeOptions.map(({ id, label, Icon }) => {
                  const active = activeDefaultScrollMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`settings-scroll-mode-${id}`}
                      onClick={() => onUpdateSettings?.({ defaultScrollMode: id })}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors ${
                        active
                          ? 'border-[#E52521] bg-[#E52521]/10 text-[#E52521]'
                          : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-[#09090B] dark:text-white hover:border-[#E52521]/50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* PDF Zoom Mode (نمط التقريب (الزوم)) */}
            <div className="pt-2.5 border-t border-[#E5E7EB] dark:border-[#1E1E22] space-y-2">
              <div className="flex items-center gap-2">
                <ZoomIn className="w-4 h-4 text-[#E52521] shrink-0" />
                <span className="block text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                  نمط التقريب (الزوم)
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {[
                  {
                    id: PDF_ZOOM_MODES.XODO_SMOOTH,
                    title: 'انسيابي فوري (افتراضي)',
                    subtitle: 'تقريب سلس وفوري بدون قفز، مع تصفية سريعة للنص',
                  },
                  {
                    id: PDF_ZOOM_MODES.CLASSIC_COMMIT,
                    title: 'تثبيت كلاسيكي',
                    subtitle: 'إعادة تثبيت أبعاد الصفحة بعد رفع الأصابع',
                  },
                ].map((opt) => {
                  const active = pdfZoomMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`settings-zoom-mode-${opt.id}`}
                      onClick={() => {
                        const saved = savePdfZoomMode(opt.id);
                        setPdfZoomMode(saved);
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-start transition-colors flex items-center justify-between gap-3 ${
                        active
                          ? 'border-[#E52521] bg-[#E52521]/10 text-[#09090B] dark:text-white'
                          : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-[#09090B] dark:text-white hover:border-[#E52521]/50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-extrabold">{opt.title}</p>
                        <p className="mt-0.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                          {opt.subtitle}
                        </p>
                      </div>
                      <span
                        className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                          active ? 'border-[#E52521]' : 'border-[#71717A]/50'
                        }`}
                      >
                        {active && <span className="w-2 h-2 rounded-full bg-[#E52521]" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Screen Wake Lock Toggle */}
            <div className="pt-2.5 border-t border-[#E5E7EB] dark:border-[#1E1E22] flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <SunMedium className="w-4 h-4 text-[#E52521] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white">
                    {t('settingsWakeLockTitle')}
                  </p>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {wakeLockSupported ? t('settingsWakeLockDesc') : t('settingsWakeLockUnsupported')}
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={Boolean(settings.keepScreenAwake) && wakeLockSupported}
                disabled={!wakeLockSupported}
                label={t('settingsWakeLockTitle')}
                testId="settings-wakelock-toggle"
                onChange={(val) => onUpdateSettings?.({ keepScreenAwake: val })}
              />
            </div>

            {/* In-App Feedback Sounds Toggle */}
            <div className="pt-2.5 border-t border-[#E5E7EB] dark:border-[#1E1E22] flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Volume2 className="w-4 h-4 text-[#E52521] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white">
                    {t('settingsInAppSoundsTitle')}
                  </p>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {t('settingsInAppSoundsDesc')}
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.soundEnabled !== false}
                label={t('settingsInAppSoundsTitle')}
                testId="settings-sound-toggle"
                onChange={(nextVal) => {
                  onUpdateSettings?.({ soundEnabled: nextVal });
                  if (nextVal) {
                    window.setTimeout(() => playMivraChime({ force: true }), 40);
                  }
                }}
              />
            </div>

            {/* Haptic Feedback Toggle */}
            <div className="pt-2.5 border-t border-[#E5E7EB] dark:border-[#1E1E22] flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Vibrate className="w-4 h-4 text-[#E52521] mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white">
                    {t('settingsHapticsToggleTitle')}
                  </p>
                  <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                    {t('settingsHapticsToggleDesc')}
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={settings.hapticsEnabled !== false}
                label={t('settingsHapticsToggleTitle')}
                testId="settings-haptics-toggle"
                onChange={(val) => onUpdateSettings?.({ hapticsEnabled: val })}
              />
            </div>
          </div>
        </SettingsBottomSheet>
      )}

      {/* Appearance Bottom Sheet */}
      {activeSheet === 'appearance' && (
        <SettingsBottomSheet
          testId="sheet-appearance"
          title={t('accountThemeTitle')}
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-2">
            {[
              { id: 'dark', label: t('accountThemeValueDark'), Icon: Moon },
              { id: 'light', label: t('accountThemeValueLight'), Icon: Sun },
              { id: 'system', label: t('accountThemeValueSystem'), Icon: Monitor },
            ].map(({ id, label, Icon }) => {
              const active = settings.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  data-testid={`appearance-option-${id}`}
                  onClick={() => {
                    onUpdateSettings?.({ theme: id });
                    setActiveSheet(null);
                  }}
                  className={`w-full min-h-[52px] px-4 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'border-[#E52521] bg-[#E52521]/10 text-[#09090B] dark:text-white'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-[#09090B] dark:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 text-sm font-bold">
                    <Icon className="w-4 h-4 text-[#E52521]" />
                    {label}
                  </span>
                  {active && <Check className="w-4 h-4 text-[#E52521]" />}
                </button>
              );
            })}
          </div>
        </SettingsBottomSheet>
      )}

      {/* Language Bottom Sheet */}
      {activeSheet === 'language' && (
        <SettingsBottomSheet
          testId="sheet-language"
          title={t('accountLanguageTitle')}
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-2">
            {[
              { id: 'ar', label: 'العربية (RTL)' },
              { id: 'en', label: 'English (LTR)' },
            ].map((opt) => {
              const active = lang === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`language-option-${opt.id}`}
                  onClick={() => {
                    onUpdateSettings?.({ language: opt.id });
                    setActiveSheet(null);
                  }}
                  className={`w-full min-h-[52px] px-4 rounded-2xl border flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'border-[#E52521] bg-[#E52521]/10 text-[#09090B] dark:text-white'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-[#09090B] dark:text-white'
                  }`}
                >
                  <span className="text-sm font-bold">{opt.label}</span>
                  {active && <Check className="w-4 h-4 text-[#E52521]" />}
                </button>
              );
            })}
          </div>
        </SettingsBottomSheet>
      )}

      {/* Share App QR Sheet */}
      {activeSheet === 'share' && (
        <SettingsBottomSheet
          testId="sheet-share"
          title={t('accountShareApp')}
          subtitle={t('shareSubtitle')}
          onClose={() => setActiveSheet(null)}
        >
          <div className="flex flex-col items-center gap-3 py-2">
            {qrDataUrl && (
              <div className="p-3 rounded-2xl bg-white border border-[#E5E7EB]">
                <img src={qrDataUrl} alt="QR Code" className="w-44 h-44 block" />
              </div>
            )}
            <p dir="ltr" className="text-xs font-mono text-[#52525B] dark:text-[#A1A1AA] truncate max-w-full">
              {APP_PUBLIC_URL}
            </p>
            <div className="w-full grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopyLink}
                className="min-h-[44px] px-3 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                {copiedUrl ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span>{copiedUrl ? t('copied') : t('copyLink')}</span>
              </button>
              <button
                type="button"
                onClick={handleNativeShare}
                className="min-h-[44px] px-3 rounded-xl bg-[#E52521] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                <span>{t('homeDownloadsShareBtn')}</span>
              </button>
            </div>
          </div>
        </SettingsBottomSheet>
      )}

      {/* About & Updates Detail Sheet */}
      {activeSheet === 'about' && (
        <SettingsBottomSheet
          testId="sheet-about"
          title={t('settingsAboutCardTitle')}
          subtitle={`Ahmed's Paper ${APP_VERSION} (${APP_VERSION_SEMVER})`}
          onClose={() => setActiveSheet(null)}
        >
          <div className="space-y-3">
            <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#52525B] dark:text-[#A1A1AA]">{t('offlineReadyBadge')}</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                  <WifiOff className="w-3.5 h-3.5" />
                  {offlineStatus?.ready ? (isEn ? 'Ready' : 'جاهز') : isEn ? 'Local' : 'محلي'}
                </span>
              </div>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                {t('settingsLocalPrivacyDesc')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isCheckingUpdates}
                onClick={() => onCheckUpdates?.()}
                data-testid="settings-about-check-updates"
                className="min-h-[44px] px-3 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#E52521] ${isCheckingUpdates ? 'animate-spin' : ''}`} />
                <span>{t('accountCheckUpdatesBtn')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveSheet(null);
                  onOpenDownloadCenter?.();
                }}
                className="min-h-[44px] px-3 rounded-xl bg-[#E52521] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('headerDownloadCenter')}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleForceRefreshApp}
              data-testid="settings-about-force-refresh"
              className="w-full min-h-[42px] px-3 rounded-xl border border-[#E52521]/30 bg-[#E52521]/8 text-xs font-extrabold text-[#E52521] hover:bg-[#E52521]/14 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isEn ? 'Check & Refresh App Now' : 'فحص وتحديث التطبيق الآن'}</span>
            </button>

            {!isInstalledApp && (
              <p className="text-[11px] text-center text-[#71717A]">
                {t('settingsAboutMivraNote')}
              </p>
            )}
          </div>
        </SettingsBottomSheet>
      )}
    </div>
  );
}
