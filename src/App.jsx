import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { TopHeader } from './components/TopHeader.jsx';
import { NavShell } from './components/NavShell.jsx';
import { QuickActionSheet } from './components/QuickActionSheet.jsx';
import { ToastContainer } from './components/ToastContainer.jsx';
import { LaunchSplash } from './components/LaunchSplash.tsx';
import { InstallPromptBanner } from './components/InstallPromptBanner.jsx';
import { DownloadCenterModal } from './components/DownloadCenterModal.jsx';
import { UpdateBanner } from './components/UpdateBanner.jsx';
import { GlobalDropModal } from './components/GlobalDropModal.jsx';
import { FileSearchModal } from './components/FileSearchModal.jsx';
import { LaserPullToRefresh } from './components/LaserPullToRefresh.jsx';
import { SmartRightScrollbar } from './components/SmartRightScrollbar.jsx';
import { HomeHubView } from './components/views/HomeHubView.jsx';
import { ActionsHubView } from './components/views/ActionsHubView.jsx';
import { AccountSettingsView } from './components/views/AccountSettingsView.jsx';
import ModuleErrorBoundary from './components/ModuleErrorBoundary.jsx';
import { GeneratedOutputContext, PipelineContext } from './utils/pipelineContext.js';
import { sharePdfWithSystem } from './utils/pdfOpenFlow.js';
import {
  inspectDocumentFormat,
  sanitizeFilename,
  validateFileSignature,
} from './utils/fileSecurityValidator.js';
import { clearTemporaryCache } from './utils/storageBreakdown.js';
import { LanguageContext, createTranslator } from './utils/i18n.js';
import {
  checkForAhmedPaperUpdate,
  getCachedUpdateInfo,
} from './utils/appUpdater.ts';
import {
  LATEST_ANDROID_APK_URL,
  LOCAL_APP_VERSION,
  checkLatestGitHubRelease,
  checkRemoteAppVersion,
  clearStaticAppCaches,
  compareSemver,
  fetchLiveVersionManifest,
} from './utils/versionUtils.js';
import { useIsInstalledApp } from './utils/useIsInstalledApp.js';
import {
  checkStoragePermission,
  deleteNativeFile,
  fetchNativeDocumentAsFile,
  getLaunchIntentDocument,
  isNativeAndroid,
  listMirvaDownloads,
  onIncomingDocument,
  onNativeResume,
  renameNativeFile,
  requestStoragePermission,
  saveOutputDocument,
  scanDeviceDocuments,
  setSystemBarsVisible,
  shareNativeFile,
  toNativeStreamUrl,
} from './utils/ahmedPaperNative.ts';
import {
  buildIncomingRoutePlan,
  setupIncomingFileRouter,
} from './utils/incomingFileRouter.js';
import {
  DOUBLE_BACK_EXIT_WINDOW_MS,
  attachCapacitorBackButtonListener,
  resolveBackStep,
} from './utils/navigationStack.js';
import {
  applyMergedBackupToVault,
  assignFileToFolder,
  computeVaultStats,
  createVaultFolder,
  deleteVaultFile,
  deleteVaultFolder,
  getVaultFileBytes,
  inferDocTypeFromName,
  listVaultFiles,
  listVaultFolders,
  normalizeBookmarkList,
  renameVaultFile,
  renameVaultFolder,
  saveGeneratedDocument,
  savePdfToVault,
  saveVaultAnnotations,
  saveVaultLastReadPage,
  saveVaultReaderOverrides,
  setVaultBookmarks,
  toggleVaultBookmark,
  toggleVaultFileFavorite,
  touchVaultFileOpened,
  updateVaultFileBytes,
  updateVaultFileMeta,
} from './utils/fileVault.js';
import {
  buildLocalBackupPayload,
  formatBackupFilename,
  mergeBackupData,
  parseAndValidateBackupJson,
} from './utils/backupRestoreEngine.js';
import { unifyDocumentAnnotations } from './utils/annotationEngine.js';
import { hydrateAllCustomFontsFromVault } from './utils/fontVaultEngine.js';
import { requestPersistentVaultStorage } from './utils/autoSaveEngine.js';
import {
  playMivraChime,
  syncAudioHapticsPrefs,
  unlockAudioEngine,
} from './utils/soundService.js';
import {
  addHistoryEntry,
  loadFavorites,
  loadHistory,
  loadSettings,
  removeHistoryEntry,
  saveFavorites,
  saveHistory,
  saveSettings,
  toggleFavoriteId,
} from './utils/storage.js';

const FocusPdfReader = lazy(() => import('./components/reader/FocusPdfReader.jsx'));
const MivraSecretGame = lazy(() => import('./components/MivraSecretGame.jsx'));
const ProtectUnlockPdfTool = lazy(() => import('./components/tools/ProtectUnlockPdfTool.jsx'));
const DualPaneCompareView = lazy(() => import('./components/reader/DualPaneCompareView.jsx'));
const SmartScannerTool = lazy(() =>
  import('./components/tools/SmartScannerTool.jsx').then((m) => ({ default: m.SmartScannerTool }))
);
const OfficeConverterTool = lazy(() =>
  import('./components/tools/OfficeConverterTool.jsx').then((m) => ({ default: m.OfficeConverterTool }))
);
const BlankPdfCreatorTool = lazy(() =>
  import('./components/tools/BlankPdfCreatorTool.jsx').then((m) => ({ default: m.BlankPdfCreatorTool }))
);
const MergeOrganizeWorkspace = lazy(() =>
  import('./components/tools/ConsolidatedWorkspaces.jsx').then((m) => ({ default: m.MergeOrganizeWorkspace }))
);
const CropSlicerWorkspace = lazy(() =>
  import('./components/tools/ConsolidatedWorkspaces.jsx').then((m) => ({ default: m.CropSlicerWorkspace }))
);
const PdfImagesWorkspace = lazy(() =>
  import('./components/tools/ConsolidatedWorkspaces.jsx').then((m) => ({ default: m.PdfImagesWorkspace }))
);
const PrintPrepBookletTool = lazy(() =>
  import('./components/tools/PrintPrepBookletTool.jsx').then((m) => ({ default: m.PrintPrepBookletTool }))
);
const SheetPreviewModal = lazy(() =>
  import('./components/SheetPreviewModal.jsx').then((m) => ({ default: m.SheetPreviewModal }))
);

function ToolLoadingSkeleton() {
  return (
    <div className="py-12 space-y-4 animate-pulse" aria-busy="true">
      <div className="h-36 rounded-2xl bg-black/5 dark:bg-white/[0.05] border border-[#E5E7EB] dark:border-[#222226]" />
      <div className="h-24 rounded-2xl bg-black/5 dark:bg-white/[0.04] border border-[#E5E7EB] dark:border-[#222226]" />
      <div className="flex justify-center pt-2">
        <Loader2 className="w-6 h-6 animate-spin text-[#E52521]" />
      </div>
    </div>
  );
}

function getSystemPrefersDark() {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

async function extractPdfThumbnailAndCount(bytes) {
  let doc = null;
  try {
    const { openPdfJsDocument, renderPdfPageToCanvas } = await import('./utils/pdfWorker.js');
    doc = await openPdfJsDocument(new Uint8Array(bytes));
    const pageCount = doc.numPages || 1;
    let thumbnailDataUrl = '';
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      await renderPdfPageToCanvas(doc, 1, canvas, 110);
      thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.72);
      canvas.width = 0;
      canvas.height = 0;
    }
    return { pageCount, thumbnailDataUrl };
  } catch {
    return { pageCount: 1, thumbnailDataUrl: '' };
  } finally {
    if (doc) {
      try {
        doc.destroy?.();
      } catch {
        // ignore
      }
    }
  }
}

function getMimeForDocType(docType, filename = '') {
  const resolved = docType || inferDocTypeFromName(filename);
  if (resolved === 'docx') {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (resolved === 'pptx') {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  return 'application/pdf';
}

function triggerBrowserDownload(bytes, filename, docType) {
  if (isNativeAndroid()) {
    const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    saveOutputDocument(safeBytes, filename || 'document.pdf').catch(() => {});
    return;
  }
  const blob = new Blob([bytes], { type: getMimeForDocType(docType, filename) });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'document.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const DEVICE_FAVORITES_STORAGE_KEY = 'mirva_ahmedpaper_device_favorites_v4';

function loadDeviceFavorites() {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(DEVICE_FAVORITES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDeviceFavorites(map) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(DEVICE_FAVORITES_STORAGE_KEY, JSON.stringify(map || {}));
  } catch {
    // Ignore storage quota errors
  }
}

export default function App() {
  const isInstalledApp = useIsInstalledApp();

  const [settings, setSettings] = useState(() => loadSettings());
  const [resolvedTheme, setResolvedTheme] = useState(() =>
    settings.theme === 'light' ? 'light' : 'dark'
  );

  // Tool pins (Actions tab) & operation history (Account -> History)
  const [favorites, setFavorites] = useState(() => loadFavorites());
  const [history, setHistory] = useState(() => loadHistory());

  // V2.6 / V3.0 File-First Local Vault (IndexedDB), Custom Folders & Optional Desktop Linked Folder
  const [vaultFiles, setVaultFiles] = useState([]);
  const [vaultFolders, setVaultFolders] = useState([]);
  const [openCreateFolderSignal, setOpenCreateFolderSignal] = useState(0);
  const [linkedFiles, setLinkedFiles] = useState([]);
  const [isImporting, setIsImporting] = useState(false);

  // V4.0 Stage 2 — Native Android Storage Permission, Device Folder Discovery & MIRVA Downloads
  const nativeAndroid = useMemo(() => isNativeAndroid(), []);
  const [storagePermissionGranted, setStoragePermissionGranted] = useState(() => !isNativeAndroid());
  const [isScanningDevice, setIsScanningDevice] = useState(false);
  const [deviceFolders, setDeviceFolders] = useState([]);
  const [mirvaDownloads, setMirvaDownloads] = useState([]);
  const [deviceFavorites, setDeviceFavorites] = useState(() => loadDeviceFavorites());
  const seenNativeDocIdsRef = useRef(new Set());
  const vaultFilesRef = useRef([]);
  vaultFilesRef.current = vaultFiles;

  // V3.0 Custom Text Fonts Vault (hydrated via FontFace API for 100% offline use)
  const [customFonts, setCustomFonts] = useState([]);

  // V2.6 Focus PDF Reader Multi-Tab State
  const [openReaderTabs, setOpenReaderTabs] = useState([]);
  const [activeReaderTabId, setActiveReaderTabId] = useState(null);

  // Shared Global Header Search Query & Files-Only Search Modal + Library Header Context
  const [searchQuery, setSearchQuery] = useState('');
  const [fileSearchOpen, setFileSearchOpen] = useState(false);
  const [settingsSubPageOpen, setSettingsSubPageOpen] = useState(false);
  const [libraryHeaderCtx, setLibraryHeaderCtx] = useState({
    isLibraryTab: false,
    isInsideFolder: false,
  });

  const [activeTab, setActiveTab] = useState('home'); // 'home' | 'actions' | 'account'

  useEffect(() => {
    if (activeTab !== 'account') {
      setSettingsSubPageOpen(false);
    }
  }, [activeTab]);

  // Always restore Android system bars whenever outside any document reader
  useEffect(() => {
    if (!activeReaderTabId) {
      setSystemBarsVisible(true).catch(() => {});
    }
  }, [activeReaderTabId]);
  const [activeToolId, setActiveToolId] = useState(null); // null or any V2_TOOLS id
  const [compareModeState, setCompareModeState] = useState({ open: false, initialDocA: null });
  const [quickActionOpen, setQuickActionOpen] = useState(false);
  const [downloadCenterOpen, setDownloadCenterOpen] = useState(false);
  const [sheetPreviewState, setSheetPreviewState] = useState(null);
  const [isSecretGameOpen, setIsSecretGameOpen] = useState(false);

  const handleOpenSecretGame = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.__MIVRA_GAME_ACTIVE__ = true;
    }
    setIsSecretGameOpen(true);
  }, []);

  const handleCloseSecretGame = useCallback((reason) => {
    if (reason !== 'EXPLICIT_EXIT_BUTTON') return;
    if (typeof window !== 'undefined') {
      window.__MIVRA_GAME_ACTIVE__ = false;
    }
    setIsSecretGameOpen(false);
    if (typeof window !== 'undefined' && window.__MIVRA_PENDING_RELOAD__) {
      window.__MIVRA_PENDING_RELOAD__ = false;
      window.setTimeout(async () => {
        await clearStaticAppCaches();
        window.location.replace(`${window.location.pathname}?v=${Date.now()}`);
      }, 60);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__MIVRA_GAME_ACTIVE__ = Boolean(isSecretGameOpen);
    }
  }, [isSecretGameOpen]);

  // V2.9 / V4.0 Navigation Back-Stack Refs (System Edge-Back + Capacitor mirva:nativeBack)
  const readerBackHandlerRef = useRef(null);
  const homeBackHandlerRef = useRef(null);
  const settingsBackHandlerRef = useRef(null);
  const lastHomeBackAtRef = useRef(0);
  const navStateRef = useRef({});
  const mainScrollRef = useRef(null);
  const savedRecordByBytesRef = useRef(new WeakMap());
  const saveGeneratedOutputRef = useRef(null);
  const scrollToTop = useCallback(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Auto-Update version info & SnapTube-style Ahmed313paper/project smart updater
  const [versionInfo, setVersionInfo] = useState(null);
  const [nativeUpdateInfo, setNativeUpdateInfo] = useState(() => getCachedUpdateInfo());
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(
    () => (typeof window !== 'undefined' ? window.__apDeferredInstallPrompt || null : null)
  );

  // Global drag-and-drop PDF state (active on Home view)
  const [isDraggingOverlay, setIsDraggingOverlay] = useState(false);
  const [droppedFile, setDroppedFile] = useState(null);
  const dragDepthRef = useRef(0);

  const [incomingFile, setIncomingFile] = useState(null);
  const [toasts, setToasts] = useState([]);

  const lang = settings.language === 'en' ? 'en' : 'ar';
  const isRtl = lang === 'ar';

  const handleUpdateSettings = useCallback((patch) => {
    setSettings((prev) => saveSettings({ ...prev, ...patch }));
  }, []);

  const i18nValue = useMemo(() => {
    const t = createTranslator(lang);
    return {
      lang,
      isRtl,
      t,
      setLang: (nextLang) => handleUpdateSettings({ language: nextLang === 'en' ? 'en' : 'ar' }),
    };
  }, [lang, isRtl, handleUpdateSettings]);

  // Hydrate IndexedDB File Vault & Custom Folders on mount
  const refreshVaultList = useCallback(async () => {
    try {
      const [list, foldersList] = await Promise.all([listVaultFiles(), listVaultFolders()]);
      setVaultFiles(list);
      setVaultFolders(foldersList);
    } catch {
      // fallback safely to empty list
    }
  }, []);

  const refreshCustomFonts = useCallback(async () => {
    try {
      const fonts = await hydrateAllCustomFontsFromVault();
      setCustomFonts(Array.isArray(fonts) ? fonts : []);
    } catch {
      // fallback safely to built-in defaults
    }
  }, []);

  const refreshNativeDeviceLibrary = useCallback(
    async ({ downloadsOnly = false, force = false } = {}) => {
      if (!nativeAndroid) return;
      try {
        const downloadsRes = await listMirvaDownloads();
        setMirvaDownloads(Array.isArray(downloadsRes?.files) ? downloadsRes.files : []);

        if (downloadsOnly) return;

        const perm = await checkStoragePermission();
        const granted = Boolean(perm?.granted);
        setStoragePermissionGranted(granted);

        if (!granted) {
          setDeviceFolders([]);
          return;
        }

        setIsScanningDevice(true);
        const scanRes = await scanDeviceDocuments({ force });
        setDeviceFolders(Array.isArray(scanRes?.folders) ? scanRes.folders : []);
      } catch {
        // Keep previous list on transient IO error
      } finally {
        if (!downloadsOnly) setIsScanningDevice(false);
      }
    },
    [nativeAndroid]
  );

  const handleRequestStoragePermission = useCallback(async () => {
    if (!nativeAndroid) return;
    const res = await requestStoragePermission();
    if (res?.granted) {
      setStoragePermissionGranted(true);
      await refreshNativeDeviceLibrary({ force: true });
    }
  }, [nativeAndroid, refreshNativeDeviceLibrary]);

  useEffect(() => {
    refreshVaultList();
    refreshCustomFonts();
    refreshNativeDeviceLibrary({ force: false });
    // V3.0 Part 3A Tier 3: Proactively request persistent browser storage to guard the Vault
    requestPersistentVaultStorage().catch(() => {});
  }, [refreshVaultList, refreshCustomFonts, refreshNativeDeviceLibrary]);

  // Automatically re-check storage permission on resume without redundant full rescans if cached
  useEffect(() => {
    if (!nativeAndroid) return undefined;
    return onNativeResume(() => {
      if (!activeReaderTabId) {
        setSystemBarsVisible(true).catch(() => {});
      }
      refreshNativeDeviceLibrary({ force: false });
    });
  }, [nativeAndroid, activeReaderTabId, refreshNativeDeviceLibrary]);

  // V3.0 Part 3A: Keep MIVRA sound & haptics preferences synced and unlock Web Audio on first gesture
  useEffect(() => {
    syncAudioHapticsPrefs({
      soundEnabled: settings.soundEnabled !== false,
      hapticsEnabled: settings.hapticsEnabled !== false,
    });
  }, [settings.soundEnabled, settings.hapticsEnabled]);

  useEffect(() => {
    const onFirstGesture = () => {
      unlockAudioEngine();
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, []);

  // Native app feel: suppress browser default long-press copy/search context menu on app chrome
  useEffect(() => {
    const handleGlobalContextMenu = (e) => {
      const target = e.target;
      if (
        target &&
        typeof target.closest === 'function' &&
        target.closest('input, textarea, [contenteditable="true"], .allow-select')
      ) {
        return;
      }
      e.preventDefault();
    };
    document.addEventListener('contextmenu', handleGlobalContextMenu);
    return () => {
      document.removeEventListener('contextmenu', handleGlobalContextMenu);
    };
  }, []);

  const vaultStats = useMemo(() => computeVaultStats(vaultFiles), [vaultFiles]);

  // Sync <html dir="..." lang="..."> and document.title
  useEffect(() => {
    const root = document.documentElement;
    root.dir = isRtl ? 'rtl' : 'ltr';
    root.lang = lang;
    document.title = i18nValue.t('appTitle');
  }, [lang, isRtl, i18nValue]);

  // Sync theme preference ('oled' | 'light') — legacy 'dark' automatically migrates to 'oled'
  useEffect(() => {
    const normalized = settings.theme === 'light' ? 'light' : 'oled';
    const isOled = normalized === 'oled';
    setResolvedTheme(isOled ? 'dark' : 'light');
    const root = document.documentElement;
    if (isOled) {
      root.classList.add('dark');
      root.classList.add('theme-oled');
    } else {
      root.classList.remove('dark');
      root.classList.remove('theme-oled');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isOled ? '#000000' : '#FAFAFA');
    }
  }, [settings.theme]);

  const notify = useCallback((message, type = 'info', options = {}) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const durationMs =
      typeof options?.durationMs === 'number'
        ? options.durationMs
        : Array.isArray(options?.actions) && options.actions.length > 0
          ? 6500
          : 4200;
    setToasts((prev) => [
      ...prev.slice(-2),
      {
        id,
        message,
        type,
        subtext: options?.subtext || '',
        actions: Array.isArray(options?.actions) ? options.actions : undefined,
        testId: options?.testId || undefined,
      },
    ]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, durationMs);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // SnapTube-style silent background update check (~2s after startup) against Ahmed313paper/project
  const handleCheckSmartUpdates = useCallback(
    async ({ showToast = false } = {}) => {
      setIsCheckingUpdates(true);
      try {
        const res = await checkForAhmedPaperUpdate();
        setNativeUpdateInfo(res);
        if (showToast) {
          if (res.hasUpdate) {
            notify(
              lang === 'en'
                ? `Update v${res.latestVersion} is available!`
                : `تحديث جديد v${res.latestVersion} متاح الآن!`,
              'success'
            );
          } else if (res.status === 'offline') {
            notify(
              lang === 'en' ? 'Offline — unable to check updates.' : 'لا يوجد اتصال بالإنترنت لفحص التحديثات.',
              'info'
            );
          } else {
            notify(
              lang === 'en'
                ? `Ahmed's Paper v${res.currentVersion} is up to date.`
                : `أنت تستخدم أحدث إصدار (v${res.currentVersion}).`,
              'info'
            );
          }
        }
        return res;
      } finally {
        setIsCheckingUpdates(false);
      }
    },
    [lang, notify]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      checkForAhmedPaperUpdate()
        .then((res) => setNativeUpdateInfo(res))
        .catch(() => {});
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  // Capture PWA beforeinstallprompt globally
  useEffect(() => {
    if (window.__apDeferredInstallPrompt) {
      setDeferredInstallPrompt(window.__apDeferredInstallPrompt);
    }
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      window.__apDeferredInstallPrompt = e;
      setDeferredInstallPrompt(e);
    };
    const handleAppInstalled = () => {
      window.__apDeferredInstallPrompt = null;
      setDeferredInstallPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallPwa = useCallback(async () => {
    const promptEvt = deferredInstallPrompt || window.__apDeferredInstallPrompt;
    if (!promptEvt) return;
    try {
      await promptEvt.prompt();
      await promptEvt.userChoice;
    } catch {
      // Ignore user cancellation
    } finally {
      window.__apDeferredInstallPrompt = null;
      setDeferredInstallPrompt(null);
    }
  }, [deferredInstallPrompt]);

  // Decoupled soft sync & silent background update check (same-origin + remote version.json + GitHub Releases)
  const checkCombinedUpdates = useCallback(async () => {
    const [sameOriginManifest, remoteRes, ghRes] = await Promise.all([
      fetchLiveVersionManifest().catch(() => null),
      checkRemoteAppVersion({ localVersion: LOCAL_APP_VERSION }).catch(() => ({
        status: 'error',
        hasUpdate: false,
        remoteVersion: null,
      })),
      checkLatestGitHubRelease({ localVersion: LOCAL_APP_VERSION }).catch(() => ({
        status: 'error',
        hasUpdate: false,
        remoteVersion: null,
      })),
    ]);

    const ghAsRemoteVersion =
      ghRes?.latestVersion
        ? {
            latest: ghRes.latestVersion,
            badge: ghRes.latestTag || `V${ghRes.latestVersion}`,
            notes: ghRes.body || '',
            apkUrl: ghRes.downloadUrl || LATEST_ANDROID_APK_URL,
            downloads: {
              android: { latestUrl: ghRes.downloadUrl || LATEST_ANDROID_APK_URL },
            },
          }
        : null;

    const candidates = [sameOriginManifest, remoteRes?.remoteVersion, ghAsRemoteVersion].filter(
      (v) => v && v.latest
    );
    let bestVersion = null;
    for (const cand of candidates) {
      if (!bestVersion || compareSemver(cand.latest, bestVersion.latest) > 0) {
        bestVersion = cand;
      }
    }
    if (bestVersion) {
      const resolvedAndroidUrl =
        bestVersion.downloads?.android?.latestUrl ||
        bestVersion.downloads?.android?.url ||
        bestVersion.apkUrl ||
        bestVersion.downloadUrl ||
        LATEST_ANDROID_APK_URL;
      bestVersion = {
        ...bestVersion,
        downloads: {
          ...(bestVersion.downloads || {}),
          android: {
            ...(bestVersion.downloads?.android || {}),
            latestUrl: resolvedAndroidUrl,
          },
        },
      };
    }

    const hasUpdate = Boolean(
      bestVersion?.latest && compareSemver(bestVersion.latest, LOCAL_APP_VERSION) > 0
    );
    const status = hasUpdate
      ? 'update-available'
      : remoteRes.status === 'offline' && ghRes.status === 'offline'
        ? 'offline'
        : bestVersion
          ? 'up-to-date'
          : remoteRes.status || 'error';

    return { status, hasUpdate, remoteVersion: bestVersion };
  }, []);

  const handleSoftSync = useCallback(
    async ({ showFeedbackToast = false } = {}) => {
      setIsCheckingUpdates(true);
      try {
        await Promise.all([
          refreshVaultList(),
          refreshNativeDeviceLibrary({ force: true }).catch(() => {}),
        ]);
        const result = await checkCombinedUpdates();
        if (result.remoteVersion) {
          setVersionInfo(result.remoteVersion);
        }

        if (showFeedbackToast) {
          if (result.status === 'offline') {
            notify(i18nValue.t('updateCheckOffline'), 'info');
          } else if (result.status === 'update-available') {
            playMivraChime();
            notify(
              `${i18nValue.t('updateAvailableTitle')} (${result.remoteVersion?.badge || `V${result.remoteVersion?.latest}`})`,
              'success'
            );
          } else if (result.status === 'up-to-date') {
            notify(`${i18nValue.t('updateCheckUpToDate')} (V${LOCAL_APP_VERSION})`, 'success');
          } else {
            notify(i18nValue.t('updateCheckFailed'), 'info');
          }
        }
      } finally {
        setIsCheckingUpdates(false);
      }
    },
    [refreshVaultList, refreshNativeDeviceLibrary, checkCombinedUpdates, i18nValue, notify]
  );

  // Silent background auto-update check on mount (strictly non-blocking when offline)
  useEffect(() => {
    let cancelled = false;
    checkCombinedUpdates()
      .then((result) => {
        if (!cancelled && result.remoteVersion) {
          setVersionInfo(result.remoteVersion);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [checkCombinedUpdates]);

  const remoteUpdate = useMemo(() => {
    if (!versionInfo?.latest) return null;
    return compareSemver(versionInfo.latest, LOCAL_APP_VERSION) > 0 ? versionInfo : null;
  }, [versionInfo]);

  // Global drag-and-drop PDF listener ONLY on Home screen (disabled in Focus Reader & tools)
  useEffect(() => {
    if (activeToolId || activeReaderTabId || activeTab !== 'home') {
      dragDepthRef.current = 0;
      setIsDraggingOverlay(false);
      return undefined;
    }

    const hasFiles = (e) => {
      const types = e.dataTransfer?.types;
      return Boolean(types && Array.from(types).includes('Files'));
    };

    const onDragEnter = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingOverlay(true);
    };

    const onDragOver = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };

    const onDragLeave = (e) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingOverlay(false);
      }
    };

    const onDrop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingOverlay(false);
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length === 0) return;
      const plan = buildIncomingRoutePlan(files);
      routeIncomingPlanRef.current?.(plan, { source: 'drag-drop', pathLabel: '/External/Dropped' });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [activeToolId, activeReaderTabId, activeTab]);

  const handleCycleTheme = useCallback(() => {
    const nextTheme = settings.theme === 'light' ? 'oled' : 'light';
    handleUpdateSettings({ theme: nextTheme });
  }, [settings.theme, handleUpdateSettings]);

  // ============================================================
  // V2.6 FILE VAULT & FOCUS PDF READER HANDLERS
  // ============================================================

  const openVaultRecordInReader = useCallback(async (fileMeta, preloadedBytes = null) => {
    if (!fileMeta) return;
    const resolvedDocType = fileMeta.docType || inferDocTypeFromName(fileMeta.name);
    const nativeStreamUrl =
      resolvedDocType === 'pdf' && isNativeAndroid()
        ? toNativeStreamUrl(fileMeta.nativePath) || fileMeta.nativeWebUrl || fileMeta.webUrl || null
        : null;

    let bytes = preloadedBytes;

    // Zero-copy streaming on native Android PDFs: avoid duplicating multi-hundred-MB PDFs in RAM
    if (!bytes && !nativeStreamUrl) {
      if (fileMeta.sourceType === 'linked' && fileMeta.fileHandle) {
        try {
          const handleFile = await fileMeta.fileHandle.getFile();
          bytes = new Uint8Array(await handleFile.arrayBuffer());
        } catch {
          notify(i18nValue.t('readerErrorDoc'), 'error');
          return;
        }
      } else {
        bytes = await getVaultFileBytes(fileMeta.id);
        if ((!bytes || bytes.byteLength === 0) && (fileMeta.nativeWebUrl || fileMeta.webUrl)) {
          try {
            const res = await fetch(fileMeta.nativeWebUrl || fileMeta.webUrl);
            if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
          } catch {
            // handled below
          }
        }
      }
    }

    if (!nativeStreamUrl && (!bytes || bytes.byteLength === 0)) {
      notify(i18nValue.t('readerErrorDoc'), 'error');
      return;
    }

    if (fileMeta.sourceType !== 'linked') {
      const touched = await touchVaultFileOpened(fileMeta.id);
      if (touched) {
        setVaultFiles((prev) =>
          prev.map((item) => (item.id === touched.id ? touched : item))
        );
      }
    }

    const unifiedAnnotations = unifyDocumentAnnotations(
      fileMeta.annotations,
      fileMeta.highlights
    );

    setOpenReaderTabs((prev) => {
      const existing = prev.find((tab) => tab.id === fileMeta.id);
      if (existing) {
        return prev.map((tab) =>
          tab.id === fileMeta.id
            ? {
                ...tab,
                name: fileMeta.name,
                docType: resolvedDocType,
                bytes: bytes || tab.bytes || null,
                streamUrl: nativeStreamUrl || tab.streamUrl || null,
                nativePath: fileMeta.nativePath || tab.nativePath || null,
                bookmarks: fileMeta.bookmarks || tab.bookmarks || [],
                highlights: fileMeta.highlights || tab.highlights || [],
                annotations: unifiedAnnotations,
                readerThemeOverride: fileMeta.readerThemeOverride ?? tab.readerThemeOverride ?? null,
                autoCropMargins:
                  typeof fileMeta.autoCropMargins === 'boolean'
                    ? fileMeta.autoCropMargins
                    : Boolean(tab.autoCropMargins),
              }
            : tab
        );
      }
      return [
        ...prev,
        {
          id: fileMeta.id,
          name: fileMeta.name,
          path: fileMeta.path,
          docType: resolvedDocType,
          bytes: bytes || null,
          streamUrl: nativeStreamUrl,
          nativePath: fileMeta.nativePath || null,
          pageCount: fileMeta.pageCount || 0,
          currentPage: fileMeta.lastReadPage || 1,
          bookmarks: fileMeta.bookmarks || [],
          highlights: fileMeta.highlights || [],
          annotations: unifiedAnnotations,
          readerThemeOverride: fileMeta.readerThemeOverride || null,
          autoCropMargins: Boolean(fileMeta.autoCropMargins),
          sourceType: fileMeta.sourceType || 'vault',
        },
      ];
    });
    setActiveReaderTabId(fileMeta.id);
  }, [notify, i18nValue]);

  const handleImportPdfFiles = useCallback(
    async (fileList, options = {}) => {
      const {
        openFirstInReader = true,
        pathLabel = '/Device/Imported',
        sourceType = 'imported',
      } = options;
      // Do not reject mobile files with empty or application/octet-stream MIME types;
      // rely on binary magic-byte signature inspection (PDF / DOCX / PPTX).
      const files = Array.from(fileList || []).filter(Boolean);
      if (files.length === 0) return;

      setIsImporting(true);
      try {
        let firstSaved = null;
        let firstBytes = null;
        let rejectedCount = 0;
        let legacyCount = 0;

        for (const file of files) {
          const inspected = await inspectDocumentFormat(file);
          if (inspected.format === 'legacy-office') {
            legacyCount += 1;
            continue;
          }
          if (!inspected.ok || !['pdf', 'docx', 'pptx'].includes(inspected.format)) {
            rejectedCount += 1;
            continue;
          }

          const docType = inspected.format;
          const bytes = new Uint8Array(await file.arrayBuffer());
          let pageCount = 1;
          let thumbnailDataUrl = '';
          if (docType === 'pdf') {
            const extracted = await extractPdfThumbnailAndCount(bytes);
            pageCount = extracted.pageCount;
            thumbnailDataUrl = extracted.thumbnailDataUrl;
          }

          const extRe = new RegExp(`\\.${docType}$`, 'i');
          const rawSafeName = sanitizeFilename(file.name, `document.${docType}`);
          const safeName = extRe.test(rawSafeName) ? rawSafeName : `${rawSafeName}.${docType}`;

          const saved = await savePdfToVault({
            name: safeName,
            path: pathLabel,
            sourceType,
            docType,
            bytes,
            pageCount,
            thumbnailDataUrl,
          });
          if (!firstSaved) {
            firstSaved = saved;
            firstBytes = bytes;
          }
        }

        if (legacyCount > 0) {
          notify(
            lang === 'en'
              ? 'Legacy .doc/.ppt binary files are not supported directly. Please save as .docx, .pptx, or .pdf first.'
              : 'صيغ Office القديمة (.doc / .ppt) غير مدعومة مباشرة؛ يرجى حفظ الملف بصيغة .docx أو .pptx أو PDF.',
            'info'
          );
        } else if (rejectedCount > 0) {
          notify(i18nValue.t('securityInvalidPdfToast'), 'error');
        }

        if (firstSaved) {
          await refreshVaultList();
          requestPersistentVaultStorage().catch(() => {});
          if (openFirstInReader) {
            await openVaultRecordInReader(firstSaved, firstBytes);
          }
        }
      } catch {
        notify(i18nValue.t('readerErrorDoc'), 'error');
      } finally {
        setIsImporting(false);
      }
    },
    [refreshVaultList, openVaultRecordInReader, notify, i18nValue, lang]
  );

  const openQuickOpenPdfBytes = useCallback(
    (bytes, name = 'document.pdf', pathLabel = '/External/Opened', docType = null) => {
      if (!bytes || bytes.byteLength === 0) return null;
      const resolvedType = docType || inferDocTypeFromName(name);
      const quickId = `quickopen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setOpenReaderTabs((prev) => [
        ...prev,
        {
          id: quickId,
          name,
          path: pathLabel,
          docType: resolvedType,
          bytes,
          pageCount: resolvedType === 'pdf' ? 0 : 1,
          currentPage: 1,
          bookmarks: [],
          highlights: [],
          annotations: [],
          sourceType: 'quick-open',
          isQuickOpen: true,
        },
      ]);
      setActiveToolId(null);
      setCompareModeState({ open: false, initialDocA: null });
      setActiveReaderTabId(quickId);
      return quickId;
    },
    []
  );

  const handleSaveQuickOpenToVault = useCallback(
    async (tabId, { annotationsOverride = null, silent = false } = {}) => {
      const targetTab = openReaderTabs.find((tab) => tab.id === tabId);
      if (!targetTab || !targetTab.bytes) return null;
      const tabDocType = targetTab.docType || inferDocTypeFromName(targetTab.name);
      let pageCount = targetTab.pageCount || 1;
      let thumbnailDataUrl = '';
      if (tabDocType === 'pdf') {
        const extracted = await extractPdfThumbnailAndCount(targetTab.bytes);
        pageCount = targetTab.pageCount || extracted.pageCount;
        thumbnailDataUrl = extracted.thumbnailDataUrl;
      }
      const saved = await savePdfToVault({
        name: targetTab.name,
        path: targetTab.path || "/Ahmed's Paper/Vault",
        sourceType: 'imported',
        docType: tabDocType,
        bytes: targetTab.bytes,
        pageCount,
        thumbnailDataUrl,
      });
      const finalAnns = Array.isArray(annotationsOverride)
        ? annotationsOverride
        : targetTab.annotations || [];
      if (finalAnns.length > 0) {
        await saveVaultAnnotations(saved.id, finalAnns);
      }
      await refreshVaultList();
      requestPersistentVaultStorage().catch(() => {});
      setOpenReaderTabs((prev) =>
        prev.map((tab) =>
          tab.id === tabId
            ? {
                ...tab,
                id: saved.id,
                sourceType: 'imported',
                isQuickOpen: false,
                annotations: finalAnns,
              }
            : tab
        )
      );
      setActiveReaderTabId((curr) => (curr === tabId ? saved.id : curr));
      if (!silent) {
        notify(i18nValue.t('quickOpenSavedToast'), 'success');
      }
      return saved;
    },
    [openReaderTabs, refreshVaultList, notify, i18nValue]
  );

  const handlePromoteQuickOpenTab = useCallback(
    async (tabId, annotations) => {
      const saved = await handleSaveQuickOpenToVault(tabId, {
        annotationsOverride: annotations,
        silent: true,
      });
      notify(i18nValue.t('quickOpenEditableCopyToast'), 'info');
      return saved;
    },
    [handleSaveQuickOpenToVault, notify, i18nValue]
  );

  const handleSaveBytesToVault = useCallback(
    async (bytes, name, { pathLabel = "/Ahmed's Paper/Vault", openInReader = false, sourceTool = null } = {}) => {
      if (!bytes) return null;
      const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const safeName = sanitizeFilename(name, 'document.pdf');
      const { pageCount, thumbnailDataUrl } = await extractPdfThumbnailAndCount(safeBytes);

      let nativeSaved = null;
      if (isNativeAndroid()) {
        nativeSaved = await saveOutputDocument(safeBytes, safeName);
      }

      const saved = await savePdfToVault({
        name: nativeSaved?.name || safeName,
        path: nativeSaved ? '/Download/MIRVA/AhmedsPaper' : pathLabel,
        sourceType: 'generated',
        isGenerated: true,
        sourceTool: sourceTool || 'أدوات التطبيق',
        bytes: safeBytes,
        pageCount,
        thumbnailDataUrl,
        nativePath: nativeSaved?.path || null,
        nativeWebUrl: nativeSaved?.webUrl || null,
      });
      await refreshVaultList();
      if (nativeSaved) {
        refreshNativeDeviceLibrary({ downloadsOnly: true }).catch(() => {});
      }
      requestPersistentVaultStorage().catch(() => {});
      if (openInReader) {
        await openVaultRecordInReader(saved, safeBytes);
      }
      return saved;
    },
    [refreshVaultList, refreshNativeDeviceLibrary, openVaultRecordInReader]
  );

  // V3.0 Part 1: Single-Copy Generated Output Saver ("التحميلات" tab)
  const resolveDefaultSourceToolLabel = useCallback((toolId) => {
    const map = {
      'office-converter': 'تحويل أوفيس',
      'merge-organize': 'دمج وتنظيم',
      'crop-slicer': 'القص والشيتات',
      'pdf-images': 'صور ونصوص',
      'blank-pdf': 'PDF مخطط',
      'protect-pdf': 'قفل وفك قفل',
      'compare-pdf': 'مقارنة ملفين',
      'print-booklet': 'تجهيز الطباعة والكتيب',
      'smart-scanner': 'الماسح',
    };
    return map[toolId] || 'أدوات التطبيق';
  }, []);

  const handleOpenSheetPreview = useCallback(({ bytes, fileName, pageCount } = {}) => {
    if (!bytes) return;
    setSheetPreviewState({
      bytes,
      fileName: fileName || 'document.pdf',
      pageCount,
    });
  }, []);

  const handleOpenGeneratedPdfNow = useCallback(
    async ({ bytes, fileName, pageCount, docType, sourceTool } = {}) => {
      if (!bytes) return null;
      const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      let saved =
        savedRecordByBytesRef.current.get(bytes) ||
        savedRecordByBytesRef.current.get(safeBytes);

      if (!saved && typeof saveGeneratedOutputRef.current === 'function') {
        saved = await saveGeneratedOutputRef.current({
          name: fileName || 'document.pdf',
          bytes: safeBytes,
          pageCount,
          docType,
          sourceTool,
          openImmediately: false,
          silent: true,
        });
      }

      setActiveToolId(null);
      setSheetPreviewState(null);
      setDownloadCenterOpen(false);
      setQuickActionOpen(false);
      setDroppedFile(null);
      setCompareModeState({ open: false, initialDocA: null });

      if (saved) {
        await openVaultRecordInReader(saved, safeBytes);
        return saved;
      }

      return openQuickOpenPdfBytes(
        safeBytes,
        fileName || 'document.pdf',
        "/Ahmed's Paper/Downloads",
        docType || inferDocTypeFromName(fileName)
      );
    },
    [openVaultRecordInReader, openQuickOpenPdfBytes]
  );

  const handleShareGeneratedFile = useCallback(
    async ({ bytes, fileName = 'document.pdf', docType } = {}) => {
      if (!bytes) return null;
      const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const resolvedType = docType || inferDocTypeFromName(fileName);
      const mime = getMimeForDocType(resolvedType, fileName);

      if (isNativeAndroid()) {
        const cachedRecord =
          savedRecordByBytesRef.current.get(bytes) ||
          savedRecordByBytesRef.current.get(safeBytes);
        let nativePath = cachedRecord?.nativePath || null;
        if (!nativePath) {
          const savedNative = await saveOutputDocument(safeBytes, fileName);
          nativePath = savedNative?.path || null;
          if (savedNative) {
            refreshNativeDeviceLibrary({ downloadsOnly: true }).catch(() => {});
          }
        }
        if (nativePath) {
          const shared = await shareNativeFile(nativePath, mime, fileName);
          if (shared?.shared) return { status: 'shared' };
        }
      }

      const res = await sharePdfWithSystem({
        bytes: safeBytes,
        fileName,
        mimeType: mime,
      });
      if (res.status === 'unavailable') {
        triggerBrowserDownload(safeBytes, fileName, resolvedType);
        notify(i18nValue.t('shareFallbackDownloadToast'), 'info');
      }
      return res;
    },
    [notify, i18nValue, refreshNativeDeviceLibrary]
  );

  const handleSaveGeneratedOutput = useCallback(
    async ({
      name,
      bytes,
      pageCount,
      docType,
      sourceTool,
      folderId = null,
      openImmediately = false,
      silent = false,
    } = {}) => {
      if (!bytes) return null;
      const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const resolvedDocType = docType || inferDocTypeFromName(name);
      const fallbackExt =
        resolvedDocType === 'docx'
          ? 'document.docx'
          : resolvedDocType === 'pptx'
            ? 'presentation.pptx'
            : 'document.pdf';
      const safeName = sanitizeFilename(name, fallbackExt);
      const resolvedSourceTool = sourceTool || resolveDefaultSourceToolLabel(activeToolId);

      let resolvedPageCount = Math.max(1, Number(pageCount) || 1);
      let thumbnailDataUrl = '';
      if (resolvedDocType === 'pdf') {
        const extracted = await extractPdfThumbnailAndCount(safeBytes);
        resolvedPageCount = Math.max(resolvedPageCount, extracted.pageCount || 1);
        thumbnailDataUrl = extracted.thumbnailDataUrl || '';
      }

      // Persist directly to /storage/emulated/0/Download/MIRVA/AhmedsPaper/ on Capacitor Android
      let nativeSaved = null;
      if (isNativeAndroid()) {
        nativeSaved = await saveOutputDocument(safeBytes, safeName);
      }

      const saved = await saveGeneratedDocument({
        name: nativeSaved?.name || safeName,
        bytes: safeBytes,
        pageCount: resolvedPageCount,
        thumbnailDataUrl,
        docType: resolvedDocType,
        sourceTool: resolvedSourceTool,
        folderId,
        nativePath: nativeSaved?.path || null,
        nativeWebUrl: nativeSaved?.webUrl || null,
        path: nativeSaved ? '/Download/MIRVA/AhmedsPaper' : undefined,
      });
      if (saved) {
        savedRecordByBytesRef.current.set(safeBytes, saved);
        if (bytes !== safeBytes) {
          savedRecordByBytesRef.current.set(bytes, saved);
        }
      }
      await refreshVaultList();
      if (nativeSaved) {
        refreshNativeDeviceLibrary({ downloadsOnly: true }).catch(() => {});
      }
      playMivraChime();

      if (openImmediately) {
        setActiveToolId(null);
        setSheetPreviewState(null);
        await openVaultRecordInReader(saved, safeBytes);
        if (!silent) {
          notify(i18nValue.t('savedToDownloadsToast'), 'success', {
            subtext: `${safeName} • ${resolvedSourceTool}`,
            testId: 'generated-saved-toast',
          });
        }
        return saved;
      }

      if (!silent) {
        notify(i18nValue.t('savedToDownloadsToast'), 'success', {
          subtext: `${safeName} • ${resolvedSourceTool}`,
          testId: 'generated-saved-toast',
          durationMs: 7000,
          actions: [
            {
              label: i18nValue.t('openNow'),
              primary: true,
              testId: 'toast-open-generated-now',
              onClick: () => {
                setActiveToolId(null);
                setSheetPreviewState(null);
                setDownloadCenterOpen(false);
                setQuickActionOpen(false);
                setCompareModeState({ open: false, initialDocA: null });
                openVaultRecordInReader(saved, safeBytes);
              },
            },
            {
              label: i18nValue.t('downloadToDeviceShort'),
              primary: false,
              testId: 'toast-download-generated',
              onClick: () => {
                triggerBrowserDownload(safeBytes, safeName, resolvedDocType);
              },
            },
          ],
        });
      }
      return saved;
    },
    [
      activeToolId,
      i18nValue,
      notify,
      openVaultRecordInReader,
      refreshVaultList,
      refreshNativeDeviceLibrary,
      resolveDefaultSourceToolLabel,
    ]
  );

  saveGeneratedOutputRef.current = handleSaveGeneratedOutput;

  const generatedOutputContextValue = useMemo(
    () => ({
      saveGeneratedOutput: handleSaveGeneratedOutput,
      openGeneratedPdfNow: handleOpenGeneratedPdfNow,
      shareGeneratedFile: handleShareGeneratedFile,
      openSheetPreview: handleOpenSheetPreview,
    }),
    [
      handleSaveGeneratedOutput,
      handleOpenGeneratedPdfNow,
      handleShareGeneratedFile,
      handleOpenSheetPreview,
    ]
  );

  // V3.0 Part 1: Custom Folders CRUD & Share File Action
  const handleCreateFolder = useCallback(
    async (folderName) => {
      const created = await createVaultFolder(folderName);
      if (!created) return null;
      await refreshVaultList();
      notify(i18nValue.t('folderCreatedToast'), 'success');
      return created;
    },
    [i18nValue, notify, refreshVaultList]
  );

  const handleRenameFolder = useCallback(
    async (folderId, newName) => {
      const updated = await renameVaultFolder(folderId, newName);
      if (!updated) return null;
      await refreshVaultList();
      notify(i18nValue.t('folderRenamedToast'), 'success');
      return updated;
    },
    [i18nValue, notify, refreshVaultList]
  );

  const handleDeleteFolder = useCallback(
    async (folderId) => {
      await deleteVaultFolder(folderId);
      await refreshVaultList();
      notify(i18nValue.t('folderDeletedToast'), 'info');
    },
    [i18nValue, notify, refreshVaultList]
  );

  const handleAssignFileToFolder = useCallback(
    async (fileId, folderId) => {
      const updated = await assignFileToFolder(fileId, folderId);
      if (!updated) return null;
      await refreshVaultList();
      notify(i18nValue.t('folderAssignedToast'), 'success');
      return updated;
    },
    [i18nValue, notify, refreshVaultList]
  );

  const handleShareVaultFile = useCallback(
    async (file) => {
      if (!file) return;
      const mime = getMimeForDocType(file.docType, file.name);

      if (isNativeAndroid()) {
        const directNativePath =
          file.nativePath ||
          (typeof file.path === 'string' && file.path.startsWith('/storage/') ? file.path : null);
        if (directNativePath) {
          const shared = await shareNativeFile(directNativePath, mime, file.name);
          if (shared?.shared) return;
        }
      }

      let bytes = null;
      if (file.sourceType === 'linked' && file.fileHandle) {
        const f = await file.fileHandle.getFile();
        bytes = new Uint8Array(await f.arrayBuffer());
      } else if (file.webUrl || file.nativeWebUrl) {
        try {
          const res = await fetch(file.webUrl || file.nativeWebUrl);
          if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
        } catch {
          bytes = await getVaultFileBytes(file.id);
        }
      } else {
        bytes = await getVaultFileBytes(file.id);
      }
      if (!bytes) {
        notify(i18nValue.t('readerErrorDoc'), 'error');
        return;
      }

      if (isNativeAndroid()) {
        const savedNative = await saveOutputDocument(bytes, file.name);
        if (savedNative?.path) {
          const shared = await shareNativeFile(savedNative.path, mime, file.name);
          if (shared?.shared) return;
        }
      }

      const fileObj = new File([bytes], file.name, { type: mime });
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        (!navigator.canShare || navigator.canShare({ files: [fileObj] }))
      ) {
        try {
          await navigator.share({
            title: file.name,
            files: [fileObj],
          });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      triggerBrowserDownload(bytes, file.name, file.docType);
      notify(i18nValue.t('shareFallbackDownloadToast'), 'info');
    },
    [i18nValue, notify]
  );

  const handleOpenNativeDeviceFile = useCallback(
    async (deviceFile) => {
      if (!deviceFile) return;
      const targetPath = deviceFile.nativePath || deviceFile.path;
      const existing = vaultFilesRef.current.find(
        (vf) => vf.nativePath && targetPath && vf.nativePath === targetPath
      );
      if (existing) {
        await openVaultRecordInReader(existing);
        return;
      }

      const targetWebUrl = toNativeStreamUrl(targetPath) || deviceFile.webUrl || deviceFile.nativeWebUrl;
      if (!targetWebUrl) {
        await openVaultRecordInReader(deviceFile);
        return;
      }

      const ext = String(
        deviceFile.extension || deviceFile.docType || inferDocTypeFromName(deviceFile.name, 'pdf')
      ).toLowerCase();
      const isStarred = Boolean(targetPath && deviceFavorites[targetPath]);
      const isMirvaDownload = Boolean(
        deviceFile.isMirvaDownload ||
          (typeof targetPath === 'string' && targetPath.includes('/Download/MIRVA/AhmedsPaper'))
      );

      // Zero-copy streaming path for native Android PDFs (zero Base64 / zero full-file RAM copy!)
      if (ext === 'pdf' && isNativeAndroid()) {
        try {
          const saved = await savePdfToVault({
            name: deviceFile.name,
            path: deviceFile.relativeFolder || deviceFile.folderName || '/Device',
            sourceType: isMirvaDownload ? 'generated' : 'device',
            isGenerated: isMirvaDownload,
            sourceTool: isMirvaDownload ? 'MIRVA Downloads' : null,
            docType: 'pdf',
            bytes: null,
            size: Number(deviceFile.size) || 0,
            pageCount: 1,
            thumbnailDataUrl: '',
            favorite: isStarred,
            nativePath: targetPath || null,
            nativeWebUrl: targetWebUrl,
          });
          await refreshVaultList();
          await openVaultRecordInReader(saved, null);
          return;
        } catch {
          // Fall through cleanly to fetch path
        }
      }

      setIsImporting(true);
      try {
        const fetched = await fetchNativeDocumentAsFile(
          targetWebUrl,
          deviceFile.name,
          deviceFile.mimeType || getMimeForDocType(deviceFile.docType, deviceFile.name)
        );
        if (!fetched) {
          notify(i18nValue.t('readerErrorDoc'), 'error');
          return;
        }
        const inspected = await inspectDocumentFormat(fetched);
        const lowerName = String(deviceFile.name || '').toLowerCase();
        const isLegacyWord = inspected.format === 'legacy-office' && lowerName.endsWith('.doc');
        if (inspected.format === 'legacy-office' && !isLegacyWord) {
          notify(
            lang === 'en'
              ? 'Legacy .ppt binary files cannot be opened directly. Please save as .pptx or .pdf first.'
              : 'صيغة PowerPoint القديمة (.ppt) غير مدعومة مباشرة؛ يرجى حفظ الملف بصيغة .pptx أو PDF.',
            'info'
          );
          return;
        }
        const resolvedFormat = isLegacyWord ? 'docx' : inspected.format;
        if (!isLegacyWord && (!inspected.ok || !['pdf', 'docx', 'pptx'].includes(resolvedFormat))) {
          notify(i18nValue.t('securityInvalidPdfToast'), 'error');
          return;
        }

        const bytes = new Uint8Array(await fetched.arrayBuffer());
        let pageCount = 1;
        let thumbnailDataUrl = '';
        if (resolvedFormat === 'pdf') {
          const extracted = await extractPdfThumbnailAndCount(bytes);
          pageCount = extracted.pageCount;
          thumbnailDataUrl = extracted.thumbnailDataUrl;
        }

        const saved = await savePdfToVault({
          name: deviceFile.name,
          path: deviceFile.relativeFolder || deviceFile.folderName || '/Device',
          sourceType: isMirvaDownload ? 'generated' : 'device',
          isGenerated: isMirvaDownload,
          sourceTool: isMirvaDownload ? 'MIRVA Downloads' : null,
          docType: resolvedFormat,
          bytes,
          pageCount,
          thumbnailDataUrl,
          favorite: isStarred,
          nativePath: targetPath || null,
          nativeWebUrl: targetWebUrl,
        });
        await refreshVaultList();
        await openVaultRecordInReader(saved, bytes);
      } catch {
        notify(i18nValue.t('readerErrorDoc'), 'error');
      } finally {
        setIsImporting(false);
      }
    },
    [deviceFavorites, i18nValue, lang, notify, openVaultRecordInReader, refreshVaultList]
  );

  const handleToggleDeviceFavorite = useCallback(
    async (deviceFile) => {
      const targetPath = deviceFile?.nativePath || deviceFile?.path;
      if (!targetPath) return;

      const existing = vaultFilesRef.current.find((vf) => vf.nativePath === targetPath);
      if (existing) {
        const updated = await toggleVaultFileFavorite(existing.id);
        if (updated) {
          setVaultFiles((prev) => prev.map((f) => (f.id === existing.id ? updated : f)));
        }
      }

      setDeviceFavorites((prev) => {
        const next = { ...prev };
        if (next[targetPath]) {
          delete next[targetPath];
        } else {
          next[targetPath] = {
            id: `device-fav-${targetPath}`,
            name: deviceFile.name,
            path: targetPath,
            nativePath: targetPath,
            webUrl: deviceFile.webUrl || deviceFile.nativeWebUrl || '',
            extension: deviceFile.extension || inferDocTypeFromName(deviceFile.name, 'pdf'),
            docType: deviceFile.docType || deviceFile.extension || inferDocTypeFromName(deviceFile.name, 'pdf'),
            mimeType: deviceFile.mimeType || getMimeForDocType(deviceFile.docType, deviceFile.name),
            size: Number(deviceFile.size) || 0,
            lastModified: Number(deviceFile.lastModified) || Date.now(),
            folderName: deviceFile.folderName || 'Device',
            folderPath: deviceFile.folderPath || '',
            relativeFolder: deviceFile.relativeFolder || deviceFile.folderName || '',
            sourceType: 'device',
            favorite: true,
          };
        }
        saveDeviceFavorites(next);
        return next;
      });
    },
    []
  );

  const handleCreateFolderFromQuickSheet = useCallback(() => {
    setActiveToolId(null);
    setActiveReaderTabId(null);
    setCompareModeState({ open: false, initialDocA: null });
    setActiveTab('home');
    setOpenCreateFolderSignal((n) => n + 1);
  }, []);

  const routeIncomingPlan = useCallback(
    async (plan, meta = {}) => {
      if (!plan) return;

      if (plan.action === 'quick-open-pdf' && plan.files.length > 0) {
        setIsImporting(true);
        try {
          let firstSaved = null;
          let firstBytes = null;
          let rejectedCount = 0;
          for (const file of plan.files) {
            const sigCheck = await validateFileSignature(file, 'pdf');
            if (!sigCheck.valid) {
              rejectedCount += 1;
              continue;
            }
            const buf = await file.arrayBuffer();
            const bytes = new Uint8Array(buf);
            const rawSafe = sanitizeFilename(file.name, 'document.pdf');
            const safeName = /\.pdf$/i.test(rawSafe) ? rawSafe : `${rawSafe}.pdf`;
            const { pageCount, thumbnailDataUrl } = await extractPdfThumbnailAndCount(bytes);
            const saved = await savePdfToVault({
              name: safeName,
              path: meta.pathLabel || '/External/Opened',
              sourceType: 'external',
              docType: 'pdf',
              bytes,
              pageCount,
              thumbnailDataUrl,
            });
            if (!firstSaved) {
              firstSaved = saved;
              firstBytes = bytes;
            }
          }
          if (rejectedCount > 0) {
            notify(i18nValue.t('securityInvalidPdfToast'), 'error');
          }
          if (firstSaved) {
            await refreshVaultList();
            requestPersistentVaultStorage().catch(() => {});
            setActiveToolId(null);
            setSheetPreviewState(null);
            setDownloadCenterOpen(false);
            setQuickActionOpen(false);
            setDroppedFile(null);
            setCompareModeState({ open: false, initialDocA: null });
            await openVaultRecordInReader(firstSaved, firstBytes);
            if (plan.mixed) {
              notify(i18nValue.t('routerMixedSkippedToast'), 'info');
            } else {
              notify(i18nValue.t('externalFileOpenedToast'), 'success');
            }
          }
        } catch {
          notify(i18nValue.t('readerErrorDoc'), 'error');
        } finally {
          setIsImporting(false);
        }
        return;
      }

      if (plan.action === 'route-images-to-pdf' && plan.files.length > 0) {
        const verifiedImages = [];
        for (const imgFile of plan.files) {
          const check = await validateFileSignature(imgFile, 'image');
          if (check.valid) verifiedImages.push(imgFile);
        }
        if (verifiedImages.length === 0) {
          notify(i18nValue.t('securityInvalidFileToast'), 'error');
          return;
        }
        setActiveReaderTabId(null);
        setCompareModeState({ open: false, initialDocA: null });
        const routeToScanner =
          meta.source === 'native-android-intent' ||
          meta.source === 'capacitor-intent' ||
          meta.source === 'share-target';
        if (routeToScanner) {
          setIncomingFile({
            id: `incoming-scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            toolId: 'smart-scanner',
            files: verifiedImages,
          });
          setActiveToolId('smart-scanner');
          notify(i18nValue.t('scannerIncomingImagesToast'), 'success');
        } else {
          setIncomingFile({
            id: `incoming-imgs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            toolId: 'pdf-images',
            subTab: 'images-to-pdf',
            files: verifiedImages,
          });
          setActiveToolId('pdf-images');
          notify(
            plan.mixed ? i18nValue.t('routerMixedSkippedToast') : i18nValue.t('routerRoutedImagesToast'),
            'success'
          );
        }
        scrollToTop();
        return;
      }

      if (plan.action === 'route-office-converter' && plan.files.length > 0) {
        const firstOffice = plan.files[0];
        const inspected = await inspectDocumentFormat(firstOffice);

        if (inspected.format === 'legacy-office') {
          notify(
            lang === 'en'
              ? 'Legacy .doc/.ppt binary files cannot be opened directly. Please save as .docx, .pptx, or .pdf first.'
              : 'صيغ Office القديمة (.doc / .ppt) غير مدعومة مباشرة؛ يرجى حفظ الملف بصيغة .docx أو .pptx أو PDF.',
            'info'
          );
          return;
        }

        // Open modern DOCX and PPTX directly inside the unified Reader (saved to Library)!
        if (inspected.ok && (inspected.format === 'docx' || inspected.format === 'pptx')) {
          setIsImporting(true);
          try {
            const bytes = new Uint8Array(await firstOffice.arrayBuffer());
            const extRe = new RegExp(`\\.${inspected.format}$`, 'i');
            const rawSafe = sanitizeFilename(firstOffice.name, `document.${inspected.format}`);
            const safeName = extRe.test(rawSafe) ? rawSafe : `${rawSafe}.${inspected.format}`;
            const saved = await savePdfToVault({
              name: safeName,
              path: meta.pathLabel || '/External/Opened',
              sourceType: 'external',
              docType: inspected.format,
              bytes,
              pageCount: 1,
              thumbnailDataUrl: '',
            });
            if (saved) {
              await refreshVaultList();
              requestPersistentVaultStorage().catch(() => {});
              setActiveToolId(null);
              setSheetPreviewState(null);
              setDownloadCenterOpen(false);
              setQuickActionOpen(false);
              setDroppedFile(null);
              setCompareModeState({ open: false, initialDocA: null });
              await openVaultRecordInReader(saved, bytes);
              notify(
                plan.mixed
                  ? i18nValue.t('routerMixedSkippedToast')
                  : i18nValue.t('externalFileOpenedToast'),
                'success'
              );
            }
          } catch {
            notify(i18nValue.t('readerErrorDoc'), 'error');
          } finally {
            setIsImporting(false);
          }
          return;
        }

        // Other Office formats (e.g. .xlsx) route cleanly to Office Converter
        const officeCheck = await validateFileSignature(firstOffice, 'office');
        if (!officeCheck.valid) {
          notify(i18nValue.t('securitySpoofedFileToast'), 'error');
          return;
        }
        setActiveReaderTabId(null);
        setCompareModeState({ open: false, initialDocA: null });
        setIncomingFile({
          id: `incoming-office-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          toolId: 'office-converter',
          subTab: 'office-to-pdf',
          file: firstOffice,
          name: sanitizeFilename(firstOffice.name, 'document.docx'),
        });
        setActiveToolId('office-converter');
        notify(
          plan.mixed ? i18nValue.t('routerMixedSkippedToast') : i18nValue.t('routerRoutedOfficeToast'),
          'success'
        );
        scrollToTop();
        return;
      }

      if (plan.action === 'unsupported-only') {
        notify(i18nValue.t('routerUnsupportedOnlyToast'), 'info');
      }
    },
    [refreshVaultList, openVaultRecordInReader, notify, i18nValue, lang, scrollToTop]
  );

  const routeIncomingPlanRef = useRef(routeIncomingPlan);
  routeIncomingPlanRef.current = routeIncomingPlan;

  // V3.0 Part 2 Smart Incoming File Router (PWA launchQueue, Share Target, Capacitor APK Bridge, Custom Event)
  useEffect(() => {
    return setupIncomingFileRouter({
      onRouteFiles: (plan, meta) => routeIncomingPlanRef.current?.(plan, meta),
    });
  }, []);

  // V4.0 Stage 2 — Native Android ACTION_VIEW / ACTION_SEND / ACTION_SEND_MULTIPLE auto-open on cold start & warm resume
  useEffect(() => {
    if (!nativeAndroid) return undefined;
    let disposed = false;

    const drainNativeLaunchIntents = async (initialPayload = null) => {
      const stagedDocs = [];
      const pushIfUnseen = (payload) => {
        if (!payload || !payload.hasDocument || !payload.webUrl) return;
        const key = payload.docId || payload.path || payload.webUrl;
        if (seenNativeDocIdsRef.current.has(key)) return;
        seenNativeDocIdsRef.current.add(key);
        stagedDocs.push(payload);
      };

      if (initialPayload) {
        pushIfUnseen(initialPayload);
      }

      // Always call getLaunchIntentDocument() to consume cold-start or queued ACTION_SEND_MULTIPLE items
      for (let i = 0; i < 32; i += 1) {
        const nextDoc = await getLaunchIntentDocument();
        if (!nextDoc || !nextDoc.hasDocument || !nextDoc.webUrl) break;
        pushIfUnseen(nextDoc);
        if (!nextDoc.remainingCount || nextDoc.remainingCount <= 0) break;
      }

      if (disposed || stagedDocs.length === 0) return;

      const resolvedFiles = [];
      for (const doc of stagedDocs) {
        const fileObj = await fetchNativeDocumentAsFile(
          doc.webUrl,
          doc.name || 'shared_document',
          doc.mimeType || 'application/octet-stream'
        );
        if (fileObj) {
          resolvedFiles.push({ file: fileObj, doc });
        }
      }

      if (disposed || resolvedFiles.length === 0) return;

      const imageItems = [];
      const docItems = [];
      for (const item of resolvedFiles) {
        const mime = String(item.doc.mimeType || item.file.type || '').toLowerCase();
        const lowerName = String(item.file.name || '').toLowerCase();
        if (mime.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(lowerName)) {
          imageItems.push(item.file);
        } else {
          docItems.push(item);
        }
      }

      // 1) Incoming PDF / DOCX / DOC / PPTX / PPT -> save to Recent Vault & open immediately in Reader
      if (docItems.length > 0) {
        setIsImporting(true);
        try {
          let firstSaved = null;
          let firstBytes = null;
          let hasLegacyPpt = false;

          for (const { file, doc } of docItems) {
            const inspected = await inspectDocumentFormat(file);
            const lowerName = String(file.name || '').toLowerCase();
            const isLegacyWord = inspected.format === 'legacy-office' && lowerName.endsWith('.doc');
            if (inspected.format === 'legacy-office' && !isLegacyWord) {
              hasLegacyPpt = true;
              continue;
            }
            const resolvedFormat = isLegacyWord ? 'docx' : inspected.format;
            if (!isLegacyWord && (!inspected.ok || !['pdf', 'docx', 'pptx'].includes(resolvedFormat))) {
              continue;
            }

            const streamUrl = doc.path ? toNativeStreamUrl(doc.path) || doc.webUrl : doc.webUrl;
            const extRe = new RegExp(`\\.${resolvedFormat}$`, 'i');
            const rawSafe = sanitizeFilename(file.name, `document.${resolvedFormat}`);
            const safeName = isLegacyWord
              ? rawSafe
              : extRe.test(rawSafe)
                ? rawSafe
                : `${rawSafe}.${resolvedFormat}`;

            if (resolvedFormat === 'pdf' && streamUrl) {
              // Zero-copy streaming for incoming native Android PDFs
              const saved = await savePdfToVault({
                name: safeName,
                path: '/External/Opened',
                sourceType: 'external',
                docType: 'pdf',
                bytes: null,
                size: Number(doc.size) || file.size || 0,
                pageCount: 1,
                thumbnailDataUrl: '',
                nativePath: doc.path || null,
                nativeWebUrl: streamUrl,
              });
              if (!firstSaved) {
                firstSaved = saved;
                firstBytes = null;
              }
              continue;
            }

            const bytes = new Uint8Array(await file.arrayBuffer());
            const saved = await savePdfToVault({
              name: safeName,
              path: '/External/Opened',
              sourceType: 'external',
              docType: resolvedFormat,
              bytes,
              pageCount: 1,
              thumbnailDataUrl: '',
              nativePath: doc.path || null,
              nativeWebUrl: doc.webUrl || null,
            });
            if (!firstSaved) {
              firstSaved = saved;
              firstBytes = bytes;
            }
          }

          if (hasLegacyPpt && !firstSaved) {
            notify(
              lang === 'en'
                ? 'Legacy .ppt binary files cannot be opened directly. Please save as .pptx or .pdf first.'
                : 'صيغة PowerPoint القديمة (.ppt) غير مدعومة مباشرة؛ يرجى حفظ الملف بصيغة .pptx أو PDF.',
              'info'
            );
          }

          if (firstSaved && !disposed) {
            await refreshVaultList();
            requestPersistentVaultStorage().catch(() => {});
            setActiveToolId(null);
            setSheetPreviewState(null);
            setDownloadCenterOpen(false);
            setQuickActionOpen(false);
            setDroppedFile(null);
            setCompareModeState({ open: false, initialDocA: null });
            await openVaultRecordInReader(firstSaved, firstBytes);
            notify(i18nValue.t('externalFileOpenedToast'), 'success');
          }
        } catch {
          notify(i18nValue.t('readerErrorDoc'), 'error');
        } finally {
          if (!disposed) setIsImporting(false);
        }
        return;
      }

      // 2) Incoming image/* via ACTION_SEND -> route directly into Smart Scanner ready for cropping/PDF export
      if (imageItems.length > 0 && !disposed) {
        setActiveReaderTabId(null);
        setSheetPreviewState(null);
        setDownloadCenterOpen(false);
        setQuickActionOpen(false);
        setDroppedFile(null);
        setCompareModeState({ open: false, initialDocA: null });
        setIncomingFile({
          id: `native-scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          toolId: 'smart-scanner',
          files: imageItems,
        });
        setActiveToolId('smart-scanner');
        notify(i18nValue.t('scannerIncomingImagesToast'), 'success');
        scrollToTop();
      }
    };

    // Cold-start intake
    drainNativeLaunchIntents();

    // Warm-resume intake (`mirva:incomingDocument`)
    const unsubscribe = onIncomingDocument((docPayload) => {
      drainNativeLaunchIntents(docPayload);
    });

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [nativeAndroid, i18nValue, lang, notify, openVaultRecordInReader, refreshVaultList, scrollToTop]);

  const handleOpenSamplePdf = useCallback(async () => {
    setIsImporting(true);
    try {
      const { createFocusReaderSamplePdf } = await import('./utils/samplePdfGenerator.js');
      const { name, path, bytes } = await createFocusReaderSamplePdf();
      const { pageCount, thumbnailDataUrl } = await extractPdfThumbnailAndCount(bytes);
      const saved = await savePdfToVault({
        name,
        path: path || "/Ahmed's Paper/Guides",
        sourceType: 'guide',
        bytes,
        pageCount,
        thumbnailDataUrl,
      });
      await refreshVaultList();
      await openVaultRecordInReader(saved, bytes);
    } catch {
      notify(i18nValue.t('readerErrorDoc'), 'error');
    } finally {
      setIsImporting(false);
    }
  }, [refreshVaultList, openVaultRecordInReader, notify, i18nValue]);

  const handleLinkLocalFolder = useCallback(async () => {
    if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') return;
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
      const folderName = dirHandle.name || 'Local';
      const found = [];
      for await (const [entryName, handle] of dirHandle.entries()) {
        if (handle.kind === 'file' && entryName.toLowerCase().endsWith('.pdf')) {
          const fileObj = await handle.getFile();
          found.push({
            id: `linked-${folderName}-${entryName}-${fileObj.size}`,
            name: entryName,
            path: `/${folderName}`,
            size: fileObj.size,
            pageCount: 0,
            lastOpened: fileObj.lastModified || Date.now(),
            createdAt: fileObj.lastModified || Date.now(),
            lastReadPage: 1,
            favorite: false,
            bookmarks: [],
            highlights: [],
            thumbnailDataUrl: '',
            sourceType: 'linked',
            fileHandle: handle,
          });
        }
      }
      setLinkedFiles(found);
      notify(
        `${i18nValue.t('homeLinkedFolderLoaded')} (${found.length})`,
        'success'
      );
    } catch (err) {
      if (err?.name !== 'AbortError') {
        notify(i18nValue.t('readerErrorDoc'), 'error');
      }
    }
  }, [notify, i18nValue]);

  const handleCloseReaderTab = useCallback((tabId) => {
    setOpenReaderTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      setActiveReaderTabId((curr) => {
        if (curr !== tabId) return curr;
        return next.length > 0 ? next[next.length - 1].id : null;
      });
      return next;
    });
  }, []);

  const handleUpdateReaderPage = useCallback(async (fileId, pageNumber, totalPages) => {
    setOpenReaderTabs((prev) =>
      prev.map((tab) =>
        tab.id === fileId
          ? { ...tab, currentPage: pageNumber, pageCount: totalPages || tab.pageCount }
          : tab
      )
    );
    if (!fileId.startsWith('linked-') && !fileId.startsWith('quickopen-')) {
      const updated = await saveVaultLastReadPage(fileId, pageNumber, totalPages);
      if (updated) {
        setVaultFiles((prev) =>
          prev.map((f) =>
            f.id === fileId
              ? { ...updated, pageCount: totalPages || updated.pageCount }
              : f
          )
        );
      }
    }
  }, []);

  const handleToggleBookmark = useCallback(
    async (fileId, pageNumber) => {
      if (fileId.startsWith('linked-') || fileId.startsWith('quickopen-')) {
        setOpenReaderTabs((prev) =>
          prev.map((tab) => {
            if (tab.id !== fileId) return tab;
            const list = normalizeBookmarkList(tab.bookmarks, tab.pageCount || 9999);
            const exists = list.some((b) => b.pageNumber === pageNumber);
            const next = exists
              ? list.filter((b) => b.pageNumber !== pageNumber)
              : [
                  ...list,
                  {
                    id: `bm-p${pageNumber}-${Date.now()}`,
                    pageNumber,
                    label: '',
                    createdAt: Date.now(),
                  },
                ].sort((a, b) => a.pageNumber - b.pageNumber);
            return { ...tab, bookmarks: next };
          })
        );
        return;
      }
      const updated = await toggleVaultBookmark(fileId, pageNumber);
      if (!updated) return;
      setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
      setOpenReaderTabs((prev) =>
        prev.map((tab) =>
          tab.id === fileId ? { ...tab, bookmarks: updated.bookmarks } : tab
        )
      );
      const isNowBookmarked =
        Array.isArray(updated.bookmarks) &&
        updated.bookmarks.some(
          (b) => (typeof b === 'number' ? b : b?.pageNumber) === pageNumber
        );
      notify(
        isNowBookmarked
          ? i18nValue.t('readerBookmarkAdded')
          : i18nValue.t('readerBookmarkRemoved'),
        'info'
      );
    },
    [notify, i18nValue]
  );

  const handleSetBookmarks = useCallback(async (fileId, bookmarks) => {
    const clean = normalizeBookmarkList(bookmarks);
    setOpenReaderTabs((prev) =>
      prev.map((tab) => (tab.id === fileId ? { ...tab, bookmarks: clean } : tab))
    );
    if (fileId.startsWith('linked-') || fileId.startsWith('quickopen-')) return;
    const updated = await setVaultBookmarks(fileId, clean);
    if (updated) {
      setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    }
  }, []);

  const handleSaveReaderOverrides = useCallback(async (fileId, overrides = {}) => {
    if (!fileId) return;
    setOpenReaderTabs((prev) =>
      prev.map((tab) => (tab.id === fileId ? { ...tab, ...overrides } : tab))
    );
    if (fileId.startsWith('linked-') || fileId.startsWith('quickopen-')) return;
    const updated = await saveVaultReaderOverrides(fileId, overrides);
    if (updated) {
      setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    }
  }, []);

  const handleSaveAnnotations = useCallback(async (fileId, annotations) => {
    const clean = Array.isArray(annotations) ? annotations : [];
    setOpenReaderTabs((prev) =>
      prev.map((tab) =>
        tab.id === fileId ? { ...tab, annotations: clean, highlights: [] } : tab
      )
    );
    if (fileId.startsWith('linked-') || fileId.startsWith('quickopen-')) return;
    const updated = await saveVaultAnnotations(fileId, clean);
    if (updated) {
      setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    }
  }, []);

  const handleUpdateVaultPdfBytes = useCallback(async (fileId, bytes, options = {}) => {
    if (!fileId || !bytes) return;
    const nextAnnotations = Array.isArray(options?.annotations) ? options.annotations : [];
    const { pageCount, thumbnailDataUrl } = await extractPdfThumbnailAndCount(bytes);
    if (fileId.startsWith('linked-') || fileId.startsWith('quickopen-')) {
      setOpenReaderTabs((prev) =>
        prev.map((tab) =>
          tab.id === fileId
            ? {
                ...tab,
                bytes,
                pageCount,
                annotations: nextAnnotations,
                highlights: [],
              }
            : tab
        )
      );
      return;
    }
    const updated = await updateVaultFileBytes(fileId, bytes, {
      pageCount,
      thumbnailDataUrl,
      annotations: nextAnnotations,
      highlights: [],
    });
    if (updated) {
      setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
      setOpenReaderTabs((prev) =>
        prev.map((tab) =>
          tab.id === fileId
            ? {
                ...tab,
                bytes,
                pageCount: updated.pageCount || pageCount,
                annotations: nextAnnotations,
                highlights: [],
              }
            : tab
        )
      );
    }
  }, []);

  const handleToggleFileFavorite = useCallback(async (fileId) => {
    if (fileId.startsWith('linked-')) {
      setLinkedFiles((prev) =>
        prev.map((f) => (f.id === fileId ? { ...f, favorite: !f.favorite } : f))
      );
      return;
    }
    const updated = await toggleVaultFileFavorite(fileId);
    if (updated) {
      setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    }
  }, []);

  const handleRenameFile = useCallback(async (fileIdOrObj, newName) => {
    const safeName = sanitizeFilename(newName, 'document.pdf');
    const isNativeOnly =
      typeof fileIdOrObj === 'object' &&
      fileIdOrObj !== null &&
      fileIdOrObj.sourceType === 'mirva-download';

    if (isNativeOnly && fileIdOrObj.nativePath) {
      const renamedNative = await renameNativeFile(fileIdOrObj.nativePath, safeName);
      if (renamedNative?.renamed) {
        await refreshNativeDeviceLibrary({ downloadsOnly: true });
      }
      return;
    }

    const fileId = typeof fileIdOrObj === 'string' ? fileIdOrObj : fileIdOrObj?.id;
    if (!fileId) return;
    const existing = vaultFilesRef.current.find((f) => f.id === fileId);

    let nativePatch = null;
    if (isNativeAndroid() && existing?.nativePath) {
      const renamedNative = await renameNativeFile(existing.nativePath, safeName);
      if (renamedNative?.renamed) {
        nativePatch = {
          nativePath: renamedNative.path,
          nativeWebUrl: renamedNative.webUrl,
        };
      }
    }

    let updated = await renameVaultFile(fileId, safeName);
    if (!updated) return;
    if (nativePatch) {
      updated = (await updateVaultFileMeta(fileId, nativePatch)) || updated;
      refreshNativeDeviceLibrary({ downloadsOnly: true }).catch(() => {});
    }
    setVaultFiles((prev) => prev.map((f) => (f.id === fileId ? updated : f)));
    setOpenReaderTabs((prev) =>
      prev.map((tab) => (tab.id === fileId ? { ...tab, name: updated.name } : tab))
    );
  }, [refreshNativeDeviceLibrary]);

  const handleDeleteFile = useCallback(
    async (fileOrId) => {
      if (!fileOrId) return;
      const target =
        typeof fileOrId === 'string'
          ? vaultFiles.find((f) => f.id === fileOrId) ||
            linkedFiles.find((f) => f.id === fileOrId) || { id: fileOrId, sourceType: 'vault' }
          : fileOrId;
      if (!target?.id) return;

      if (target.sourceType === 'mirva-download' && target.nativePath) {
        await deleteNativeFile(target.nativePath);
        await refreshNativeDeviceLibrary({ downloadsOnly: true });
        return;
      }

      if (target.sourceType === 'linked') {
        setLinkedFiles((prev) => prev.filter((f) => f.id !== target.id));
      } else {
        if (isNativeAndroid() && target.isGenerated && target.nativePath) {
          await deleteNativeFile(target.nativePath);
          refreshNativeDeviceLibrary({ downloadsOnly: true }).catch(() => {});
        }
        await deleteVaultFile(target.id);
        setVaultFiles((prev) => prev.filter((f) => f.id !== target.id));
      }
      handleCloseReaderTab(target.id);
    },
    [vaultFiles, linkedFiles, handleCloseReaderTab, refreshNativeDeviceLibrary]
  );

  const handleDownloadVaultFile = useCallback(async (file) => {
    if (!file) return;
    let bytes = null;
    if (file.sourceType === 'linked' && file.fileHandle) {
      const f = await file.fileHandle.getFile();
      bytes = new Uint8Array(await f.arrayBuffer());
    } else {
      bytes = await getVaultFileBytes(file.id);
      if ((!bytes || bytes.byteLength === 0) && (file.nativeWebUrl || file.webUrl || file.nativePath)) {
        const url = toNativeStreamUrl(file.nativePath) || file.nativeWebUrl || file.webUrl;
        if (url) {
          try {
            const res = await fetch(url);
            if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
          } catch {
            // ignore
          }
        }
      }
    }
    if (bytes && bytes.byteLength > 0) {
      triggerBrowserDownload(bytes, file.name, file.docType);
    }
  }, []);

  const handleDownloadReaderTab = useCallback(async (tab) => {
    if (tab?.bytes && tab.bytes.byteLength > 0) {
      triggerBrowserDownload(tab.bytes, tab.name, tab.docType);
      return;
    }
    if (tab?.streamUrl) {
      try {
        const res = await fetch(tab.streamUrl);
        if (res.ok) {
          const buf = new Uint8Array(await res.arrayBuffer());
          triggerBrowserDownload(buf, tab.name, tab.docType);
        }
      } catch {
        // ignore
      }
    }
  }, []);

  const handleProcessVaultFileInTool = useCallback(
    async (file) => {
      if (!file) return;
      let bytes = null;
      if (file.sourceType === 'linked' && file.fileHandle) {
        const f = await file.fileHandle.getFile();
        bytes = new Uint8Array(await f.arrayBuffer());
      } else {
        bytes = await getVaultFileBytes(file.id);
        if ((!bytes || bytes.byteLength === 0) && (file.nativeWebUrl || file.webUrl || file.nativePath)) {
          const url = toNativeStreamUrl(file.nativePath) || file.nativeWebUrl || file.webUrl;
          if (url) {
            try {
              const res = await fetch(url);
              if (res.ok) bytes = new Uint8Array(await res.arrayBuffer());
            } catch {
              // ignore
            }
          }
        }
      }
      if (!bytes || bytes.byteLength === 0) {
        notify(i18nValue.t('readerErrorDoc'), 'error');
        return;
      }
      const resolvedDocType = file.docType || inferDocTypeFromName(file.name);
      const fileObj = new File([bytes], file.name, {
        type: getMimeForDocType(resolvedDocType, file.name),
      });
      if (resolvedDocType === 'docx' || resolvedDocType === 'pptx') {
        setActiveReaderTabId(null);
        setIncomingFile({
          id: `office-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          toolId: 'office-converter',
          subTab: 'office-to-pdf',
          file: fileObj,
          name: file.name,
        });
        setActiveToolId('office-converter');
        return;
      }
      setDroppedFile(fileObj);
    },
    [notify, i18nValue]
  );

  const handleClearTempCache = useCallback(async () => {
    const activeDocIds = openReaderTabs.map((t) => t.id);
    const result = await clearTemporaryCache({ activeDocIds });
    notify(i18nValue.t('storageClearTempDone'), 'success');
    return result;
  }, [openReaderTabs, notify, i18nValue]);

  const handleExportBackup = useCallback(async () => {
    const payload = buildLocalBackupPayload({
      settings,
      favorites,
      folders: vaultFolders,
      files: vaultFiles,
    });
    const jsonText = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = formatBackupFilename(new Date());
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    playMivraChime();
    notify(i18nValue.t('settingsBackupExportDone'), 'success');
  }, [settings, favorites, vaultFolders, vaultFiles, notify, i18nValue]);

  const handleImportBackup = useCallback(
    async (file) => {
      if (!file) return { ok: false };
      try {
        const rawText = await file.text();
        const parsed = parseAndValidateBackupJson(rawText);
        if (!parsed.valid || !parsed.data) {
          notify(i18nValue.t('settingsBackupInvalidError'), 'error');
          return { ok: false, errorCode: parsed.errorCode };
        }

        const merged = mergeBackupData({
          backup: parsed.data,
          existingSettings: settings,
          existingFavorites: favorites,
          existingFolders: vaultFolders,
          existingFiles: vaultFiles,
        });

        await applyMergedBackupToVault({
          foldersToCreate: merged.foldersToCreate,
          filePatches: merged.filePatches,
        });

        const persistedSettings = saveSettings(merged.mergedSettings);
        setSettings(persistedSettings);
        setFavorites(merged.mergedFavorites);
        saveFavorites(merged.mergedFavorites);

        await refreshVaultList();

        if (merged.filePatches.length > 0) {
          const patchById = new Map(merged.filePatches.map((p) => [p.id, p.patch]));
          setOpenReaderTabs((prev) =>
            prev.map((tab) => {
              const p = patchById.get(tab.id);
              if (!p) return tab;
              return {
                ...tab,
                bookmarks: p.bookmarks || tab.bookmarks,
                annotations: p.annotations || tab.annotations,
                readerThemeOverride: p.readerThemeOverride ?? tab.readerThemeOverride,
                autoCropMargins:
                  typeof p.autoCropMargins === 'boolean'
                    ? p.autoCropMargins
                    : tab.autoCropMargins,
              };
            })
          );
        }

        playMivraChime();
        notify(i18nValue.t('settingsBackupImportDone'), 'success');
        return { ok: true, stats: merged.stats };
      } catch {
        notify(i18nValue.t('settingsBackupInvalidError'), 'error');
        return { ok: false, errorCode: 'IMPORT_FAILED' };
      }
    },
    [settings, favorites, vaultFolders, vaultFiles, refreshVaultList, notify, i18nValue]
  );

  // ============================================================
  // TOOL PINS, HISTORY & TOOL NAVIGATION
  // ============================================================

  const handleToggleFavoriteTool = useCallback((toolId) => {
    setFavorites((prev) => {
      const next = toggleFavoriteId(prev, toolId);
      saveFavorites(next);
      return next;
    });
  }, []);

  const handleLogActivity = useCallback((payload) => {
    setHistory((prev) => {
      const next = addHistoryEntry(prev, payload);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleDeleteHistoryEntry = useCallback((entryId) => {
    setHistory((prev) => {
      const next = removeHistoryEntry(prev, entryId);
      saveHistory(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    saveHistory([]);
    notify(
      lang === 'en' ? 'Cleared local activity history.' : 'تم مسح سجل العمليات بنجاح.',
      'info'
    );
  }, [notify, lang]);

  const handleSelectTab = useCallback((tabId) => {
    setActiveToolId(null);
    setActiveReaderTabId(null);
    setActiveTab(tabId);
    setSearchQuery('');
    scrollToTop();
  }, []);

  const handleOpenPermissionsCenter = useCallback(() => {
    setActiveToolId(null);
    setActiveReaderTabId(null);
    setActiveTab('account');
    scrollToTop();
  }, []);

  const handleOpenTool = useCallback((toolId) => {
    if (toolId === 'compare-pdf') {
      setActiveReaderTabId(null);
      setActiveToolId(null);
      setCompareModeState({ open: true, initialDocA: null });
      return;
    }
    setCompareModeState({ open: false, initialDocA: null });
    setActiveReaderTabId(null);
    setActiveToolId(toolId);
    scrollToTop();
  }, []);

  const handleBackHome = useCallback(() => {
    setActiveToolId(null);
    setActiveReaderTabId(null);
    scrollToTop();
  }, []);

  const handleContinueInTool = useCallback(
    (targetToolId, bytes, name, subTab = null) => {
      if (!bytes) return;
      const safeName = name || 'document.pdf';
      const id = `pipe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setActiveReaderTabId(null);

      const fileObj = new File([bytes], safeName, { type: 'application/pdf' });
      setIncomingFile({
        id,
        toolId: targetToolId,
        file: fileObj,
        bytes,
        name: safeName,
        subTab,
      });
      setActiveToolId(targetToolId);

      notify(
        lang === 'en'
          ? 'Transferred file directly to the selected tool without re-uploading!'
          : 'تم نقل الملف مباشرة إلى الأداة المختارة بدون إعادة رفع!',
        'success'
      );
      scrollToTop();
    },
    [notify, lang]
  );

  const handleOpenReaderTabInTool = useCallback(
    async (toolId, tab, subTab = null) => {
      if (tab?.bytes && tab.bytes.byteLength > 0) {
        handleContinueInTool(toolId, tab.bytes, tab.name, subTab);
        return;
      }
      if (tab?.streamUrl) {
        try {
          const res = await fetch(tab.streamUrl);
          if (res.ok) {
            const buf = new Uint8Array(await res.arrayBuffer());
            handleContinueInTool(toolId, buf, tab.name, subTab);
          }
        } catch {
          notify(i18nValue.t('readerErrorDoc'), 'error');
        }
      }
    },
    [handleContinueInTool, notify, i18nValue]
  );

  const handleOpenCompareMode = useCallback((tab = null) => {
    setActiveToolId(null);
    setActiveReaderTabId(null);
    setCompareModeState({
      open: true,
      initialDocA: tab?.bytes
        ? { id: tab.id, name: tab.name, bytes: tab.bytes, password: tab.password || undefined }
        : null,
    });
  }, []);

  const handleQuickOpenPdfInTool = useCallback((toolId, file) => {
    setActiveReaderTabId(null);
    setIncomingFile({
      id: `quick-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      toolId,
      file,
      subTab:
        toolId === 'pdf-images'
          ? 'pdf-to-images'
          : toolId === 'office-converter'
            ? 'pdf-to-word'
            : null,
    });
    setActiveToolId(toolId);
    scrollToTop();
  }, []);

  const activeIncomingForCurrentTool =
    incomingFile && incomingFile.toolId === activeToolId ? incomingFile : null;

  // Keep latest navigation state in ref for popstate & Capacitor backButton handlers
  navStateRef.current = {
    droppedFile,
    fileSearchOpen,
    downloadCenterOpen,
    quickActionOpen,
    sheetPreviewOpen: Boolean(sheetPreviewState),
    compareModeOpen: compareModeState.open,
    activeReaderTabId,
    activeToolId,
    activeTab,
    isSecretGameOpen,
    t: i18nValue.t,
    notify,
  };

  // Reset 2-second Home exit guard whenever navigation leaves pure Home state
  useEffect(() => {
    if (
      activeTab !== 'home' ||
      activeToolId ||
      activeReaderTabId ||
      compareModeState.open ||
      quickActionOpen ||
      fileSearchOpen ||
      downloadCenterOpen ||
      sheetPreviewState ||
      droppedFile ||
      isSecretGameOpen
    ) {
      lastHomeBackAtRef.current = 0;
      if (typeof window !== 'undefined' && !window.history.state?.apTrap) {
        try {
          window.history.pushState({ apTrap: true, ts: Date.now() }, '');
        } catch {
          // Ignore restricted history environments
        }
      }
    }
  }, [
    activeTab,
    activeToolId,
    activeReaderTabId,
    compareModeState.open,
    quickActionOpen,
    fileSearchOpen,
    downloadCenterOpen,
    sheetPreviewState,
    droppedFile,
    isSecretGameOpen,
  ]);

  // V2.9 System Edge-Back Gesture (History API popstate) & Capacitor Hardware Back Button
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const ensureTrapState = () => {
      try {
        window.history.pushState({ apTrap: true, ts: Date.now() }, '');
      } catch {
        // Ignore restricted history environments
      }
    };

    try {
      if (!window.history.state?.apTrap) {
        window.history.replaceState({ apRoot: true }, '');
        ensureTrapState();
      }
    } catch {
      // Ignore restricted history environments
    }

    const executeBackAction = (fromPopState = false) => {
      const s = navStateRef.current;

      // Priority 0: Active Secret Game only closes via its explicit Exit (X) button
      if (s.isSecretGameOpen || (typeof window !== 'undefined' && window.__MIVRA_GAME_ACTIVE__)) {
        if (fromPopState) ensureTrapState();
        return 'handled';
      }

      // Priority 1: Home z-[110] Document Options Bottom Sheet / Rename / Move / Folder modals & drill-down
      if (!s.activeReaderTabId && !s.activeToolId && s.activeTab === 'home') {
        const handledHomeOverlay = homeBackHandlerRef.current?.();
        if (handledHomeOverlay) {
          if (fromPopState) ensureTrapState();
          return 'handled';
        }
      }

      // Priority 2: Top-level app modals/sheets & Dual-Pane Compare
      const hasOpenModal = Boolean(
        s.fileSearchOpen ||
          s.droppedFile ||
          s.sheetPreviewOpen ||
          s.downloadCenterOpen ||
          s.quickActionOpen ||
          s.compareModeOpen
      );
      if (hasOpenModal) {
        if (s.fileSearchOpen) setFileSearchOpen(false);
        else if (s.droppedFile) setDroppedFile(null);
        else if (s.sheetPreviewOpen) setSheetPreviewState(null);
        else if (s.downloadCenterOpen) setDownloadCenterOpen(false);
        else if (s.quickActionOpen) setQuickActionOpen(false);
        else if (s.compareModeOpen) setCompareModeState({ open: false, initialDocA: null });
        if (fromPopState) ensureTrapState();
        return 'handled';
      }

      // Priority 3: Inside Focus Reader — delegate overlays & Edit->Read first
      if (s.activeReaderTabId) {
        const handledInsideReader = readerBackHandlerRef.current?.();
        if (handledInsideReader) {
          if (fromPopState) ensureTrapState();
          return 'handled';
        }
      }

      // Priority 4: Settings QR Modal / Sub-Pages -> return cleanly to Settings Root
      if (!s.activeReaderTabId && !s.activeToolId && s.activeTab === 'account') {
        const handledSettingsSub = settingsBackHandlerRef.current?.();
        if (handledSettingsSub) {
          if (fromPopState) ensureTrapState();
          return 'handled';
        }
      }

      const step = resolveBackStep(
        {
          hasOpenModal: false,
          isReaderOpen: Boolean(s.activeReaderTabId),
          activeToolId: s.activeToolId,
          activeTab: s.activeTab,
        },
        {
          now: Date.now(),
          lastHomeBackAt: lastHomeBackAtRef.current,
          exitWindowMs: DOUBLE_BACK_EXIT_WINDOW_MS,
        }
      );

      if (step.action === 'close-reader') {
        setActiveReaderTabId(null);
        if (fromPopState) ensureTrapState();
        return 'handled';
      }
      if (step.action === 'close-tool') {
        setActiveToolId(null);
        scrollToTop();
        if (fromPopState) ensureTrapState();
        return 'handled';
      }
      if (step.action === 'go-home') {
        setActiveTab('home');
        setSearchQuery('');
        scrollToTop();
        if (fromPopState) ensureTrapState();
        return 'handled';
      }
      if (step.action === 'confirm-exit') {
        lastHomeBackAtRef.current = step.nextHomeBackAt || Date.now();
        s.notify?.(s.t('navSwipeBackAgainToExit'), 'info');
        if (fromPopState) ensureTrapState();
        return 'confirm-exit';
      }

      lastHomeBackAtRef.current = 0;
      return 'allow-exit';
    };

    const onPopState = () => {
      executeBackAction(true);
    };

    window.addEventListener('popstate', onPopState);
    const detachCapacitor = attachCapacitorBackButtonListener(() => executeBackAction(false));

    return () => {
      window.removeEventListener('popstate', onPopState);
      detachCapacitor();
    };
  }, []);

  const hideChromeForSettingsSubPage =
    activeTab === 'account' && !activeToolId && settingsSubPageOpen;

  // Laser Pull-to-Refresh strictly enabled ONLY on Home & Settings root (disabled inside sub-pages)
  const ptrEnabled =
    !activeReaderTabId &&
    !activeToolId &&
    !hideChromeForSettingsSubPage &&
    (activeTab === 'home' || activeTab === 'account') &&
    !quickActionOpen &&
    !downloadCenterOpen &&
    !sheetPreviewState &&
    !droppedFile;

  return (
    <LanguageContext.Provider value={i18nValue}>
      <PipelineContext.Provider value={handleContinueInTool}>
        <GeneratedOutputContext.Provider value={generatedOutputContextValue}>
        <div
          data-installed-app={isInstalledApp ? 'true' : 'false'}
          className="ap-app-shell flex flex-col overflow-hidden bg-[#FAFAFA] dark:bg-[#000000] text-[#09090B] dark:text-[#FFFFFF] transition-colors"
        >
          {/* 1.5s Vector Script-Drawing Launch Splash (z-[200]) */}
          <LaunchSplash />

          {/* V2.6/V3.0 5-Slot Navigation Shell — completely hidden in Settings sub-pages */}
          {!hideChromeForSettingsSubPage && (
            <NavShell
              activeTab={activeTab}
              activeToolId={activeToolId}
              hideMobileBar={Boolean(activeToolId || activeReaderTabId || compareModeState.open)}
              hasUpdateAvailable={Boolean(remoteUpdate || nativeUpdateInfo?.hasUpdate)}
              onSelectTab={handleSelectTab}
              onOpenQuickAction={() => setQuickActionOpen(true)}
              onOpenScanner={() => handleOpenTool('smart-scanner')}
            />
          )}

          {/* Main Layout Shell offset for Desktop vertical rail */}
          <div className={`${!hideChromeForSettingsSubPage ? (isRtl ? 'lg:pr-20' : 'lg:pl-20') : ''} flex-1 min-h-0 min-w-0 max-w-full flex flex-col overflow-hidden`}>
            {!activeReaderTabId && !compareModeState.open && !hideChromeForSettingsSubPage && (
              <TopHeader
                activeToolId={activeToolId}
                showNewFolderButton={
                  activeTab === 'home' &&
                  !activeToolId &&
                  libraryHeaderCtx.isLibraryTab &&
                  !libraryHeaderCtx.isInsideFolder
                }
                onNewFolderClick={() => setOpenCreateFolderSignal((n) => n + 1)}
                onOpenFileSearch={() => setFileSearchOpen(true)}
                onOpenDownloadCenter={() => {
                  setDownloadCenterOpen(true);
                  handleSoftSync({ showFeedbackToast: false });
                }}
                hasUpdateAvailable={Boolean(remoteUpdate)}
                onBackHome={handleBackHome}
                onSelectTool={handleOpenTool}
              />
            )}

            {/* Custom Crimson-Red Laser Scanner Pull-to-Refresh (Home & Account only) */}
            <LaserPullToRefresh
              enabled={ptrEnabled}
              onRefresh={handleSoftSync}
              scrollContainerRef={mainScrollRef}
            />

            {/* SmartRightScrollbar strictly bounded below header & above bottom nav on Home document lists only */}
            <SmartRightScrollbar
              scrollContainerRef={mainScrollRef}
              visible={
                activeTab === 'home' &&
                !activeToolId &&
                !activeReaderTabId &&
                !compareModeState.open
              }
            />

            <main
              ref={mainScrollRef}
              data-ui-scroll="true"
              className="ap-main-scroll no-scrollbar flex-1 min-h-0 w-full min-w-0 overflow-y-auto overflow-x-hidden"
            >
              <div
                className={`ap-main-inner w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 ${
                  activeToolId
                    ? 'pb-[calc(32px+env(safe-area-inset-bottom,0px))]'
                    : 'pb-[var(--ap-main-pb)] lg:pb-10'
                }`}
              >
              {!activeToolId && remoteUpdate && (
                <UpdateBanner
                  remoteVersion={remoteUpdate}
                  onOpenDownloadCenter={() => {
                    setDownloadCenterOpen(true);
                    handleSoftSync({ showFeedbackToast: false });
                  }}
                />
              )}

              {!activeToolId && activeTab === 'home' && !isInstalledApp && (
                <InstallPromptBanner
                  canInstallPwa={Boolean(deferredInstallPrompt)}
                  onInstallPwa={handleInstallPwa}
                />
              )}

              {activeToolId ? (
                <ModuleErrorBoundary
                  moduleName={activeToolId}
                  resetKey={activeToolId}
                  onBackHome={handleBackHome}
                  testId={`tool-error-boundary-${activeToolId}`}
                >
                  <Suspense fallback={<ToolLoadingSkeleton />}>
                    {activeToolId === 'smart-scanner' && (
                      <SmartScannerTool
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onContinueInTool={handleContinueInTool}
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'office-converter' && (
                      <OfficeConverterTool
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onContinueInTool={handleContinueInTool}
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'merge-organize' && (
                      <MergeOrganizeWorkspace
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'crop-slicer' && (
                      <CropSlicerWorkspace
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'pdf-images' && (
                      <PdfImagesWorkspace
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'blank-pdf' && (
                      <BlankPdfCreatorTool
                        onContinueInTool={handleContinueInTool}
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'protect-pdf' && (
                      <ProtectUnlockPdfTool
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onSaveToVault={handleSaveBytesToVault}
                        onOpenBytesInReader={(bytes, name) =>
                          handleOpenGeneratedPdfNow({
                            bytes,
                            fileName: name,
                            sourceTool: 'قفل وفك قفل',
                          })
                        }
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}

                    {activeToolId === 'print-booklet' && (
                      <PrintPrepBookletTool
                        vaultFiles={vaultFiles}
                        incomingFile={activeIncomingForCurrentTool}
                        onConsumeIncoming={() => setIncomingFile(null)}
                        onSaveToVault={handleSaveBytesToVault}
                        onOpenBytesInReader={(bytes, name) =>
                          handleOpenGeneratedPdfNow({
                            bytes,
                            fileName: name,
                            sourceTool: 'تجهيز الطباعة والكتيب',
                          })
                        }
                        onNotify={notify}
                        onLogActivity={handleLogActivity}
                        settings={settings}
                      />
                    )}
                  </Suspense>
                </ModuleErrorBoundary>
              ) : (
                <>
                  {activeTab === 'home' && (
                    <HomeHubView
                      files={vaultFiles}
                      folders={vaultFolders}
                      linkedFiles={linkedFiles}
                      openReaderTabs={openReaderTabs}
                      searchQuery={searchQuery}
                      isImporting={isImporting}
                      openCreateFolderSignal={openCreateFolderSignal}
                      isNativeAndroid={nativeAndroid}
                      storagePermissionGranted={storagePermissionGranted}
                      isScanningDevice={isScanningDevice}
                      deviceFolders={deviceFolders}
                      mirvaDownloads={mirvaDownloads}
                      deviceFavorites={deviceFavorites}
                      homeBackHandlerRef={homeBackHandlerRef}
                      onRequestStoragePermission={handleRequestStoragePermission}
                      onRescanDeviceDocuments={() => refreshNativeDeviceLibrary()}
                      onOpenDeviceFile={handleOpenNativeDeviceFile}
                      onToggleDeviceFavorite={handleToggleDeviceFavorite}
                      onImportPdfFiles={handleImportPdfFiles}
                      onLinkLocalFolder={handleLinkLocalFolder}
                      onOpenSamplePdf={handleOpenSamplePdf}
                      onOpenFileInReader={(file) => openVaultRecordInReader(file)}
                      onResumeReaderTab={(tabId) => setActiveReaderTabId(tabId)}
                      onToggleFileFavorite={handleToggleFileFavorite}
                      onRenameFile={handleRenameFile}
                      onDownloadFile={handleDownloadVaultFile}
                      onShareFile={handleShareVaultFile}
                      onDeleteFile={handleDeleteFile}
                      onProcessFileInTool={handleProcessVaultFileInTool}
                      onOpenScanner={() => handleOpenTool('smart-scanner')}
                      onOpenPermissionsCenter={handleOpenPermissionsCenter}
                      onCreateFolder={handleCreateFolder}
                      onRenameFolder={handleRenameFolder}
                      onDeleteFolder={handleDeleteFolder}
                      onAssignFileToFolder={handleAssignFileToFolder}
                      onLibraryContextChange={setLibraryHeaderCtx}
                    />
                  )}

                  {activeTab === 'actions' && (
                    <ActionsHubView
                      favorites={favorites}
                      searchQuery={searchQuery}
                      onOpenTool={handleOpenTool}
                      onToggleFavorite={handleToggleFavoriteTool}
                    />
                  )}

                  {activeTab === 'account' && (
                    <ModuleErrorBoundary
                      moduleName={i18nValue.t('settingsTitle')}
                      onBackHome={() => handleSelectTab('home')}
                      testId="account-error-boundary"
                    >
                      <AccountSettingsView
                        settings={settings}
                        vaultFiles={vaultFiles}
                        vaultStats={vaultStats}
                        history={history}
                        customFonts={customFonts}
                        isInstalledApp={isInstalledApp}
                        hasUpdateAvailable={Boolean(remoteUpdate || nativeUpdateInfo?.hasUpdate)}
                        updateInfo={nativeUpdateInfo}
                        isCheckingUpdates={isCheckingUpdates}
                        storagePermissionGranted={storagePermissionGranted}
                        isScanningDevice={isScanningDevice}
                        backHandlerRef={settingsBackHandlerRef}
                        onCheckUpdates={() => handleCheckSmartUpdates({ showToast: true })}
                        onOpenDownloadCenter={() => {
                          setDownloadCenterOpen(true);
                          handleSoftSync({ showFeedbackToast: false });
                        }}
                        onRequestStoragePermission={handleRequestStoragePermission}
                        onRescanDeviceDocuments={() => refreshNativeDeviceLibrary({ force: true })}
                        onSubPageOpenChange={setSettingsSubPageOpen}
                        onUpdateSettings={handleUpdateSettings}
                        onDeleteFile={handleDeleteFile}
                        onClearTempCache={handleClearTempCache}
                        onExportBackup={handleExportBackup}
                        onImportBackup={handleImportBackup}
                        onOpenTool={handleOpenTool}
                        onDeleteHistoryEntry={handleDeleteHistoryEntry}
                        onClearHistory={handleClearHistory}
                        onFontsChanged={refreshCustomFonts}
                        onOpenSecretGame={handleOpenSecretGame}
                        onNotify={notify}
                      />
                    </ModuleErrorBoundary>
                  )}
                </>
              )}
              </div>
            </main>
          </div>

          {/* V2.6 Focus PDF Reader Overlay (Code-Split via React.lazy + Error Boundary) */}
          {activeReaderTabId && openReaderTabs.length > 0 && (
            <ModuleErrorBoundary
              moduleName="Focus PDF Reader"
              resetKey={activeReaderTabId}
              onBackHome={() => setActiveReaderTabId(null)}
              testId="reader-error-boundary"
            >
              <Suspense
                fallback={
                  <div className="fixed inset-0 z-[80] bg-[#000000] flex flex-col items-center justify-center gap-3 text-white">
                    <Loader2 className="w-8 h-8 animate-spin text-[#E52521]" />
                    <p className="text-xs font-bold text-white/75">{i18nValue.t('readerLoadingDoc')}</p>
                  </div>
                }
              >
                <FocusPdfReader
                  tabs={openReaderTabs}
                  activeTabId={activeReaderTabId}
                  resolvedTheme={resolvedTheme}
                  defaultReaderTheme={settings.defaultReaderTheme}
                  defaultScrollMode={settings.defaultScrollMode}
                  keepScreenAwake={Boolean(settings.keepScreenAwake)}
                  customFonts={customFonts}
                  onSelectTab={setActiveReaderTabId}
                  onCloseTab={handleCloseReaderTab}
                  onExitReader={() => setActiveReaderTabId(null)}
                  onPageChange={handleUpdateReaderPage}
                  onToggleBookmark={handleToggleBookmark}
                  onSetBookmarks={handleSetBookmarks}
                  onSaveAnnotations={handleSaveAnnotations}
                  onSaveReaderOverrides={handleSaveReaderOverrides}
                  onUpdateVaultPdfBytes={handleUpdateVaultPdfBytes}
                  onDownloadTab={handleDownloadReaderTab}
                  onOpenTabInTool={handleOpenReaderTabInTool}
                  onOpenCompareMode={handleOpenCompareMode}
                  onSaveQuickOpenToVault={handleSaveQuickOpenToVault}
                  onPromoteQuickOpenTab={handlePromoteQuickOpenTab}
                  onNotify={notify}
                  backHandlerRef={readerBackHandlerRef}
                />
              </Suspense>
            </ModuleErrorBoundary>
          )}

          {/* V3.0 Part 2 Dual-Pane Compare Mode (Code-Split via React.lazy + Error Boundary) */}
          {compareModeState.open && (
            <ModuleErrorBoundary
              moduleName={i18nValue.t('compareTitle')}
              onBackHome={() => setCompareModeState({ open: false, initialDocA: null })}
              testId="compare-error-boundary"
            >
              <Suspense
                fallback={
                  <div className="fixed inset-0 z-[85] bg-[#000000] flex flex-col items-center justify-center gap-3 text-white">
                    <Loader2 className="w-8 h-8 animate-spin text-[#E52521]" />
                    <p className="text-xs font-bold text-white/75">{i18nValue.t('compareTitle')}</p>
                  </div>
                }
              >
                <DualPaneCompareView
                  initialDocA={compareModeState.initialDocA}
                  vaultFiles={vaultFiles}
                  openTabs={openReaderTabs}
                  resolvedTheme={resolvedTheme}
                  onClose={() => setCompareModeState({ open: false, initialDocA: null })}
                  onNotify={notify}
                />
              </Suspense>
            </ModuleErrorBoundary>
          )}

          {/* V3.0 Center + Quick-Create Bottom Sheet (3 clean non-duplicate actions) */}
          <QuickActionSheet
            isOpen={quickActionOpen}
            onClose={() => setQuickActionOpen(false)}
            onOpenBlankCreator={() => handleOpenTool('blank-pdf')}
            onCreateFolderRequest={handleCreateFolderFromQuickSheet}
            onImportPdfFiles={handleImportPdfFiles}
          />

          {/* Smart Download & Install Center Modal */}
          <DownloadCenterModal
            isOpen={downloadCenterOpen}
            onClose={() => setDownloadCenterOpen(false)}
            versionInfo={versionInfo}
            canInstallPwa={Boolean(deferredInstallPrompt)}
            isInstalledApp={isInstalledApp}
            isCheckingUpdates={isCheckingUpdates}
            onCheckUpdates={() => handleSoftSync({ showFeedbackToast: true })}
            onInstallPwa={handleInstallPwa}
          />

          {/* Global Drag & Drop PDF Inspector Modal */}
          <GlobalDropModal
            droppedFile={droppedFile}
            isDraggingOverlay={isDraggingOverlay}
            onClose={() => setDroppedFile(null)}
            onOpenInReader={(file) => {
              setDroppedFile(null);
              handleImportPdfFiles([file], { openFirstInReader: true });
            }}
            onSelectTool={(toolId, file) => {
              setDroppedFile(null);
              handleImportPdfFiles([file], { openFirstInReader: false });
              handleQuickOpenPdfInTool(toolId, file);
            }}
          />

          {/* In-App Visual Sheet Preview Modal (Safe iOS Standalone PWA Fallback & Quick Inspect) */}
          {Boolean(sheetPreviewState) && (
            <Suspense fallback={null}>
              <SheetPreviewModal
                isOpen={Boolean(sheetPreviewState)}
                bytes={sheetPreviewState?.bytes}
                fileName={sheetPreviewState?.fileName}
                pageCount={sheetPreviewState?.pageCount}
                onClose={() => setSheetPreviewState(null)}
              />
            </Suspense>
          )}

          <ToastContainer toasts={toasts} onDismiss={dismissToast} />

          {/* Global Files-Only Search Modal (PDF, DOCX, DOC, PPTX, PPT across all sources) */}
          <FileSearchModal
            isOpen={fileSearchOpen}
            onClose={() => setFileSearchOpen(false)}
            vaultFiles={vaultFiles}
            deviceFolders={deviceFolders}
            mirvaDownloads={mirvaDownloads}
            linkedFiles={linkedFiles}
            folders={vaultFolders}
            onSelectFile={(doc) => {
              if (doc._kind === 'device' || (doc.nativePath && !vaultFiles.some((f) => f.id === doc.id))) {
                handleOpenNativeDeviceFile(doc);
              } else {
                openVaultRecordInReader(doc);
              }
            }}
          />

          {isSecretGameOpen && (
            <Suspense fallback={null}>
              <MivraSecretGame onClose={handleCloseSecretGame} />
            </Suspense>
          )}
        </div>
        </GeneratedOutputContext.Provider>
      </PipelineContext.Provider>
    </LanguageContext.Provider>
  );
}
