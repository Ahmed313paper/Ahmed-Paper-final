import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  X,
  Search,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  SunMoon,
  BookOpen,
  Loader2,
  AlertCircle,
  Undo2,
  Redo2,
  Eye,
  Pencil,
  MoreVertical,
  LayoutGrid,
  Download,
  Share2,
  RotateCw,
  ScrollText,
  Layers,
  Info,
  FolderCheck,
  FolderPlus,
  FileText,
  Trash2,
  Lock,
  EyeOff,
  Columns2,
  Sparkles,
  Pipette,
  Crop,
  ListTree,
} from 'lucide-react';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  attachEmergencyFlushListeners,
  clearEmergencyDraft,
  createAutoSaveController,
  readEmergencyDraft,
  requestPersistentVaultStorage,
  saveEmergencyDraft,
} from '../../utils/autoSaveEngine.js';
import { playMivraChime } from '../../utils/soundService.js';
import { openPdfJsDocument } from '../../utils/pdfWorker.js';
import {
  clampPageNumber,
  inferDocTypeFromName,
  normalizeBookmarkList,
  searchDocumentText,
  normalizeReaderTone,
} from '../../utils/fileVault.js';
import {
  INK_GROUP_LAYER_ID,
  buildPageLayerRows,
  createHistoryState,
  deletePageLayerRow,
  duplicateAnnotation,
  getAnnotationBounds,
  getNextPageTopZIndex,
  makeAnnotationId,
  moveAnnotationByDelta,
  moveOrCopyLayerToPage,
  normalizeAnnotationCoordinates,
  prepareClipboardObjectForPage,
  pushHistorySnapshot,
  redoHistory,
  reorderAnnotationLayer,
  reorderPageLayerRow,
  resolvePageAtViewportPoint,
  togglePageLayerRowProp,
  undoHistory,
  unifyDocumentAnnotations,
} from '../../utils/annotationEngine.js';
import {
  bindAnnotationsToPageIds,
  createInitialPageDescriptors,
  normalizeDescriptorsAfterCommit,
  rebuildPdfBytesFromDescriptors,
  syncAnnotationPageNumbers,
} from '../../utils/pageOrganizerEngine.js';
import { formatDisplayFilename, formatFileSize } from '../../utils/format.js';
import {
  BOTTOM_PAGE_PILL_IDLE_MS,
  PDF_ZOOM_MODES,
  PDF_ZOOM_MODE_EVENT,
  PDF_ZOOM_MODE_KEY,
  READER_SCROLL_SETTLE_MS,
  XODO_DOUBLE_TAP_ZOOM,
  XODO_TILE_IDLE_MS,
  ZOOM_BADGE_IDLE_MS,
  captureScrollPageAnchor,
  clampXodoCamera,
  clampXodoZoom,
  clampZoom,
  computeBottomPillOffsetPx,
  computeDoubleTapTargetZoom,
  computeFitWidthTarget,
  computeFocalScrollAfterZoom,
  computeVisiblePageWindow,
  computeXodoFocalCamera,
  loadPdfZoomMode,
  resolveReaderPageAtViewport,
  restoreScrollPageAnchor,
  shouldRelayoutForWidthChange,
} from '../../utils/readerViewportEngine.js';
import { createWakeLockController } from '../../utils/wakeLockEngine.js';
import { useI18n } from '../../utils/i18n.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';
import { triggerHaptic } from '../../utils/useIsInstalledApp.js';
import {
  isNativeAndroid,
  setSystemBarsVisible,
  closePdfNativeSession,
} from '../../utils/ahmedPaperNative.ts';
import {
  createPdfPageLruCache,
  createPrioritizedPdfRenderQueue,
} from '../../utils/pdfPageCache.js';
import ModuleErrorBoundary from '../ModuleErrorBoundary.jsx';
import ReaderPageCanvas from './ReaderPageCanvas.jsx';
import SelectionHighlightPill from './SelectionHighlightPill.jsx';
import VerticalFastScroller from './VerticalFastScroller.jsx';
import PageContextMenu from './PageContextMenu.jsx';
import {
  ReaderOutlineDrawer,
  PaperTonePopover,
} from './ReaderDrawers.jsx';
import { LaserOverlayCanvas, LASER_GLOW_COLORS } from './LaserOverlayCanvas.jsx';
import LayersBottomSheet from './LayersBottomSheet.jsx';

const EditToolDock = lazy(() => import('./EditToolDock.jsx'));
const SignatureVaultSheet = lazy(() => import('./SignatureVaultSheet.jsx'));
const ImageStampVaultSheet = lazy(() => import('./ImageStampVaultSheet.jsx'));
const ImageCropModal = lazy(() => import('./ImageCropModal.jsx'));
const PageOrganizerGrid = lazy(() => import('./PageOrganizerGrid.jsx'));
const DocxDocumentViewer = lazy(() =>
  import('./DocxDocumentViewer.jsx').then((m) => ({ default: m.DocxDocumentViewer }))
);
const PptxDocumentViewer = lazy(() =>
  import('./PptxDocumentViewer.jsx').then((m) => ({ default: m.PptxDocumentViewer }))
);

const READER_TONE_KEY = 'ap_v26_reader_tone';
const PALM_REJECTION_KEY = 'ap_palm_rejection_v3';
const EMPTY_ANNOTATIONS = [];

function loadSavedPalmRejection() {
  try {
    return localStorage.getItem(PALM_REJECTION_KEY) === '1';
  } catch {
    return false;
  }
}

function loadSavedTone() {
  try {
    return normalizeReaderTone(localStorage.getItem(READER_TONE_KEY));
  } catch {
    return 'original';
  }
}

function downloadPdfBytes(bytes, filename) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'document_annotated.pdf';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function makeInitialDocSnapshot(tab) {
  const initialCount = Math.max(1, Number(tab?.pageCount) || 1);
  const descriptors = createInitialPageDescriptors(initialCount);
  const rawAnns = unifyDocumentAnnotations(tab?.annotations, tab?.highlights);
  return {
    annotations: bindAnnotationsToPageIds(rawAnns, descriptors),
    bookmarks: normalizeBookmarkList(tab?.bookmarks, initialCount),
    pageDescriptors: descriptors,
    bytesSnapshot: tab?.bytes || null,
  };
}

function extractSnapshot(present) {
  if (present && !Array.isArray(present) && typeof present === 'object') {
    return {
      annotations: Array.isArray(present.annotations) ? present.annotations : [],
      bookmarks: normalizeBookmarkList(present.bookmarks),
      pageDescriptors: Array.isArray(present.pageDescriptors) ? present.pageDescriptors : [],
      bytesSnapshot: present.bytesSnapshot || null,
    };
  }
  return {
    annotations: Array.isArray(present) ? present : [],
    bookmarks: [],
    pageDescriptors: [],
    bytesSnapshot: null,
  };
}

export default function FocusPdfReader({
  tabs = [],
  activeTabId,
  resolvedTheme = 'dark',
  defaultReaderTheme = 'normal',
  defaultScrollMode = 'continuous',
  keepScreenAwake = false,
  customFonts = [],
  backHandlerRef,
  onSelectTab,
  onCloseTab,
  onExitReader,
  onPageChange,
  onToggleBookmark,
  onSetBookmarks,
  onSaveAnnotations,
  onSaveReaderOverrides,
  onUpdateVaultPdfBytes,
  onDownloadTab,
  onOpenTabInTool,
  onOpenCompareMode,
  onSaveQuickOpenToVault,
  onPromoteQuickOpenTab,
  onNotify,
}) {
  const { isRtl, t, lang } = useI18n();
  const activeTab = useMemo(
    () => tabs.find((tab) => tab.id === activeTabId) || tabs[0] || null,
    [tabs, activeTabId]
  );
  const { saveGeneratedOutput } = useSaveGeneratedDocument();
  const activeDocType = useMemo(
    () => activeTab?.docType || inferDocTypeFromName(activeTab?.name || ''),
    [activeTab?.docType, activeTab?.name]
  );
  const isOfficeDoc = activeDocType === 'docx' || activeDocType === 'pptx';

  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(activeTab?.pageCount || 0);
  const [currentPage, setCurrentPage] = useState(activeTab?.currentPage || 1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [passwordPrompt, setPasswordPrompt] = useState({
    required: false,
    error: '',
    submitting: false,
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [showPasswordInput, setShowPasswordInput] = useState(false);
  const [passwordReloadKey, setPasswordReloadKey] = useState(0);
  const tabPasswordRef = useRef({});
  const promotedQuickOpenRef = useRef(new Set());

  // Chrome & immersive reading state
  const [chromeVisible, setChromeVisible] = useState(true);
  const [systemBarsHidden, setSystemBarsHidden] = useState(false);
  const systemBarsHiddenRef = useRef(false);
  const stage2HideTimerRef = useRef(null);
  const [readerMode, setReaderMode] = useState('read'); // 'read' | 'edit'

  // V2.7/V2.9 Edit Studio state
  const [activeTool, setActiveTool] = useState('pen'); // 'select' | 'text' | 'shape' | 'image' | 'markup' | 'pen' | 'eraser' | 'note'
  const [penMode, setPenMode] = useState('pen'); // 'pen' | 'marker'
  const [markupStyle, setMarkupStyle] = useState('highlight'); // 'highlight' | 'underline' | 'strikethrough'
  const [activeColor, setActiveColor] = useState('#E11D48');
  const [strokeWidth, setStrokeWidth] = useState(0.004);
  const [opacity, setOpacity] = useState(0.95);
  const [textStyle, setTextStyle] = useState({
    fontFamily: 'Cairo',
    fontSize: 18,
    bold: false,
    italic: false,
    underline: false,
    align: isRtl ? 'right' : 'left',
    color: '#111827',
    backgroundColor: 'transparent',
    borderEnabled: false,
    opacity: 1,
  });
  const [shapeStyle, setShapeStyle] = useState({
    shapeKind: 'arrow',
    strokeColor: '#E52521',
    fillColor: 'transparent',
    strokeWidth: 3,
    strokeStyle: 'solid',
    cornerRadius: 8,
    opacity: 1,
  });
  const [angleSnap, setAngleSnap] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [palmRejectionEnabled, setPalmRejectionEnabled] = useState(loadSavedPalmRejection);
  const [laserActive, setLaserActive] = useState(false);
  const [laserColor, setLaserColor] = useState('#E11D48');
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [renderEpoch, setRenderEpoch] = useState(0);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState(null);
  const [layersSheetOpen, setLayersSheetOpen] = useState(false);
  const [signatureSheetOpen, setSignatureSheetOpen] = useState(false);
  const [stampsSheetOpen, setStampsSheetOpen] = useState(false);
  const [cropTargetId, setCropTargetId] = useState(null);
  const [clipboardItem, setClipboardItem] = useState(null);
  const [saveStatus, setSaveStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [isExporting, setIsExporting] = useState(false);

  // V2.8 Unified 10-step ring-buffer Undo/Redo history per document (annotations + bookmarks)
  const [historyByDoc, setHistoryByDoc] = useState({});
  const historyByDocRef = useRef({});
  const autoSaveCtrlRef = useRef(null);
  const recoveredDraftDocsRef = useRef(new Set());
  const pageDimsRef = useRef(new Map());
  const handleToggleModeRef = useRef(null);

  // V2.8/V3.0 Visual, Hybrid 60fps Pinch-to-Zoom, Auto-Crop & Layout controls
  const [paperTone, setPaperTone] = useState(() =>
    normalizeReaderTone(activeTab?.readerThemeOverride || defaultReaderTheme || loadSavedTone())
  );
  const [autoCropMargins, setAutoCropMargins] = useState(() =>
    Boolean(activeTab?.autoCropMargins)
  );
  const [zoomMode, setZoomMode] = useState(loadPdfZoomMode);
  const isXodoSmooth = zoomMode === PDF_ZOOM_MODES.XODO_SMOOTH;
  const isXodoSmoothRef = useRef(isXodoSmooth);
  isXodoSmoothRef.current = isXodoSmooth;

  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const zoomBadgeRef = useRef(null);
  const zoomBadgeTimerRef = useRef(null);
  const wheelCommitTimerRef = useRef(null);
  const pinchCommitTimerRef = useRef(null);
  const wheelGestureRef = useRef(null);
  const pinchGestureRef = useRef(null);
  const pendingScrollCommitRef = useRef(null);
  const activeRenderCancelFnsRef = useRef(new Set());
  const isLaserModeRef = useRef(false);
  const lastPinchEndTimeRef = useRef(0);
  const lastTapRef = useRef(null);
  const suppressNextClickRef = useRef(false);
  const rafTransformRef = useRef(null);

  // Xodo Smooth GPU Camera & Progressive Crisp Tile State
  const [tileRenderSpec, setTileRenderSpec] = useState(null);
  const xodoCamRef = useRef({ scale: 1, panX: 0, panY: 0, vx: 0, vy: 0 });
  const xodoAnimRafRef = useRef(null);
  const xodoDomRafRef = useRef(null);
  const xodoDomPendingOptsRef = useRef({ showBadge: false, updateChrome: true, notifyScrubber: true });
  const xodoMomentumActiveRef = useRef(false);
  const xodoTileIdleTimerRef = useRef(null);
  const xodoTileEpochRef = useRef(0);
  const activeTileCancelFnsRef = useRef(new Set());
  const fastScrollerSyncRef = useRef(null);
  const xodoLastPageSyncTimeRef = useRef(0);
  const xodoLastPanYForChromeRef = useRef(0);
  const xodoTouchPanRef = useRef(null);
  const xodoTouchMovedRef = useRef(false);
  const readerRootRef = useRef(null);
  const isEditModeRef = useRef(false);
  isEditModeRef.current = readerMode === 'edit';

  const [rotation, setRotation] = useState(0);
  const [screenOrientationMode, setScreenOrientationMode] = useState('auto');
  const [viewMode, setViewMode] = useState(() =>
    defaultScrollMode === 'single' ? 'single' : 'continuous'
  ); // 'continuous' | 'single'
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const pageCountRef = useRef(pageCount);
  pageCountRef.current = pageCount;
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1024
  );

  // Panels & popovers
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState('outline');
  const [toneOpen, setToneOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [tabDropdownOpen, setTabDropdownOpen] = useState(false);
  const [redoPopoverOpen, setRedoPopoverOpen] = useState(false);
  const [modePillLabel, setModePillLabel] = useState(null);
  const [organizerOpen, setOrganizerOpen] = useState(false);
  const [fileInfoOpen, setFileInfoOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [pageContextMenu, setPageContextMenu] = useState(null);
  const [pendingInsertPoint, setPendingInsertPoint] = useState(null);
  const [autoEditTextId, setAutoEditTextId] = useState(null);
  const [flattenConfirmState, setFlattenConfirmState] = useState(null); // { mode: 'single', item } | { mode: 'all' } | null
  const [isFlattening, setIsFlattening] = useState(false);

  const undoLongPressTimerRef = useRef(null);
  const undoLongPressedRef = useRef(false);
  const bookmarkLongPressTimerRef = useRef(null);
  const bookmarkLongPressedRef = useRef(false);
  const modePillTimerRef = useRef(null);

  // In-document search
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [searchingText, setSearchingText] = useState(false);
  const pageTextCacheRef = useRef(new Map());

  // Instant text highlight/markup pill state
  const [selectionState, setSelectionState] = useState(null);

  const [defaultPageMetrics, setDefaultPageMetrics] = useState({ aspectRatio: 1.414, baseWidth: 595 });
  const [bottomBarHeight, setBottomBarHeight] = useState(64);

  // Lazy rendering & scroll tracking refs
  const scrollContainerRef = useRef(null);
  const pagesSizerRef = useRef(null);
  const pagesWrapperRef = useRef(null);
  const pageRefsMap = useRef(new Map());
  const lastScrollTopRef = useRef(0);
  const scrollMetricsRef = useRef({ scrollTop: 0, direction: 'down' });
  const [scrollDirection, setScrollDirection] = useState('down');
  const [baseStageSize, setBaseStageSize] = useState({ width: 0, height: 0 });
  const currentPageRef = useRef(currentPage);
  const chromeVisibleRef = useRef(chromeVisible);
  const selectionStateRef = useRef(selectionState);
  const lastViewportWidthRef = useRef(viewportWidth);
  const searchInputRef = useRef(null);
  const clickToggleTimerRef = useRef(null);
  const lastDoubleTapTimeRef = useRef(0);
  const scrollRafRef = useRef(null);
  const scrollSettleTimerRef = useRef(null);
  const bottomDockRef = useRef(null);
  const bottomPillRef = useRef(null);
  const bottomPillTextRef = useRef(null);
  const bottomPillTimerRef = useRef(null);
  const bottomPillVisibleRef = useRef(false);
  const isScrubbingRef = useRef(false);
  const [visiblePages, setVisiblePages] = useState(() => new Set([1, 2, 3]));
  // Lock initial top safe-area inset once on mount so hiding Android status bar NEVER jumps top header into camera cutout
  const [lockedTopInsetPx] = useState(() => {
    let measured = 0;
    if (typeof document !== 'undefined' && document.body) {
      try {
        const probe = document.createElement('div');
        probe.style.position = 'fixed';
        probe.style.top = '0';
        probe.style.visibility = 'hidden';
        probe.style.pointerEvents = 'none';
        probe.style.paddingTop = 'env(safe-area-inset-top, 0px)';
        document.body.appendChild(probe);
        measured = Math.round(parseFloat(window.getComputedStyle(probe).paddingTop) || 0);
        document.body.removeChild(probe);
      } catch {
        measured = 0;
      }
    }
    return isNativeAndroid() ? Math.max(measured, 28) : measured;
  });
  const pdfPageCacheRef = useRef(null);
  if (!pdfPageCacheRef.current) {
    pdfPageCacheRef.current = createPdfPageLruCache({ maxFullPages: 30, maxPreviews: 160 });
  }
  const pdfRenderQueueRef = useRef(null);
  if (!pdfRenderQueueRef.current) {
    pdfRenderQueueRef.current = createPrioritizedPdfRenderQueue({
      maxConcurrency: 2,
      maxKeepDistance: 5,
    });
  }

  // Measure unscaled 1.0x pagesWrapperRef dimensions for pure GPU-transform sizer container
  useEffect(() => {
    const wrapper = pagesWrapperRef.current;
    if (!wrapper || typeof ResizeObserver !== 'function') return undefined;
    const measure = () => {
      const w = wrapper.offsetWidth || 0;
      const h = wrapper.offsetHeight || 0;
      if (w > 0 && h > 0) {
        setBaseStageSize((prev) =>
          Math.abs(prev.width - w) > 1 || Math.abs(prev.height - h) > 1 ? { width: w, height: h } : prev
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrapper);
    return () => ro.disconnect();
  }, [pdfDoc, pageCount, viewMode, viewportWidth, isOfficeDoc]);

  // Keep refs synced with committed zoom, current page, chrome visibility, selection, and laser mode
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    currentPageRef.current = currentPage;
    pdfRenderQueueRef.current?.setAnchorPage(currentPage);
  }, [currentPage]);

  // Release native Android C++ PdfRenderer session & queued page renders when switching docs or closing reader
  useEffect(() => {
    const docId = activeTab?.id || '';
    return () => {
      pdfRenderQueueRef.current?.cancelAll();
      if (docId) {
        pdfPageCacheRef.current?.clearDoc(`${docId}::`);
      }
      closePdfNativeSession().catch(() => {});
    };
  }, [activeTab?.id]);

  useEffect(() => {
    return () => {
      pdfRenderQueueRef.current?.cancelAll();
      pdfPageCacheRef.current?.clearAll();
      closePdfNativeSession().catch(() => {});
    };
  }, []);

  chromeVisibleRef.current = chromeVisible;
  selectionStateRef.current = selectionState;

  isLaserModeRef.current =
    (readerMode !== 'edit' && laserActive) || (readerMode === 'edit' && activeTool === 'laser');

  const stopLaserBarEvent = useCallback((e) => {
    e.stopPropagation();
  }, []);

  const enterLaserMode = useCallback((targetMode = 'read') => {
    setToneOpen(false);
    setMoreMenuOpen(false);
    setTabDropdownOpen(false);
    setRedoPopoverOpen(false);
    setSelectionState(null);
    if (targetMode === 'edit') {
      setActiveTool('laser');
    } else {
      setLaserActive(true);
    }
  }, []);

  const exitLaserMode = useCallback(() => {
    setLaserActive(false);
    setActiveTool((prev) => (prev === 'laser' ? 'pen' : prev));
    setChromeVisible(true);
  }, []);

  // Sync per-document reading theme & auto-crop overrides when switching tabs or Settings defaults
  useEffect(() => {
    setPaperTone(normalizeReaderTone(activeTab?.readerThemeOverride || defaultReaderTheme));
    setAutoCropMargins(Boolean(activeTab?.autoCropMargins));
  }, [activeTab?.id, activeTab?.readerThemeOverride, activeTab?.autoCropMargins, defaultReaderTheme]);

  useEffect(() => {
    setViewMode(defaultScrollMode === 'single' ? 'single' : 'continuous');
  }, [defaultScrollMode]);

  // Screen Wake Lock while reader is mounted and enabled in Settings (auto re-acquires on visibilitychange)
  useEffect(() => {
    if (!keepScreenAwake) return undefined;
    const ctrl = createWakeLockController({ enabled: true });
    ctrl.acquire();
    return () => {
      ctrl.dispose();
    };
  }, [keepScreenAwake]);

  const chromeModalOpenRef = useRef(false);
  chromeModalOpenRef.current =
    searchOpen || toneOpen || drawerOpen || moreMenuOpen || tabDropdownOpen || redoPopoverOpen;

  // Listen for live PDF Zoom Mode preference changes from Settings
  useEffect(() => {
    const onCustomMode = (e) => {
      const next = e?.detail?.mode;
      if (next) {
        setZoomMode(next);
      } else {
        setZoomMode(loadPdfZoomMode());
      }
    };
    const onStorageMode = (e) => {
      if (e.key === PDF_ZOOM_MODE_KEY) {
        setZoomMode(loadPdfZoomMode());
      }
    };
    window.addEventListener(PDF_ZOOM_MODE_EVENT, onCustomMode);
    window.addEventListener('storage', onStorageMode);
    return () => {
      window.removeEventListener(PDF_ZOOM_MODE_EVENT, onCustomMode);
      window.removeEventListener('storage', onStorageMode);
    };
  }, []);

  // Fallback atomic scroll restoration when zoom changes via keyboard/external state
  useLayoutEffect(() => {
    const pending = pendingScrollCommitRef.current;
    const container = scrollContainerRef.current;
    const wrapper = pagesWrapperRef.current;
    const sizer = pagesSizerRef.current;
    if (wrapper) {
      wrapper.style.transformOrigin = '0 0';
      wrapper.style.transform = `translate3d(0px, 0px, 0) scale(${zoom})`;
    }
    if (pending && container) {
      pendingScrollCommitRef.current = null;
      let targetScrollLeft = pending.targetScrollLeft;
      let targetScrollTop = pending.targetScrollTop;

      if ((sizer || wrapper) && pending.anchorPageNum != null && pending.pageU != null && pending.pageV != null) {
        const pageEl =
          pageRefsMap.current.get(pending.anchorPageNum) ||
          container.querySelector(`[data-page-number="${pending.anchorPageNum}"]`);
        if (pageEl) {
          const originRect = (sizer || wrapper).getBoundingClientRect();
          const pageRect = pageEl.getBoundingClientRect();
          if (pageRect.width > 0 && pageRect.height > 0) {
            const pageLeftInScroll = pageRect.left - originRect.left;
            const pageTopInScroll = pageRect.top - originRect.top;
            const newContentX = pageLeftInScroll + pending.pageU * pageRect.width;
            const newContentY = pageTopInScroll + pending.pageV * pageRect.height;
            targetScrollLeft = Math.max(0, Math.round(newContentX - pending.focalX - (pending.panDx || 0)));
            targetScrollTop = Math.max(0, Math.round(newContentY - pending.focalY - (pending.panDy || 0)));
          }
        }
      }

      lastScrollTopRef.current = targetScrollTop;
      container.scrollLeft = targetScrollLeft;
      container.scrollTop = targetScrollTop;
    }
  }, [zoom]);

  // Hide native document scrollbars & guard SW auto-reload while Focus Reader is open
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.documentElement.classList.add('reader-mode-active');
    document.body.classList.add('reader-mode-active');
    if (typeof window !== 'undefined') {
      window.__apDocumentOpen = true;
    }
    return () => {
      document.documentElement.classList.remove('reader-mode-active');
      document.body.classList.remove('reader-mode-active');
      if (typeof window !== 'undefined') {
        window.__apDocumentOpen = false;
      }
    };
  }, []);

  // Re-render visible canvases cleanly when tab/app resumes from mobile backgrounding
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    let wasHidden = false;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        wasHidden = true;
      } else if (document.visibilityState === 'visible' && wasHidden) {
        wasHidden = false;
        setRenderEpoch((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const handleTogglePalmRejection = useCallback(() => {
    setPalmRejectionEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PALM_REJECTION_KEY, next ? '1' : '0');
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }, []);

  // Cleanup timers & RAF on unmount
  useEffect(
    () => () => {
      if (zoomBadgeTimerRef.current) window.clearTimeout(zoomBadgeTimerRef.current);
      if (wheelCommitTimerRef.current) window.clearTimeout(wheelCommitTimerRef.current);
      if (pinchCommitTimerRef.current) window.clearTimeout(pinchCommitTimerRef.current);
      if (clickToggleTimerRef.current) window.clearTimeout(clickToggleTimerRef.current);
      if (undoLongPressTimerRef.current) window.clearTimeout(undoLongPressTimerRef.current);
      if (bookmarkLongPressTimerRef.current) window.clearTimeout(bookmarkLongPressTimerRef.current);
      if (modePillTimerRef.current) window.clearTimeout(modePillTimerRef.current);
      if (rafTransformRef.current) window.cancelAnimationFrame(rafTransformRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
      if (scrollSettleTimerRef.current) window.clearTimeout(scrollSettleTimerRef.current);
      if (bottomPillTimerRef.current) window.clearTimeout(bottomPillTimerRef.current);
      if (xodoAnimRafRef.current) window.cancelAnimationFrame(xodoAnimRafRef.current);
      if (xodoDomRafRef.current) window.cancelAnimationFrame(xodoDomRafRef.current);
      if (xodoTileIdleTimerRef.current) window.clearTimeout(xodoTileIdleTimerRef.current);
    },
    []
  );

  // Direct DOM update for Xodo-style bottom floating page pill (2000ms auto-hide, zero React re-renders during scroll)
  const hideBottomPagePill = useCallback(() => {
    if (bottomPillTimerRef.current) {
      window.clearTimeout(bottomPillTimerRef.current);
      bottomPillTimerRef.current = null;
    }
    bottomPillVisibleRef.current = false;
    const pill = bottomPillRef.current;
    if (pill) {
      pill.dataset.visible = 'false';
      pill.style.opacity = '0';
      pill.style.pointerEvents = 'none';
      const inner = pill.firstElementChild;
      if (inner) {
        inner.style.transform = 'scale(0.95)';
      }
    }
  }, []);

  const showBottomPagePill = useCallback((pageVal, totalVal) => {
    if (isScrubbingRef.current || isLaserModeRef.current) return;
    const total = Math.max(1, Number(totalVal ?? pageCountRef.current) || 1);
    const page = clampPageNumber(pageVal ?? currentPageRef.current ?? 1, total);
    const pill = bottomPillRef.current;
    const textEl = bottomPillTextRef.current;
    if (textEl) {
      textEl.textContent = `${page} / ${total}`;
    }
    if (pill) {
      pill.dataset.visible = 'true';
      pill.style.opacity = '1';
      pill.style.pointerEvents = 'auto';
      const inner = pill.firstElementChild;
      if (inner) {
        inner.style.transform = 'scale(1)';
      }
    }
    bottomPillVisibleRef.current = true;
    if (bottomPillTimerRef.current) window.clearTimeout(bottomPillTimerRef.current);
    bottomPillTimerRef.current = window.setTimeout(() => {
      bottomPillTimerRef.current = null;
      bottomPillVisibleRef.current = false;
      const el = bottomPillRef.current;
      if (el) {
        el.dataset.visible = 'false';
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        const inner = el.firstElementChild;
        if (inner) {
          inner.style.transform = 'scale(0.95)';
        }
      }
    }, BOTTOM_PAGE_PILL_IDLE_MS);
  }, []);

  // Direct DOM update for zoom percentage badge (ZERO React re-renders during active pinch/wheel)
  const showTransientZoomBadge = useCallback((scaleVal) => {
    const el = zoomBadgeRef.current;
    const clamped = clampZoom(scaleVal);
    if (el) {
      el.textContent = `${Math.round(clamped * 100)}%`;
      el.dataset.visible = 'true';
      el.style.opacity = '1';
    }
    if (zoomBadgeTimerRef.current) window.clearTimeout(zoomBadgeTimerRef.current);
    zoomBadgeTimerRef.current = window.setTimeout(() => {
      const target = zoomBadgeRef.current;
      if (target) {
        target.dataset.visible = 'false';
        target.style.opacity = '0';
      }
    }, ZOOM_BADGE_IDLE_MS);
  }, []);

  const registerRenderCancel = useCallback((cancelFn) => {
    activeRenderCancelFnsRef.current.add(cancelFn);
    return () => {
      activeRenderCancelFnsRef.current.delete(cancelFn);
    };
  }, []);

  const cancelInFlightPageRenders = useCallback(() => {
    activeRenderCancelFnsRef.current.forEach((cancelFn) => {
      try {
        cancelFn();
      } catch {
        // ignore
      }
    });
  }, []);

  const registerTileCancel = useCallback((cancelFn) => {
    activeTileCancelFnsRef.current.add(cancelFn);
    return () => {
      activeTileCancelFnsRef.current.delete(cancelFn);
    };
  }, []);

  const cancelXodoTileRenders = useCallback(() => {
    if (xodoTileIdleTimerRef.current) {
      window.clearTimeout(xodoTileIdleTimerRef.current);
      xodoTileIdleTimerRef.current = null;
    }
    activeTileCancelFnsRef.current.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  }, []);

  const stopXodoAnimations = useCallback(() => {
    if (xodoAnimRafRef.current) {
      window.cancelAnimationFrame(xodoAnimRafRef.current);
      xodoAnimRafRef.current = null;
    }
    xodoMomentumActiveRef.current = false;
  }, []);

  const getXodoBoundsInputs = useCallback(() => {
    const container = scrollContainerRef.current;
    const wrapper = pagesWrapperRef.current;
    const viewportW = Math.max(1, container?.clientWidth || 1);
    const viewportH = Math.max(1, container?.clientHeight || 1);
    const contentW = Math.max(viewportW, wrapper?.offsetWidth || viewportW);
    const contentH = Math.max(viewportH, wrapper?.offsetHeight || viewportH);
    return {
      viewportWidth: viewportW,
      viewportHeight: viewportH,
      contentWidth: contentW,
      contentHeight: contentH,
    };
  }, []);

  const syncXodoPageAndVisibility = useCallback(() => {
    if (!isXodoSmoothRef.current || viewModeRef.current !== 'continuous') return;
    const container = scrollContainerRef.current;
    if (!container || pageRefsMap.current.size === 0) return;
    const vh = Math.max(1, container.clientHeight || 1);
    const centerY = vh / 2;
    const { scale, panY } = xodoCamRef.current;
    const total = Math.max(1, pageCountRef.current || 1);

    let bestPage = currentPageRef.current || 1;
    let maxRatio = -1;
    let centerPage = null;
    const nextVisible = new Set();

    pageRefsMap.current.forEach((el, pNum) => {
      if (!el) return;
      const screenTop = panY + el.offsetTop * scale;
      const screenBottom = panY + (el.offsetTop + el.offsetHeight) * scale;
      const screenHeight = Math.max(1, el.offsetHeight * scale);

      if (screenBottom >= -420 && screenTop <= vh + 420) {
        nextVisible.add(pNum);
        if (pNum > 1) nextVisible.add(pNum - 1);
        if (pNum < total) nextVisible.add(pNum + 1);
      }

      if (screenTop <= centerY && screenBottom >= centerY) {
        centerPage = pNum;
      }
      const visTop = Math.max(0, screenTop);
      const visBot = Math.min(vh, screenBottom);
      const ratio = Math.max(0, visBot - visTop) / screenHeight;
      if (ratio > maxRatio) {
        maxRatio = ratio;
        bestPage = pNum;
      }
    });

    const resolvedPage = centerPage || bestPage;
    if (resolvedPage && resolvedPage !== currentPageRef.current) {
      setCurrentPage(resolvedPage);
    }
    if (nextVisible.size > 0) {
      setVisiblePages((prev) => {
        if (prev.size === nextVisible.size) {
          let identical = true;
          for (const p of nextVisible) {
            if (!prev.has(p)) {
              identical = false;
              break;
            }
          }
          if (identical) return prev;
        }
        return nextVisible;
      });
    }
  }, []);

  const writeXodoTransformNow = useCallback(
    ({ showBadge = false, updateChrome = true, notifyScrubber = true } = {}) => {
      const wrapper = pagesWrapperRef.current;
      const cam = xodoCamRef.current;
      if (wrapper) {
        wrapper.style.willChange = 'transform';
        wrapper.style.transformOrigin = '0 0';
        wrapper.style.transform = `translate3d(${cam.panX.toFixed(2)}px, ${cam.panY.toFixed(2)}px, 0) scale(${cam.scale.toFixed(5)})`;
      }
      zoomRef.current = cam.scale;
      if (readerRootRef.current) {
        readerRootRef.current.setAttribute('data-zoom-percent', String(Math.round(cam.scale * 100)));
      }
      if (cam.scale <= 1.05) {
        cancelXodoTileRenders();
        setTileRenderSpec((prev) => (prev ? null : prev));
      }
      if (showBadge) {
        showTransientZoomBadge(cam.scale);
      }
      if (updateChrome && !isEditModeRef.current && !isLaserModeRef.current) {
        const scrollY = Math.max(0, -cam.panY);
        const delta = scrollY - xodoLastPanYForChromeRef.current;
        if (scrollY <= 24) {
          setChromeVisible((prev) => (prev ? prev : true));
        } else if (delta > 18 && !chromeModalOpenRef.current) {
          setChromeVisible((prev) => (prev ? false : prev));
          setSelectionState((prev) => (prev ? null : prev));
        }
        xodoLastPanYForChromeRef.current = scrollY;
      }
      if (notifyScrubber && !isLaserModeRef.current) {
        fastScrollerSyncRef.current?.({ reveal: notifyScrubber !== 'silent' });
      }
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - xodoLastPageSyncTimeRef.current >= 80) {
        xodoLastPageSyncTimeRef.current = now;
        syncXodoPageAndVisibility();
      }
    },
    [cancelXodoTileRenders, showTransientZoomBadge, syncXodoPageAndVisibility]
  );

  const scheduleXodoDomSync = useCallback(
    (opts = {}) => {
      const prev = xodoDomPendingOptsRef.current;
      xodoDomPendingOptsRef.current = {
        showBadge: Boolean(prev.showBadge || opts.showBadge),
        updateChrome: opts.updateChrome === undefined ? prev.updateChrome : Boolean(opts.updateChrome),
        notifyScrubber: opts.notifyScrubber === undefined ? prev.notifyScrubber : Boolean(opts.notifyScrubber),
      };
      if (xodoDomRafRef.current) return;
      xodoDomRafRef.current = window.requestAnimationFrame(() => {
        xodoDomRafRef.current = null;
        const merged = xodoDomPendingOptsRef.current;
        xodoDomPendingOptsRef.current = { showBadge: false, updateChrome: true, notifyScrubber: true };
        writeXodoTransformNow(merged);
      });
    },
    [writeXodoTransformNow]
  );

  const scheduleXodoTileRender = useCallback((delayMs = XODO_TILE_IDLE_MS) => {
    if (!isXodoSmoothRef.current) return;
    if (xodoTileIdleTimerRef.current) {
      window.clearTimeout(xodoTileIdleTimerRef.current);
      xodoTileIdleTimerRef.current = null;
    }
    if (xodoCamRef.current.scale <= 1.05) {
      cancelXodoTileRenders();
      setTileRenderSpec((prev) => (prev ? null : prev));
      return;
    }
    xodoTileIdleTimerRef.current = window.setTimeout(() => {
      xodoTileIdleTimerRef.current = null;
      if (!isXodoSmoothRef.current || xodoMomentumActiveRef.current) return;
      if (xodoCamRef.current.scale <= 1.05) {
        cancelXodoTileRenders();
        setTileRenderSpec((prev) => (prev ? null : prev));
        return;
      }
      const container = scrollContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      xodoTileEpochRef.current += 1;
      setTileRenderSpec({
        epoch: xodoTileEpochRef.current,
        scale: xodoCamRef.current.scale,
        viewportRect: {
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        },
      });
    }, delayMs);
  }, [cancelXodoTileRenders]);

  const startXodoMomentum = useCallback(
    (initialVx, initialVy) => {
      stopXodoAnimations();
      let vx = Number.isFinite(initialVx) ? initialVx : 0;
      let vy = Number.isFinite(initialVy) ? initialVy : 0;
      if (Math.hypot(vx, vy) < 45) {
        syncXodoPageAndVisibility();
        scheduleXodoTileRender(XODO_TILE_IDLE_MS);
        return;
      }
      xodoMomentumActiveRef.current = true;
      let lastTs = performance.now();

      const step = (now) => {
        if (!xodoMomentumActiveRef.current || !isXodoSmoothRef.current) {
          xodoAnimRafRef.current = null;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;

        const cam = xodoCamRef.current;
        const prevPanX = cam.panX;
        const prevPanY = cam.panY;
        const next = clampXodoCamera({
          scale: cam.scale,
          panX: prevPanX + vx * dt,
          panY: prevPanY + vy * dt,
          ...getXodoBoundsInputs(),
        });

        const decay = Math.exp(-5.5 * dt);
        vx *= decay;
        vy *= decay;
        if (Math.abs(next.panX - prevPanX) < 0.05) vx = 0;
        if (Math.abs(next.panY - prevPanY) < 0.05) vy = 0;

        xodoCamRef.current = {
          scale: next.scale,
          panX: next.panX,
          panY: next.panY,
          vx,
          vy,
        };
        writeXodoTransformNow({ showBadge: false, updateChrome: true, notifyScrubber: true });

        if (Math.hypot(vx, vy) < 18) {
          xodoMomentumActiveRef.current = false;
          xodoAnimRafRef.current = null;
          syncXodoPageAndVisibility();
          scheduleXodoTileRender(60);
          return;
        }
        xodoAnimRafRef.current = window.requestAnimationFrame(step);
      };

      xodoAnimRafRef.current = window.requestAnimationFrame(step);
    },
    [stopXodoAnimations, getXodoBoundsInputs, writeXodoTransformNow, syncXodoPageAndVisibility, scheduleXodoTileRender]
  );

  const animateXodoCameraTo = useCallback(
    ({ targetScale, focalClientX, focalClientY, durationMs = 240, showBadge = true }) => {
      cancelXodoTileRenders();
      stopXodoAnimations();
      const container = scrollContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const focalLocalX = Number.isFinite(focalClientX)
        ? focalClientX - rect.left
        : rect.width / 2;
      const focalLocalY = Number.isFinite(focalClientY)
        ? focalClientY - rect.top
        : rect.height / 2;

      const startCam = { ...xodoCamRef.current };
      const goalScale = clampXodoZoom(targetScale);
      if (Math.abs(goalScale - startCam.scale) < 0.002) {
        if (showBadge) showTransientZoomBadge(goalScale);
        return;
      }

      const startTs = performance.now();
      const dur = Math.max(80, durationMs);

      const frame = (now) => {
        if (!isXodoSmoothRef.current) {
          xodoAnimRafRef.current = null;
          return;
        }
        const rawT = Math.min(1, Math.max(0, (now - startTs) / dur));
        const eased = 1 - Math.pow(1 - rawT, 3);
        const stepScale = startCam.scale + (goalScale - startCam.scale) * eased;
        const stepCam = computeXodoFocalCamera({
          scale: startCam.scale,
          panX: startCam.panX,
          panY: startCam.panY,
          nextScale: stepScale,
          focalLocalX,
          focalLocalY,
          ...getXodoBoundsInputs(),
        });

        xodoCamRef.current = {
          scale: stepCam.scale,
          panX: stepCam.panX,
          panY: stepCam.panY,
          vx: 0,
          vy: 0,
        };
        writeXodoTransformNow({ showBadge, updateChrome: false, notifyScrubber: 'silent' });

        if (rawT < 1) {
          xodoAnimRafRef.current = window.requestAnimationFrame(frame);
        } else {
          xodoAnimRafRef.current = null;
          syncXodoPageAndVisibility();
          scheduleXodoTileRender(60);
        }
      };

      xodoAnimRafRef.current = window.requestAnimationFrame(frame);
    },
    [
      cancelXodoTileRenders,
      stopXodoAnimations,
      getXodoBoundsInputs,
      showTransientZoomBadge,
      writeXodoTransformNow,
      syncXodoPageAndVisibility,
      scheduleXodoTileRender,
    ]
  );

  // Reset zoom state cleanly when switching tabs/viewMode
  useEffect(() => {
    cancelXodoTileRenders();
    stopXodoAnimations();
    setTileRenderSpec(null);
    xodoCamRef.current = { scale: 1, panX: 0, panY: 0, vx: 0, vy: 0 };
    xodoLastPanYForChromeRef.current = 0;
    zoomRef.current = 1;
    setZoom(1);

    const wrapper = pagesWrapperRef.current;
    const container = scrollContainerRef.current;
    if (wrapper) {
      wrapper.style.transform = '';
      wrapper.style.willChange = '';
    }
    if (container) {
      container.scrollLeft = 0;
      container.scrollTop = 0;
    }
    if (readerRootRef.current) {
      readerRootRef.current.setAttribute('data-zoom-percent', '100');
    }
  }, [zoomMode, activeTab?.id, viewMode, cancelXodoTileRenders, stopXodoAnimations]);

  const handleLaserExternalPan = useCallback((dx, dy) => {
    const container = scrollContainerRef.current;
    if (!container) return false;
    container.scrollLeft += dx;
    container.scrollTop += dy;
    return true;
  }, []);

  const getXodoVirtualScrollMetrics = useCallback(() => {
    const container = scrollContainerRef.current;
    return {
      scrollTop: container?.scrollTop || 0,
      scrollHeight: container?.scrollHeight || 1,
      clientHeight: container?.clientHeight || 1,
      scale: zoomRef.current,
      panY: -(container?.scrollTop || 0),
    };
  }, []);

  const handleXodoVirtualScrollTo = useCallback((targetScrollTop) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollTop = Math.max(0, Number(targetScrollTop) || 0);
  }, []);

  const handleXodoVirtualScrubEnd = useCallback(() => {}, []);

  const captureAnchorForPoint = useCallback((focalClientX, focalClientY) => {
    const container = scrollContainerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const cx = Number.isFinite(focalClientX) ? focalClientX : rect.left + rect.width / 2;
    const cy = Number.isFinite(focalClientY) ? focalClientY : rect.top + rect.height / 2;
    const focalX = cx - rect.left;
    const focalY = cy - rect.top;
    const startScrollLeft = container.scrollLeft;
    const startScrollTop = container.scrollTop;
    const contentX = startScrollLeft + focalX;
    const contentY = startScrollTop + focalY;

    // Resolve exact page under focal screen Y using DOM bounding rects (immune to offsetParent/gap drift)
    const bestPageNum =
      resolvePageAtViewportPoint(cy, container) || Math.max(1, Number(currentPageRef.current) || 1);
    const pageEl =
      pageRefsMap.current.get(bestPageNum) ||
      container.querySelector(`[data-page-number="${bestPageNum}"]`);
    const pageRect = pageEl?.getBoundingClientRect?.() || null;

    const pageU =
      pageRect && pageRect.width > 0 ? (cx - pageRect.left) / pageRect.width : null;
    const pageV =
      pageRect && pageRect.height > 0 ? (cy - pageRect.top) / pageRect.height : null;

    return {
      containerLeft: rect.left,
      containerTop: rect.top,
      focalX,
      focalY,
      startScrollLeft,
      startScrollTop,
      contentX,
      contentY,
      anchorPageNum: pageRect ? bestPageNum : null,
      pageU,
      pageV,
    };
  }, []);

  // Apply smooth 60fps pure GPU CSS transform (`scale` is absolute scale on permanently 1.0x pagesWrapperRef)
  const applyLiveGpuTransform = useCallback((tx, ty, absScale) => {
    if (rafTransformRef.current) window.cancelAnimationFrame(rafTransformRef.current);
    rafTransformRef.current = window.requestAnimationFrame(() => {
      rafTransformRef.current = null;
      const wrapper = pagesWrapperRef.current;
      if (!wrapper) return;
      wrapper.style.willChange = 'transform';
      wrapper.style.transformOrigin = '0 0';
      wrapper.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${absScale.toFixed(5)})`;
    });
  }, []);

  const commitZoomAroundPoint = useCallback(
    (
      targetScale,
      focalClientX,
      focalClientY,
      extraPanX = 0,
      extraPanY = 0,
      preCapturedAnchor = null,
      { showBadge = true } = {}
    ) => {
      if (rafTransformRef.current) {
        window.cancelAnimationFrame(rafTransformRef.current);
        rafTransformRef.current = null;
      }
      const nextScale = clampZoom(targetScale);
      const prevScale = zoomRef.current;
      const container = scrollContainerRef.current;
      const wrapper = pagesWrapperRef.current;
      const sizer = pagesSizerRef.current;

      if (showBadge) {
        showTransientZoomBadge(nextScale);
      }

      if (Math.abs(nextScale - prevScale) < 0.002) {
        if (wrapper) {
          wrapper.style.transformOrigin = '0 0';
          wrapper.style.transform = `translate3d(0px, 0px, 0) scale(${nextScale})`;
        }
        return;
      }

      const anchor = container
        ? preCapturedAnchor || captureAnchorForPoint(focalClientX, focalClientY)
        : null;
      const rect = container ? container.getBoundingClientRect() : null;
      const cx = rect && Number.isFinite(focalClientX) ? focalClientX : rect ? rect.left + rect.width / 2 : 0;
      const cy = rect && Number.isFinite(focalClientY) ? focalClientY : rect ? rect.top + rect.height / 2 : 0;

      const fallback = container && rect
        ? computeFocalScrollAfterZoom({
            prevScale,
            nextScale,
            focalClientX: cx,
            focalClientY: cy,
            containerLeft: anchor ? anchor.containerLeft : rect.left,
            containerTop: anchor ? anchor.containerTop : rect.top,
            scrollLeft: anchor ? anchor.startScrollLeft : container.scrollLeft,
            scrollTop: anchor ? anchor.startScrollTop : container.scrollTop,
            extraPanX,
            extraPanY,
          })
        : { scrollLeft: 0, scrollTop: 0 };

      // Pure GPU commit: update sizer + scale(nextScale) + scrollLeft/scrollTop in ONE synchronous frame
      // (ReaderPageCanvas DOM dimensions and <img>/<canvas> textures NEVER change -> ZERO flicker!)
      if (sizer && wrapper) {
        const baseW = wrapper.offsetWidth || baseStageSize.width || container?.clientWidth || 0;
        const baseH = wrapper.offsetHeight || baseStageSize.height || 0;
        if (baseW > 0) {
          sizer.style.width = nextScale > 1.005 ? `${Math.round(baseW * nextScale)}px` : '100%';
        }
        if (baseH > 0) {
          sizer.style.height = nextScale > 1.005 ? `${Math.round(baseH * nextScale)}px` : 'auto';
        }
      }
      if (wrapper) {
        wrapper.style.transformOrigin = '0 0';
        wrapper.style.transform = `translate3d(0px, 0px, 0) scale(${nextScale})`;
      }

      pendingScrollCommitRef.current = null;
      flushSync(() => {
        zoomRef.current = nextScale;
        setZoom(nextScale);
      });

      if (container && (sizer || wrapper)) {
        let targetScrollLeft = fallback.scrollLeft;
        let targetScrollTop = fallback.scrollTop;

        if (anchor && anchor.anchorPageNum != null && anchor.pageU != null && anchor.pageV != null) {
          const pageEl =
            pageRefsMap.current.get(anchor.anchorPageNum) ||
            container.querySelector(`[data-page-number="${anchor.anchorPageNum}"]`);
          if (pageEl) {
            const originRect = (sizer || wrapper).getBoundingClientRect();
            const pageRect = pageEl.getBoundingClientRect();
            if (pageRect.width > 0 && pageRect.height > 0) {
              const pageLeftInScroll = pageRect.left - originRect.left;
              const pageTopInScroll = pageRect.top - originRect.top;
              const newContentX = pageLeftInScroll + anchor.pageU * pageRect.width;
              const newContentY = pageTopInScroll + anchor.pageV * pageRect.height;
              targetScrollLeft = Math.max(0, Math.round(newContentX - anchor.focalX - extraPanX));
              targetScrollTop = Math.max(0, Math.round(newContentY - anchor.focalY - extraPanY));
            }
          }
        }

        if (nextScale <= 1.005) {
          targetScrollLeft = 0;
        }
        lastScrollTopRef.current = targetScrollTop;
        scrollMetricsRef.current.scrollTop = targetScrollTop;
        container.scrollLeft = targetScrollLeft;
        container.scrollTop = targetScrollTop;
      }
    },
    [baseStageSize.height, baseStageSize.width, captureAnchorForPoint, showTransientZoomBadge]
  );

  // Clear active item selection & exit PDF Edit Mode when switching to an Office document tab
  useEffect(() => {
    setSelectedAnnotationId(null);
    setEyedropperActive(false);
    if (isOfficeDoc && readerMode === 'edit') {
      setReaderMode('read');
    }
  }, [activeTab?.id, isOfficeDoc]);

  // Memory safety: prune in-memory history stacks whenever a tab is closed (IndexedDB retains latest state)
  useEffect(() => {
    const openIds = new Set(tabs.map((tab) => tab.id));
    const currentKeys = Object.keys(historyByDocRef.current);
    const closedKeys = currentKeys.filter((id) => !openIds.has(id));
    if (closedKeys.length === 0) return;

    const pruned = { ...historyByDocRef.current };
    for (const key of closedKeys) {
      delete pruned[key];
    }
    historyByDocRef.current = pruned;
    setHistoryByDoc(pruned);
  }, [tabs]);

  // Hydrate per-document 10-step unified history when a tab is first opened
  useEffect(() => {
    if (!activeTab?.id) return;
    if (historyByDocRef.current[activeTab.id]) return;
    const initial = createHistoryState(makeInitialDocSnapshot(activeTab));
    historyByDocRef.current = { ...historyByDocRef.current, [activeTab.id]: initial };
    setHistoryByDoc((prev) => (prev[activeTab.id] ? prev : { ...prev, [activeTab.id]: initial }));
  }, [activeTab]);

  const activeDocHistory = useMemo(() => {
    if (!activeTab?.id) return createHistoryState({ annotations: [], bookmarks: [] });
    if (historyByDoc[activeTab.id]) return historyByDoc[activeTab.id];
    return createHistoryState(makeInitialDocSnapshot(activeTab));
  }, [activeTab, historyByDoc]);

  const currentSnapshot = extractSnapshot(activeDocHistory.present);
  const currentAnnotations = currentSnapshot.annotations;
  const currentBookmarks = currentSnapshot.bookmarks;
  const annotationsByPage = useMemo(() => {
    const map = new Map();
    for (const ann of currentAnnotations) {
      if (!ann) continue;
      const p = Number(ann.pageNumber) || 1;
      let list = map.get(p);
      if (!list) {
        list = [];
        map.set(p, list);
      }
      list.push(ann);
    }
    return map;
  }, [currentAnnotations]);
  const currentPageAnnotations = useMemo(
    () => annotationsByPage.get(currentPage || 1) || EMPTY_ANNOTATIONS,
    [annotationsByPage, currentPage]
  );
  const currentPageLayerCount = useMemo(
    () => buildPageLayerRows(currentPageAnnotations).length,
    [currentPageAnnotations]
  );
  const currentPageDescriptors = useMemo(() => {
    const descs = currentSnapshot.pageDescriptors;
    const expected = Math.max(1, pageCount || activeTab?.pageCount || 1);
    if (Array.isArray(descs) && descs.length === expected) return descs;
    return createInitialPageDescriptors(expected);
  }, [currentSnapshot.pageDescriptors, pageCount, activeTab?.pageCount]);

  const canUndo = activeDocHistory.past.length > 0;
  const canRedo = activeDocHistory.future.length > 0;

  // Dismiss floating Redo popover automatically when tapping anywhere outside or when canRedo becomes false
  useEffect(() => {
    if (!canRedo && redoPopoverOpen) setRedoPopoverOpen(false);
  }, [canRedo, redoPopoverOpen]);

  // Tier 1 & Tier 2: 400ms Smart Debounced Auto-Save Controller + Emergency Flush Guard
  useEffect(() => {
    const ctrl = createAutoSaveController({
      delayMs: AUTO_SAVE_DEBOUNCE_MS,
      savedResetMs: 2000,
      onStatusChange: (next) => setSaveStatus(next),
      onPersist: async ({ docId, snapshot, syncAnnotations, syncBookmarks }) => {
        const tasks = [];
        if (syncAnnotations) {
          tasks.push(Promise.resolve(onSaveAnnotations?.(docId, snapshot.annotations)));
        }
        if (syncBookmarks) {
          tasks.push(Promise.resolve(onSetBookmarks?.(docId, snapshot.bookmarks)));
        }
        await Promise.all(tasks);
        clearEmergencyDraft(docId);
        // Tier 3: Ensure persistent storage is requested whenever edits persist
        requestPersistentVaultStorage().catch(() => {});
      },
    });
    autoSaveCtrlRef.current = ctrl;

    const detach = attachEmergencyFlushListeners({
      onFlush: () => {
        ctrl.flushNow();
      },
    });

    return () => {
      detach();
      ctrl.flushNow();
    };
  }, [onSaveAnnotations, onSetBookmarks]);

  // Tier 2 Auto-Draft Recovery: restore any emergency draft left behind by an abrupt OS kill
  useEffect(() => {
    const docId = activeTab?.id;
    if (!docId || recoveredDraftDocsRef.current.has(docId)) return;
    recoveredDraftDocsRef.current.add(docId);

    const draft = readEmergencyDraft(docId);
    if (!draft) return;

    const hasDraftAnns = Array.isArray(draft.annotations) && draft.annotations.length > 0;
    const currentAnns = Array.isArray(activeTab?.annotations) ? activeTab.annotations : [];
    const draftDiffers =
      hasDraftAnns && JSON.stringify(draft.annotations) !== JSON.stringify(currentAnns);

    if (draftDiffers) {
      const recoveredSnap = {
        annotations: draft.annotations,
        bookmarks: Array.isArray(draft.bookmarks) ? draft.bookmarks : activeTab.bookmarks || [],
        pageDescriptors: createInitialPageDescriptors(Math.max(1, activeTab.pageCount || 1)),
        bytesSnapshot: activeTab.bytes || null,
      };
      const nextHistory = createHistoryState(recoveredSnap);
      historyByDocRef.current = { ...historyByDocRef.current, [docId]: nextHistory };
      setHistoryByDoc((prev) => ({ ...prev, [docId]: nextHistory }));
      if (Number.isFinite(draft.lastReadPage) && draft.lastReadPage >= 1) {
        setCurrentPage(draft.lastReadPage);
      }
      Promise.resolve(onSaveAnnotations?.(docId, recoveredSnap.annotations)).finally(() => {
        clearEmergencyDraft(docId);
      });
      onNotify?.(t('autoSaveDraftRecoveredToast'), 'info');
    } else {
      clearEmergencyDraft(docId);
    }
  }, [activeTab?.id]);

  const persistDocumentSnapshot = useCallback(
    (docId, snapshot, { syncAnnotations = true, syncBookmarks = true } = {}) => {
      if (!docId || !snapshot) return;
      // Tier 2 synchronous backup written immediately before 400ms IndexedDB debounce
      saveEmergencyDraft(docId, {
        annotations: snapshot.annotations,
        bookmarks: snapshot.bookmarks,
        lastReadPage: currentPage,
      });
      if (autoSaveCtrlRef.current) {
        autoSaveCtrlRef.current.schedule({
          docId,
          snapshot,
          syncAnnotations,
          syncBookmarks,
        });
      }
    },
    [currentPage]
  );

  const commitAnnotations = useCallback(
    (updater) => {
      if (!activeTab?.id) return;
      const docId = activeTab.id;
      const base =
        historyByDocRef.current[docId] || createHistoryState(makeInitialDocSnapshot(activeTab));
      const prevSnap = extractSnapshot(base.present);
      const descriptors =
        prevSnap.pageDescriptors && prevSnap.pageDescriptors.length === Math.max(1, pageCount || 1)
          ? prevSnap.pageDescriptors
          : createInitialPageDescriptors(Math.max(1, pageCount || activeTab.pageCount || 1));
      const rawNext =
        typeof updater === 'function' ? updater(prevSnap.annotations) : updater;
      const boundNext = bindAnnotationsToPageIds(Array.isArray(rawNext) ? rawNext : [], descriptors);
      const nextSnap = {
        annotations: boundNext,
        bookmarks: prevSnap.bookmarks,
        pageDescriptors: descriptors,
        bytesSnapshot: prevSnap.bytesSnapshot || activeTab.bytes || null,
      };
      const nextHistory = pushHistorySnapshot(base, nextSnap);
      historyByDocRef.current = { ...historyByDocRef.current, [docId]: nextHistory };
      setHistoryByDoc((prev) => ({ ...prev, [docId]: nextHistory }));
      if (activeTab?.isQuickOpen && !promotedQuickOpenRef.current.has(docId)) {
        promotedQuickOpenRef.current.add(docId);
        Promise.resolve(onPromoteQuickOpenTab?.(docId, nextSnap.annotations));
        return;
      }
      persistDocumentSnapshot(docId, nextSnap, { syncAnnotations: true, syncBookmarks: false });
    },
    [activeTab, pageCount, persistDocumentSnapshot, onPromoteQuickOpenTab]
  );

  const commitBookmarksList = useCallback(
    (docId, base, prevSnap, nextBookmarks) => {
      const nextSnap = {
        annotations: prevSnap.annotations,
        bookmarks: nextBookmarks,
        pageDescriptors: prevSnap.pageDescriptors,
        bytesSnapshot: prevSnap.bytesSnapshot || activeTab?.bytes || null,
      };
      const nextHistory = pushHistorySnapshot(base, nextSnap);
      historyByDocRef.current = { ...historyByDocRef.current, [docId]: nextHistory };
      setHistoryByDoc((prev) => ({ ...prev, [docId]: nextHistory }));
      persistDocumentSnapshot(docId, nextSnap, { syncAnnotations: false, syncBookmarks: true });
    },
    [activeTab?.bytes, persistDocumentSnapshot]
  );

  const handleToggleBookmarkWithHistory = useCallback(
    (pageNumber) => {
      if (!activeTab?.id) return;
      const docId = activeTab.id;
      const total = pageCount || activeTab.pageCount || 1;
      const targetPage = clampPageNumber(pageNumber, total);
      const base =
        historyByDocRef.current[docId] || createHistoryState(makeInitialDocSnapshot(activeTab));
      const prevSnap = extractSnapshot(base.present);
      const list = normalizeBookmarkList(prevSnap.bookmarks, total);
      const exists = list.some((bm) => bm.pageNumber === targetPage);
      const nextBookmarks = exists
        ? list.filter((bm) => bm.pageNumber !== targetPage)
        : [
            ...list,
            {
              id: `bm-p${targetPage}-${Date.now()}`,
              pageNumber: targetPage,
              label: '',
              createdAt: Date.now(),
            },
          ].sort((a, b) => a.pageNumber - b.pageNumber);

      commitBookmarksList(docId, base, prevSnap, nextBookmarks);
      if (!onSetBookmarks) {
        onToggleBookmark?.(docId, targetPage);
      }
      onNotify?.(
        exists ? t('readerBookmarkRemoved') : t('readerBookmarkAdded'),
        'info'
      );
    },
    [activeTab, pageCount, commitBookmarksList, onSetBookmarks, onToggleBookmark, onNotify, t]
  );

  const handleUpsertBookmarkWithHistory = useCallback(
    (pageNumber, label = '') => {
      if (!activeTab?.id) return;
      const docId = activeTab.id;
      const total = pageCount || activeTab.pageCount || 1;
      const targetPage = clampPageNumber(pageNumber, total);
      const cleanLabel = String(label || '').trim().slice(0, 120);
      const base =
        historyByDocRef.current[docId] || createHistoryState(makeInitialDocSnapshot(activeTab));
      const prevSnap = extractSnapshot(base.present);
      const list = normalizeBookmarkList(prevSnap.bookmarks, total);
      const idx = list.findIndex((bm) => bm.pageNumber === targetPage);
      const nextBookmarks =
        idx >= 0
          ? list.map((bm, i) => (i === idx ? { ...bm, label: cleanLabel } : bm))
          : [
              ...list,
              {
                id: `bm-p${targetPage}-${Date.now()}`,
                pageNumber: targetPage,
                label: cleanLabel,
                createdAt: Date.now(),
              },
            ].sort((a, b) => a.pageNumber - b.pageNumber);

      commitBookmarksList(docId, base, prevSnap, nextBookmarks);
      onNotify?.(t('readerBookmarkAdded'), 'success');
    },
    [activeTab, pageCount, commitBookmarksList, onNotify, t]
  );

  const handleRemoveBookmarkWithHistory = useCallback(
    (pageNumberOrId) => {
      if (!activeTab?.id) return;
      const docId = activeTab.id;
      const total = pageCount || activeTab.pageCount || 1;
      const base =
        historyByDocRef.current[docId] || createHistoryState(makeInitialDocSnapshot(activeTab));
      const prevSnap = extractSnapshot(base.present);
      const list = normalizeBookmarkList(prevSnap.bookmarks, total);
      const nextBookmarks = list.filter(
        (bm) => bm.pageNumber !== pageNumberOrId && bm.id !== pageNumberOrId
      );
      if (nextBookmarks.length === list.length) return;
      commitBookmarksList(docId, base, prevSnap, nextBookmarks);
      onNotify?.(t('readerBookmarkRemoved'), 'info');
    },
    [activeTab, pageCount, commitBookmarksList, onNotify, t]
  );

  const handleAddAnnotation = useCallback(
    (item) => {
      if (!item) return;
      commitAnnotations((prev) => {
        const targetPage = Math.max(1, Number(item.pageNumber) || 1);
        const topZ = getNextPageTopZIndex(prev, targetPage);
        return [...prev, { ...item, pageNumber: targetPage, zIndex: topZ }];
      });
    },
    [commitAnnotations]
  );

  const handleUpdateAnnotation = useCallback(
    (updatedItem) => {
      if (!updatedItem?.id) return;
      commitAnnotations((prev) => {
        const existing = prev.find((item) => item.id === updatedItem.id);
        const prevPage = Number(existing?.pageNumber) || 1;
        const nextPage = Math.max(1, Number(updatedItem.pageNumber) || prevPage);
        // When an element moves onto a different page via cross-page drag, strip stale pageId
        // and place it at the top of the destination page's layer stack atomically
        const isPageChange = Boolean(existing && nextPage !== prevPage);
        const nextZ = isPageChange
          ? getNextPageTopZIndex(prev, nextPage)
          : updatedItem.zIndex;
        const { pageId: existingPageId, page: _omitPage, ...cleanUpdated } = updatedItem;
        const resolved = {
          ...cleanUpdated,
          ...(isPageChange ? {} : existingPageId ? { pageId: existingPageId } : {}),
          pageNumber: nextPage,
          ...(typeof nextZ === 'number' ? { zIndex: nextZ } : {}),
        };
        return prev.map((item) => (item.id === updatedItem.id ? resolved : item));
      });
    },
    [commitAnnotations]
  );

  const handleDeleteAnnotation = useCallback(
    (annotationId) => {
      if (!annotationId) return;
      commitAnnotations((prev) => prev.filter((item) => item.id !== annotationId));
      setSelectedAnnotationId((curr) => (curr === annotationId ? null : curr));
    },
    [commitAnnotations]
  );

  const handleDuplicateAnnotation = useCallback(
    (item) => {
      if (!item) return;
      const copy = duplicateAnnotation(item);
      commitAnnotations((prev) => {
        const targetPage = Math.max(1, Number(copy.pageNumber) || 1);
        return [...prev, { ...copy, zIndex: getNextPageTopZIndex(prev, targetPage) }];
      });
      setSelectedAnnotationId(copy.id);
    },
    [commitAnnotations]
  );

  const pasteStaggerRef = useRef({ page: 0, count: 0 });

  const resolveCurrentlyVisiblePage = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return Math.max(1, Number(currentPageRef.current) || 1);
    const viewportRect = container.getBoundingClientRect();
    const resolved = resolvePageAtViewportPoint(
      viewportRect.top + viewportRect.height / 2,
      container
    );
    return resolved || Math.max(1, Number(currentPageRef.current) || 1);
  }, []);

  const handleCopyAnnotation = useCallback(
    (item) => {
      if (!item) return;
      // Store purely visual properties independently of source page & pageId so pasting never targets source page
      const {
        id: _omitId,
        page: _omitPage,
        pageId: _omitPageId,
        pageNumber: _omitPageNumber,
        locked: _omitLocked,
        createdAt: _omitCreatedAt,
        updatedAt: _omitUpdatedAt,
        ...visualProps
      } = item;
      const snapshot = {
        ...visualProps,
        ...(Array.isArray(item.points) ? { points: item.points.map((p) => ({ ...p })) } : {}),
        ...(Array.isArray(item.rects) ? { rects: item.rects.map((r) => ({ ...r })) } : {}),
      };
      setClipboardItem(snapshot);
      pasteStaggerRef.current = { page: 0, count: 0 };
      triggerHaptic(8);
      onNotify?.(t('editObjectCopiedToast'), 'info');
    },
    [onNotify, t]
  );

  const handlePasteClipboard = useCallback(() => {
    if (!clipboardItem) return;
    const container = scrollContainerRef.current;
    const savedScrollTop = container ? container.scrollTop : null;
    const savedScrollLeft = container ? container.scrollLeft : null;

    // Compute live active viewport page at exact click time (NEVER copiedItem.page or prior selection)
    const targetPage = Math.max(1, resolveCurrentlyVisiblePage());
    const prevStagger = pasteStaggerRef.current;
    const nextCount = prevStagger.page === targetPage ? prevStagger.count + 1 : 0;
    pasteStaggerRef.current = { page: targetPage, count: nextCount };

    const pasted = prepareClipboardObjectForPage(clipboardItem, targetPage, {
      centerWithOffset: true,
      staggerIndex: nextCount,
    });
    if (!pasted) return;

    // Keep reader firmly anchored on targetPage and place pasted element at top of targetPage's layer stack
    currentPageRef.current = targetPage;
    if (currentPage !== targetPage) {
      setCurrentPage(targetPage);
    }
    commitAnnotations((prev) => [
      ...prev,
      { ...pasted, pageNumber: targetPage, zIndex: getNextPageTopZIndex(prev, targetPage) },
    ]);
    setActiveTool('select');
    setSelectedAnnotationId(pasted.id);
    if (container && savedScrollTop !== null) {
      window.requestAnimationFrame(() => {
        if (Math.abs(container.scrollTop - savedScrollTop) > 4) {
          container.scrollTop = savedScrollTop;
          container.scrollLeft = savedScrollLeft ?? container.scrollLeft;
        }
      });
    }
    triggerHaptic(10);
    onNotify?.(t('editObjectPastedToast'), 'success');
  }, [clipboardItem, currentPage, resolveCurrentlyVisiblePage, commitAnnotations, onNotify, t]);

  const handleReorderLayer = useCallback(
    (annotationId, direction) => {
      if (!annotationId) return;
      commitAnnotations((prev) => reorderAnnotationLayer(prev, annotationId, direction));
      triggerHaptic(8);
    },
    [commitAnnotations]
  );

  const handleToggleLock = useCallback(
    (annotationId) => {
      if (!annotationId) return;
      commitAnnotations((prev) =>
        prev.map((item) =>
          item.id === annotationId ? { ...item, locked: !item.locked } : item
        )
      );
      setSelectedAnnotationId((curr) => (curr === annotationId ? null : curr));
      triggerHaptic(8);
    },
    [commitAnnotations]
  );

  // Per-Page "طبقات الصفحة" (Layers System) handlers integrated with Undo stack & IndexedDB
  const handleToggleLayerVisibility = useCallback(
    (rowId) => {
      if (!rowId) return;
      commitAnnotations((prev) =>
        togglePageLayerRowProp(prev, currentPage || 1, rowId, 'visible')
      );
      triggerHaptic(8);
    },
    [commitAnnotations, currentPage]
  );

  const handleToggleLayerLock = useCallback(
    (rowId) => {
      if (!rowId) return;
      commitAnnotations((prev) =>
        togglePageLayerRowProp(prev, currentPage || 1, rowId, 'locked')
      );
      if (rowId === selectedAnnotationId || rowId === INK_GROUP_LAYER_ID) {
        setSelectedAnnotationId(null);
      }
      triggerHaptic(8);
    },
    [commitAnnotations, currentPage, selectedAnnotationId]
  );

  const handleReorderLayerRow = useCallback(
    (rowId, direction) => {
      if (!rowId) return;
      commitAnnotations((prev) =>
        reorderPageLayerRow(prev, currentPage || 1, rowId, direction)
      );
      triggerHaptic(8);
    },
    [commitAnnotations, currentPage]
  );

  const handleDeleteLayerRow = useCallback(
    (rowId) => {
      if (!rowId) return;
      commitAnnotations((prev) =>
        deletePageLayerRow(prev, currentPage || 1, rowId)
      );
      if (rowId === selectedAnnotationId || rowId === INK_GROUP_LAYER_ID) {
        setSelectedAnnotationId(null);
      }
      triggerHaptic(10);
    },
    [commitAnnotations, currentPage, selectedAnnotationId]
  );

  const handleInsertImage = useCallback(
    ({ dataUrl, aspectRatio = 1.4, label = '', isStamp = false }) => {
      if (!dataUrl) return;
      const anchor = pendingInsertPoint;
      const pageNum = Number(anchor?.pageNumber) >= 1 ? Number(anchor.pageNumber) : resolveCurrentlyVisiblePage();
      const dims = pageDimsRef.current.get(pageNum) || { width: 595, height: 842 };
      const pageRatio = dims.width / Math.max(1, dims.height);
      const normWidth = isStamp ? 0.24 : 0.34;
      const normHeight = Math.max(
        0.06,
        Math.min(0.42, (normWidth * pageRatio) / Math.max(0.2, aspectRatio))
      );

      const targetX = anchor
        ? Math.max(0.02, Math.min(1 - normWidth - 0.02, anchor.nx - normWidth / 2))
        : Math.max(0.05, (1 - normWidth) / 2);
      const targetY = anchor
        ? Math.max(0.02, Math.min(1 - normHeight - 0.02, anchor.ny - normHeight / 2))
        : 0.35;

      const newObj = normalizeAnnotationCoordinates({
        id: makeAnnotationId(isStamp ? 'stamp' : 'img'),
        type: isStamp ? 'stamp' : 'image',
        pageNumber: pageNum,
        dataUrl,
        label,
        x: targetX,
        y: targetY,
        width: normWidth,
        height: normHeight,
        aspectRatio,
        aspectLocked: true,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        createdAt: Date.now(),
      });
      setPendingInsertPoint(null);
      commitAnnotations((prev) => [
        ...prev,
        { ...newObj, zIndex: getNextPageTopZIndex(prev, pageNum) },
      ]);
      setActiveTool('select');
      setSelectedAnnotationId(newObj.id);
      triggerHaptic(10);
      onNotify?.(t('stampsInsertedToast'), 'success');
    },
    [pendingInsertPoint, currentPage, commitAnnotations, onNotify, t]
  );

  const handleInsertBuiltinStamp = useCallback(
    ({ stampPresetId, labelAr, labelEn, color, aspectRatio = 2.5 }) => {
      const anchor = pendingInsertPoint;
      const pageNum = Number(anchor?.pageNumber) >= 1 ? Number(anchor.pageNumber) : resolveCurrentlyVisiblePage();
      const dims = pageDimsRef.current.get(pageNum) || { width: 595, height: 842 };
      const pageRatio = dims.width / Math.max(1, dims.height);
      const normWidth = 0.28;
      const normHeight = Math.max(0.065, Math.min(0.22, (normWidth * pageRatio) / aspectRatio));

      const targetX = anchor
        ? Math.max(0.02, Math.min(1 - normWidth - 0.02, anchor.nx - normWidth / 2))
        : Math.max(0.05, (1 - normWidth) / 2);
      const targetY = anchor
        ? Math.max(0.02, Math.min(1 - normHeight - 0.02, anchor.ny - normHeight / 2))
        : 0.34;

      const newStamp = normalizeAnnotationCoordinates({
        id: makeAnnotationId('stamp'),
        type: 'stamp',
        stampPresetId,
        labelAr,
        labelEn,
        color,
        pageNumber: pageNum,
        x: targetX,
        y: targetY,
        width: normWidth,
        height: normHeight,
        aspectRatio,
        aspectLocked: true,
        rotation: 348, // subtle authentic stamp tilt (-12°)
        opacity: 0.9,
        visible: true,
        locked: false,
        createdAt: Date.now(),
      });
      setPendingInsertPoint(null);
      commitAnnotations((prev) => [...prev, newStamp]);
      setActiveTool('select');
      setSelectedAnnotationId(newStamp.id);
      triggerHaptic(10);
      onNotify?.(t('stampsInsertedToast'), 'success');
    },
    [pendingInsertPoint, currentPage, commitAnnotations, onNotify, t]
  );

  const handleApplyImageCrop = useCallback(
    ({ dataUrl, aspectRatio }) => {
      if (!cropTargetId || !dataUrl) return;
      commitAnnotations((prev) =>
        prev.map((item) => {
          if (item.id !== cropTargetId) return item;
          const pageDims = pageDimsRef.current.get(item.pageNumber) || { width: 595, height: 842 };
          const pageRatio = pageDims.width / Math.max(1, pageDims.height);
          const nextH = Math.max(
            0.04,
            Math.min(0.7, (item.width * pageRatio) / Math.max(0.2, aspectRatio))
          );
          return {
            ...item,
            dataUrl,
            aspectRatio,
            height: nextH,
            updatedAt: Date.now(),
          };
        })
      );
      setCropTargetId(null);
      triggerHaptic(10);
    },
    [cropTargetId, commitAnnotations]
  );

  const handleUndo = useCallback(async () => {
    if (!activeTab?.id) return;
    const docId = activeTab.id;
    const base = historyByDocRef.current[docId];
    if (!base || base.past.length === 0) return;
    const prevSnap = extractSnapshot(base.present);
    const next = undoHistory(base);
    const nextSnap = extractSnapshot(next.present);
    historyByDocRef.current = { ...historyByDocRef.current, [docId]: next };
    setHistoryByDoc((prev) => ({ ...prev, [docId]: next }));
    setSelectedAnnotationId(null);
    if (nextSnap.bytesSnapshot && nextSnap.bytesSnapshot !== prevSnap.bytesSnapshot) {
      await onUpdateVaultPdfBytes?.(docId, nextSnap.bytesSnapshot, {
        annotations: nextSnap.annotations,
      });
    }
    persistDocumentSnapshot(docId, nextSnap, { syncAnnotations: true, syncBookmarks: true });
  }, [activeTab?.id, onUpdateVaultPdfBytes, persistDocumentSnapshot]);

  const handleRedo = useCallback(async () => {
    if (!activeTab?.id) return;
    const docId = activeTab.id;
    const base = historyByDocRef.current[docId];
    if (!base || base.future.length === 0) return;
    const prevSnap = extractSnapshot(base.present);
    const next = redoHistory(base);
    const nextSnap = extractSnapshot(next.present);
    historyByDocRef.current = { ...historyByDocRef.current, [docId]: next };
    setHistoryByDoc((prev) => ({ ...prev, [docId]: next }));
    setSelectedAnnotationId(null);
    setRedoPopoverOpen(false);
    if (nextSnap.bytesSnapshot && nextSnap.bytesSnapshot !== prevSnap.bytesSnapshot) {
      await onUpdateVaultPdfBytes?.(docId, nextSnap.bytesSnapshot, {
        annotations: nextSnap.annotations,
      });
    }
    persistDocumentSnapshot(docId, nextSnap, { syncAnnotations: true, syncBookmarks: true });
  }, [activeTab?.id, onUpdateVaultPdfBytes, persistDocumentSnapshot]);

  const handleCloseTabWithCleanup = useCallback(
    (tabId) => {
      if (tabId && historyByDocRef.current[tabId]) {
        const nextMap = { ...historyByDocRef.current };
        delete nextMap[tabId];
        historyByDocRef.current = nextMap;
        setHistoryByDoc(nextMap);
      }
      onCloseTab?.(tabId);
    },
    [onCloseTab]
  );

  const handleSelectEditTool = useCallback(
    (toolId) => {
      setActiveTool(toolId);
      setSelectionState(null);
      if (toolId !== 'select') {
        setSelectedAnnotationId(null);
      }
      if (toolId === 'markup') {
        setOpacity((o) => (o > 0.65 ? 0.38 : o));
      } else if (toolId === 'pen' && penMode === 'pen') {
        setOpacity((o) => (o < 0.55 ? 0.95 : o));
      } else if (toolId === 'pen' && penMode === 'marker') {
        setOpacity((o) => (o > 0.5 ? 0.36 : o));
      }
    },
    [penMode]
  );

  const handlePenModeChange = useCallback((nextMode) => {
    setPenMode(nextMode);
    if (nextMode === 'marker') {
      setOpacity(0.36);
      setActiveColor((c) => (c === '#111111' ? '#FACC15' : c));
    } else {
      setOpacity(0.95);
    }
  }, []);

  const handlePlaceSignature = useCallback(
    (sig) => {
      if (!sig?.dataUrl) return;
      const anchor = pendingInsertPoint;
      const pageNum = Number(anchor?.pageNumber) >= 1 ? Number(anchor.pageNumber) : resolveCurrentlyVisiblePage();
      const dims = pageDimsRef.current.get(pageNum) || { width: 595, height: 842 };
      const pageRatio = dims.width / Math.max(1, dims.height);
      const sigRatio = (sig.width || 260) / Math.max(1, sig.height || 100);
      const normWidth = 0.28;
      const normHeight = Math.max(0.05, Math.min(0.28, (normWidth * pageRatio) / sigRatio));

      const targetX = anchor
        ? Math.max(0.02, Math.min(1 - normWidth - 0.02, anchor.nx - normWidth / 2))
        : Math.max(0.05, (1 - normWidth) / 2);
      const targetY = anchor
        ? Math.max(0.02, Math.min(1 - normHeight - 0.02, anchor.ny - normHeight / 2))
        : 0.42;

      const newSig = {
        id: makeAnnotationId('sig'),
        type: 'signature',
        pageNumber: pageNum,
        dataUrl: sig.dataUrl,
        x: targetX,
        y: targetY,
        width: normWidth,
        height: normHeight,
        aspectRatio: sigRatio,
        createdAt: Date.now(),
      };
      setPendingInsertPoint(null);
      commitAnnotations((prev) => [...prev, newSig]);
      setActiveTool('select');
      setSelectedAnnotationId(newSig.id);
      triggerHaptic(10);
      onNotify?.(t('sigPlacedToast'), 'success');
    },
    [pendingInsertPoint, currentPage, commitAnnotations, onNotify, t]
  );

  // V3.0 Commit Pro Page Organizer Grid mutations (rebuilds PDF bytes + preserves pageId annotations + Undoable!)
  const handleCommitOrganizerChanges = useCallback(
    async ({ descriptors, annotations }) => {
      if (!activeTab?.bytes || !activeTab?.id) return;
      const docId = activeTab.id;
      const rebuiltBytes = await rebuildPdfBytesFromDescriptors(activeTab.bytes, descriptors);
      const normalizedDescs = normalizeDescriptorsAfterCommit(descriptors);
      const syncedAnns = syncAnnotationPageNumbers(annotations, normalizedDescs);
      const validBookmarks = normalizeBookmarkList(
        currentBookmarks,
        normalizedDescs.length
      );

      const base =
        historyByDocRef.current[docId] || createHistoryState(makeInitialDocSnapshot(activeTab));
      const baseWithBytes = {
        ...base,
        present: {
          ...extractSnapshot(base.present),
          bytesSnapshot: extractSnapshot(base.present).bytesSnapshot || activeTab.bytes,
        },
      };
      const nextSnap = {
        annotations: syncedAnns,
        bookmarks: validBookmarks,
        pageDescriptors: normalizedDescs,
        bytesSnapshot: rebuiltBytes,
      };
      const nextHistory = pushHistorySnapshot(baseWithBytes, nextSnap);
      historyByDocRef.current = { ...historyByDocRef.current, [docId]: nextHistory };
      setHistoryByDoc((prev) => ({ ...prev, [docId]: nextHistory }));

      // Tier 4: Auto-promote Quick-Open PDF into Vault on first page edit too!
      let targetDocId = docId;
      if (activeTab?.isQuickOpen && !promotedQuickOpenRef.current.has(docId)) {
        promotedQuickOpenRef.current.add(docId);
        const promoted = await onPromoteQuickOpenTab?.(docId, syncedAnns);
        if (promoted?.id) targetDocId = promoted.id;
      }

      await onUpdateVaultPdfBytes?.(targetDocId, rebuiltBytes, { annotations: syncedAnns });
      persistDocumentSnapshot(targetDocId, nextSnap, { syncAnnotations: true, syncBookmarks: true });
      setCurrentPage((p) => clampPageNumber(p, normalizedDescs.length));
      triggerHaptic(12);
      onNotify?.(t('organizerAppliedToast'), 'success');
    },
    [activeTab, currentBookmarks, onPromoteQuickOpenTab, onUpdateVaultPdfBytes, persistDocumentSnapshot, onNotify, t]
  );

  // V3.0 Selective Permanent Flatten (Single Object or All Objects) — preserves original PDF text + Undoable!
  const handleConfirmFlatten = useCallback(async () => {
    if (!flattenConfirmState || !activeTab?.bytes || !activeTab?.id || isFlattening) return;
    const docId = activeTab.id;
    const targets =
      flattenConfirmState.mode === 'all'
        ? currentAnnotations
        : flattenConfirmState.item
          ? [flattenConfirmState.item]
          : [];

    if (targets.length === 0) {
      setFlattenConfirmState(null);
      onNotify?.(t('flattenNoItemsToast'), 'info');
      return;
    }

    setIsFlattening(true);
    try {
      const { flattenAnnotationsIntoPdf } = await import('../../utils/pdfAnnotationExport.js');
      const flattenedBytes = await flattenAnnotationsIntoPdf(activeTab.bytes, targets, {
        customFonts,
      });
      const targetIds = new Set(targets.map((item) => item.id));
      const remainingAnnotations = currentAnnotations.filter((item) => !targetIds.has(item.id));

      const base =
        historyByDocRef.current[docId] || createHistoryState(makeInitialDocSnapshot(activeTab));
      const preSnap = extractSnapshot(base.present);
      const baseWithPreBytes = {
        ...base,
        present: {
          ...preSnap,
          bytesSnapshot: preSnap.bytesSnapshot || activeTab.bytes,
        },
      };
      const postSnap = {
        annotations: remainingAnnotations,
        bookmarks: currentBookmarks,
        pageDescriptors: currentPageDescriptors,
        bytesSnapshot: flattenedBytes,
      };
      const nextHistory = pushHistorySnapshot(baseWithPreBytes, postSnap);
      historyByDocRef.current = { ...historyByDocRef.current, [docId]: nextHistory };
      setHistoryByDoc((prev) => ({ ...prev, [docId]: nextHistory }));

      await onUpdateVaultPdfBytes?.(docId, flattenedBytes, {
        annotations: remainingAnnotations,
      });
      persistDocumentSnapshot(docId, postSnap, { syncAnnotations: true, syncBookmarks: false });
      setSelectedAnnotationId(null);
      setFlattenConfirmState(null);
      triggerHaptic(14);
      onNotify?.(
        flattenConfirmState.mode === 'all'
          ? t('flattenAllSuccessToast')
          : t('flattenSuccessToast'),
        'success'
      );
    } catch {
      onNotify?.(t('exportError'), 'error');
    } finally {
      setIsFlattening(false);
    }
  }, [
    flattenConfirmState,
    activeTab,
    isFlattening,
    currentAnnotations,
    currentBookmarks,
    currentPageDescriptors,
    customFonts,
    onUpdateVaultPdfBytes,
    persistDocumentSnapshot,
    onNotify,
    t,
  ]);

  // V3.0 Long-Press / Right-Click Page Context Menu handler
  const handleOpenPageContextMenu = useCallback(
    async ({ pageNumber, nx, ny, clientX, clientY }) => {
      let hasSystemPaste = false;
      if (!clipboardItem && typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        try {
          if (navigator.permissions?.query) {
            const perm = await navigator.permissions.query({ name: 'clipboard-read' });
            if (perm.state === 'granted') {
              const txt = await navigator.clipboard.readText();
              if (txt && txt.trim()) hasSystemPaste = true;
            }
          }
        } catch {
          // ignore browser clipboard permission restrictions
        }
      }
      setPageContextMenu({
        pageNumber,
        nx,
        ny,
        clientX,
        clientY,
        canPaste: Boolean(clipboardItem || hasSystemPaste),
      });
    },
    [clipboardItem]
  );

  const handleContextMenuAction = useCallback(
    async (actionId) => {
      const ctx = pageContextMenu;
      setPageContextMenu(null);
      if (!ctx) return;

      // Auto-transition seamlessly into Edit Mode without shifting scroll position or zoom
      if (readerMode !== 'edit') {
        setReaderMode('edit');
        setChromeVisible(true);
        setSearchOpen(false);
        setToneOpen(false);
        setMoreMenuOpen(false);
        setTabDropdownOpen(false);
        setSelectionState(null);
      }

      if (actionId === 'text') {
        const boxW = 0.34;
        const boxH = 0.095;
        const newText = {
          id: makeAnnotationId('text'),
          type: 'text',
          pageNumber: ctx.pageNumber,
          x: Math.max(0.02, Math.min(1 - boxW - 0.02, ctx.nx - boxW / 2)),
          y: Math.max(0.02, Math.min(1 - boxH - 0.02, ctx.ny - boxH / 2)),
          width: boxW,
          height: boxH,
          rotation: 0,
          text: '',
          fontFamily: textStyle.fontFamily || 'Cairo',
          fontSize: textStyle.fontSize || 18,
          bold: Boolean(textStyle.bold),
          italic: Boolean(textStyle.italic),
          underline: Boolean(textStyle.underline),
          align: textStyle.align || (lang === 'ar' ? 'right' : 'left'),
          color: textStyle.color || '#111827',
          backgroundColor: textStyle.backgroundColor || 'transparent',
          borderEnabled: Boolean(textStyle.borderEnabled),
          opacity: textStyle.opacity ?? 1,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        commitAnnotations((prev) => [...prev, newText]);
        setActiveTool('select');
        setSelectedAnnotationId(newText.id);
        setAutoEditTextId(newText.id);
        return;
      }

      if (actionId === 'image') {
        setPendingInsertPoint({ pageNumber: ctx.pageNumber, nx: ctx.nx, ny: ctx.ny });
        setStampsSheetOpen(true);
        return;
      }

      if (actionId === 'draw') {
        setActiveTool('pen');
        setSelectedAnnotationId(null);
        return;
      }

      if (actionId === 'note') {
        const newNote = {
          id: makeAnnotationId('note'),
          type: 'note',
          pageNumber: ctx.pageNumber,
          x: ctx.nx,
          y: ctx.ny,
          color: activeColor === '#111111' ? '#FACC15' : activeColor,
          text: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        commitAnnotations((prev) => [...prev, newNote]);
        setActiveTool('select');
        setSelectedAnnotationId(newNote.id);
        return;
      }

      if (actionId === 'signature') {
        setPendingInsertPoint({ pageNumber: ctx.pageNumber, nx: ctx.nx, ny: ctx.ny });
        setSignatureSheetOpen(true);
        return;
      }

      if (actionId === 'paste') {
        if (clipboardItem) {
          const cloned = prepareClipboardObjectForPage(clipboardItem, ctx.pageNumber, {
            centerWithOffset: false,
          });
          if (cloned) {
            const bounds = getAnnotationBounds(cloned);
            let placed = cloned;
            if (bounds) {
              const currCx = bounds.x + bounds.width / 2;
              const currCy = bounds.y + bounds.height / 2;
              placed = moveAnnotationByDelta(cloned, ctx.nx - currCx, ctx.ny - currCy);
            }
            commitAnnotations((prev) => [
              ...prev,
              {
                ...placed,
                pageNumber: ctx.pageNumber,
                zIndex: getNextPageTopZIndex(prev, ctx.pageNumber),
              },
            ]);
            setActiveTool('select');
            setSelectedAnnotationId(placed.id);
            triggerHaptic(10);
            onNotify?.(t('ctxSmartPastedToast'), 'success');
          }
          return;
        }
        // Fallback: system clipboard text
        try {
          const clipText = await navigator.clipboard?.readText?.();
          if (clipText && clipText.trim()) {
            const boxW = 0.36;
            const boxH = 0.1;
            const pastedText = {
              id: makeAnnotationId('text'),
              type: 'text',
              pageNumber: ctx.pageNumber,
              x: Math.max(0.02, Math.min(1 - boxW - 0.02, ctx.nx - boxW / 2)),
              y: Math.max(0.02, Math.min(1 - boxH - 0.02, ctx.ny - boxH / 2)),
              width: boxW,
              height: boxH,
              rotation: 0,
              text: clipText.trim().slice(0, 600),
              fontFamily: textStyle.fontFamily || 'Cairo',
              fontSize: textStyle.fontSize || 18,
              bold: Boolean(textStyle.bold),
              italic: Boolean(textStyle.italic),
              underline: Boolean(textStyle.underline),
              align: /[\u0600-\u06FF]/.test(clipText) ? 'right' : 'left',
              color: textStyle.color || '#111827',
              backgroundColor: textStyle.backgroundColor || 'transparent',
              borderEnabled: Boolean(textStyle.borderEnabled),
              opacity: textStyle.opacity ?? 1,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            commitAnnotations((prev) => [...prev, pastedText]);
            setActiveTool('select');
            setSelectedAnnotationId(pastedText.id);
            onNotify?.(t('ctxSmartPastedToast'), 'success');
          }
        } catch {
          // ignore
        }
      }
    },
    [
      pageContextMenu,
      readerMode,
      textStyle,
      lang,
      activeColor,
      clipboardItem,
      commitAnnotations,
      onNotify,
      t,
    ]
  );

  const handleExportDownload = useCallback(async () => {
    if (!activeTab?.bytes || isExporting) return;
    setIsExporting(true);
    try {
      const { exportAnnotatedPdf } = await import('../../utils/pdfAnnotationExport.js');
      const exported = await exportAnnotatedPdf(activeTab.bytes, currentAnnotations, {
        customFonts,
      });
      const base = (activeTab.name || 'document.pdf').replace(/\.pdf$/i, '');
      const exportName = `${base}_annotated.pdf`;
      downloadPdfBytes(exported, exportName);
      triggerHaptic(12);
      playMivraChime();
      await saveGeneratedOutput({
        name: exportName,
        bytes: exported,
        pageCount: pageCount || activeTab.pageCount || 1,
        docType: 'pdf',
        sourceTool: 'تصدير تعديلات',
      });
    } catch {
      onNotify?.(t('exportError'), 'error');
    } finally {
      setIsExporting(false);
    }
  }, [activeTab, currentAnnotations, customFonts, isExporting, onNotify, pageCount, saveGeneratedOutput, t]);

  const handleExportUpdateVault = useCallback(async () => {
    if (!activeTab?.bytes || !activeTab?.id || isExporting) return;
    setIsExporting(true);
    try {
      const { exportAnnotatedPdf } = await import('../../utils/pdfAnnotationExport.js');
      const exported = await exportAnnotatedPdf(activeTab.bytes, currentAnnotations, {
        customFonts,
      });
      await onUpdateVaultPdfBytes?.(activeTab.id, exported, { annotations: [] });
      clearEmergencyDraft(activeTab.id);
      const emptyHistory = createHistoryState({
        annotations: [],
        bookmarks: currentBookmarks,
        pageDescriptors: currentPageDescriptors,
        bytesSnapshot: exported,
      });
      historyByDocRef.current = {
        ...historyByDocRef.current,
        [activeTab.id]: emptyHistory,
      };
      setHistoryByDoc((prev) => ({
        ...prev,
        [activeTab.id]: emptyHistory,
      }));
      setSelectedAnnotationId(null);
      triggerHaptic(12);
      playMivraChime();
      onNotify?.(t('exportSuccessVault'), 'success');
    } catch {
      onNotify?.(t('exportError'), 'error');
    } finally {
      setIsExporting(false);
    }
  }, [
    activeTab,
    currentAnnotations,
    currentBookmarks,
    currentPageDescriptors,
    customFonts,
    isExporting,
    onUpdateVaultPdfBytes,
    onNotify,
    t,
  ]);

  const handlePageMeasured = useCallback((pageNum, w, h) => {
    pageDimsRef.current.set(pageNum, { width: w, height: h });
  }, []);

  // Rotation & Resize Responsiveness: ResizeObserver + orientationchange guarded by >2px width delta
  useEffect(() => {
    const container = scrollContainerRef.current;
    let rafId = null;
    let restoreRafId = null;
    let orientationTimerId = null;

    const initialW = container?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024);
    if (initialW > 0) {
      lastViewportWidthRef.current = initialW;
      setViewportWidth(initialW);
    }

    const handleContainerWidthChange = (measuredWidth) => {
      const nextWidth = Math.round(
        measuredWidth ||
          scrollContainerRef.current?.clientWidth ||
          (typeof window !== 'undefined' ? window.innerWidth : 1024)
      );
      if (nextWidth <= 0) return;
      if (!shouldRelayoutForWidthChange(lastViewportWidthRef.current, nextWidth, 2)) {
        return;
      }

      lastViewportWidthRef.current = nextWidth;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (restoreRafId) window.cancelAnimationFrame(restoreRafId);

      const el = scrollContainerRef.current;
      const anchorPage = currentPageRef.current || 1;
      const pageEl = pageRefsMap.current.get(anchorPage);
      const anchor = captureScrollPageAnchor(el, pageEl, anchorPage);

      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setViewportWidth(nextWidth);
        setRenderEpoch((e) => e + 1);
        restoreRafId = window.requestAnimationFrame(() => {
          restoreRafId = null;
          const targetEl = scrollContainerRef.current;
          if (targetEl && anchor) {
            restoreScrollPageAnchor(
              targetEl,
              pageRefsMap.current.get(anchor.pageNumber),
              anchor
            );
          }
        });
      });
    };

    let ro = null;
    if (typeof ResizeObserver === 'function' && container) {
      ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        const w = entry?.contentRect?.width || container.clientWidth;
        handleContainerWidthChange(w);
      });
      ro.observe(container);
    }

    const onWindowResize = () => {
      handleContainerWidthChange(scrollContainerRef.current?.clientWidth || window.innerWidth);
    };

    const onOrientationChange = () => {
      if (orientationTimerId) window.clearTimeout(orientationTimerId);
      orientationTimerId = window.setTimeout(() => {
        orientationTimerId = null;
        handleContainerWidthChange(scrollContainerRef.current?.clientWidth || window.innerWidth);
      }, 120);
    };

    window.addEventListener('resize', onWindowResize);
    window.addEventListener('orientationchange', onOrientationChange);

    return () => {
      if (ro) ro.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      if (restoreRafId) window.cancelAnimationFrame(restoreRafId);
      if (orientationTimerId) window.clearTimeout(orientationTimerId);
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('orientationchange', onOrientationChange);
    };
  }, [activeTab?.id, isOfficeDoc]);

  // Lock body scroll while Focus Reader is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Load PDF document whenever active tab, streamUrl, bytes, or entered password changes (skipped for DOCX/PPTX)
  useEffect(() => {
    if (!activeTab?.streamUrl && !activeTab?.bytes) return undefined;
    if (isOfficeDoc) {
      setLoading(false);
      setLoadError('');
      setPasswordPrompt({ required: false, error: '', submitting: false });
      setPdfDoc(null);
      setSelectionState(null);
      setSearchMatches([]);
      setActiveMatchIdx(0);
      return undefined;
    }
    let cancelled = false;
    let openedDoc = null;

    setLoading(true);
    setLoadError('');
    setPasswordPrompt((prev) => (prev.required ? { ...prev, submitting: true } : { required: false, error: '', submitting: false }));
    setPdfDoc(null);
    setSelectionState(null);
    setSearchMatches([]);
    setActiveMatchIdx(0);
    pageTextCacheRef.current = new Map();

    const load = async () => {
      try {
        // Zero-copy streaming for native Android file URLs; safe binary buffer otherwise
        const pdfSource = activeTab.streamUrl || new Uint8Array(activeTab.bytes);
        const savedPass = tabPasswordRef.current[activeTab.id];
        openedDoc = await openPdfJsDocument(
          pdfSource,
          savedPass ? { password: savedPass } : undefined
        );
        if (cancelled) {
          openedDoc.destroy?.();
          return;
        }
        const total = openedDoc.numPages || 1;
        const startPage = clampPageNumber(activeTab.currentPage || 1, total);
        let firstMetrics = { aspectRatio: 1.414, baseWidth: 595 };
        try {
          const p1 = await openedDoc.getPage(1);
          const vp1 = p1.getViewport({ scale: 1, rotation: 0 });
          if (vp1.width > 0 && vp1.height > 0) {
            firstMetrics = {
              aspectRatio: vp1.height / vp1.width,
              baseWidth: vp1.width,
            };
          }
        } catch {
          // fallback to standard A4 aspect ratio
        }
        if (cancelled) {
          openedDoc.destroy?.();
          return;
        }
        setDefaultPageMetrics(firstMetrics);
        setPasswordPrompt({ required: false, error: '', submitting: false });
        setPasswordInput('');
        setPdfDoc(openedDoc);
        setPageCount(total);
        currentPageRef.current = startPage;
        setCurrentPage(startPage);
        setVisiblePages(
          new Set(
            Array.from(
              { length: Math.min(total, startPage + 2) - Math.max(1, startPage - 2) + 1 },
              (_, i) => Math.max(1, startPage - 2) + i
            )
          )
        );
        setLoading(false);

        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            if (cancelled) return;
            const el = pageRefsMap.current.get(startPage);
            if (startPage > 1 && el) {
              el.scrollIntoView({ behavior: 'auto', block: 'start' });
            }
            showBottomPagePill(startPage, total);
          });
        });
      } catch (err) {
        if (!cancelled) {
          const isPassErr =
            err?.name === 'PasswordException' ||
            err?.code === 1 ||
            err?.code === 2 ||
            String(err?.message || '').toLowerCase().includes('password');
          if (isPassErr) {
            const wrongAttempt = err?.code === 2 || Boolean(tabPasswordRef.current[activeTab.id]);
            setPasswordPrompt({
              required: true,
              error: wrongAttempt ? t('readerPasswordWrong') : '',
              submitting: false,
            });
            setLoading(false);
          } else {
            setPasswordPrompt({ required: false, error: '', submitting: false });
            setLoadError(t('readerErrorDoc'));
            setLoading(false);
          }
        }
      }
    };

    load();

    return () => {
      cancelled = true;
      setPdfDoc(null);
      if (openedDoc) {
        try {
          openedDoc.destroy?.();
        } catch {
          // ignore
        }
      }
    };
  }, [activeTab?.id, activeTab?.streamUrl, activeTab?.bytes, isOfficeDoc, passwordReloadKey]);

  const handleSubmitReaderPassword = (e) => {
    e?.preventDefault?.();
    if (!activeTab?.id || !passwordInput) return;
    tabPasswordRef.current[activeTab.id] = passwordInput;
    setPasswordPrompt((prev) => ({ ...prev, error: '', submitting: true }));
    setPasswordReloadKey((k) => k + 1);
  };

  // Persist paper tone preference & per-document override
  const handleSelectTone = useCallback(
    (tone) => {
      const clean = normalizeReaderTone(tone);
      setPaperTone(clean);
      try {
        localStorage.setItem(READER_TONE_KEY, clean);
      } catch {
        // ignore storage quota
      }
      if (activeTab?.id) {
        onSaveReaderOverrides?.(activeTab.id, { readerThemeOverride: clean });
      }
    },
    [activeTab?.id, onSaveReaderOverrides]
  );

  // One-Tap Auto-Crop White Margins toggle (persisted per document)
  const handleToggleAutoCrop = useCallback(() => {
    triggerHaptic(8);
    setAutoCropMargins((prev) => {
      const next = !prev;
      if (activeTab?.id) {
        onSaveReaderOverrides?.(activeTab.id, { autoCropMargins: next });
      }
      onNotify?.(
        next
          ? lang === 'en'
            ? 'Auto-Crop margins enabled'
            : 'تم تفعيل القص التلقائي للهوامش'
          : lang === 'en'
            ? 'Auto-Crop margins disabled'
            : 'تم إيقاف القص التلقائي للهوامش',
        'info'
      );
      return next;
    });
  }, [activeTab?.id, onSaveReaderOverrides, onNotify, lang]);

  // Register page DOM nodes for IntersectionObserver & jump scrolling
  const registerPageRef = useCallback((pageNum, el) => {
    if (el) {
      pageRefsMap.current.set(pageNum, el);
    } else {
      pageRefsMap.current.delete(pageNum);
    }
  }, []);

  // Virtualized page window computation (runs on layout changes & after scroll settles)
  const commitSettledScrollState = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || viewModeRef.current !== 'continuous') return;
    const total = Math.max(1, pageCountRef.current || 1);
    const scrollTop = container.scrollTop;
    const clientHeight = Math.max(1, container.clientHeight || 1);
    const { pages, currentPage: windowPage } = computeVisiblePageWindow({
      pageRefsMap: pageRefsMap.current,
      pageCount: total,
      scrollTop,
      clientHeight,
      buffer: 2,
    });
    const maxScroll = Math.max(0, container.scrollHeight - clientHeight);
    const resolvedPage =
      resolvePageAtViewportPoint(
        container.getBoundingClientRect().top + clientHeight / 2,
        container
      ) ||
      resolveReaderPageAtViewport({
        pageRefsMap: pageRefsMap.current,
        pageCount: total,
        viewMode: viewModeRef.current,
        currentPage: windowPage || currentPageRef.current || 1,
        isVirtualScroll: false,
        scrollTop,
        scrollHeight: container.scrollHeight,
        clientHeight,
        fallbackRatio: maxScroll > 0 ? scrollTop / maxScroll : 0,
      });

    if (resolvedPage) {
      currentPageRef.current = resolvedPage;
      pdfRenderQueueRef.current?.setAnchorPage(resolvedPage);
      setCurrentPage((prev) => (prev !== resolvedPage ? resolvedPage : prev));
    }
    const dir = scrollMetricsRef.current.direction;
    setScrollDirection((prev) => (prev !== dir ? dir : prev));
    if (bottomPillTextRef.current) {
      bottomPillTextRef.current.textContent = `${currentPageRef.current || 1} / ${total}`;
    }
    if (pages.size > 0) {
      setVisiblePages((prev) => {
        if (prev.size === pages.size) {
          let identical = true;
          for (const p of pages) {
            if (!prev.has(p)) {
              identical = false;
              break;
            }
          }
          if (identical) return prev;
        }
        return pages;
      });
    }
  }, []);

  useEffect(() => {
    if (!pdfDoc || viewMode !== 'continuous') return undefined;
    const rafId = window.requestAnimationFrame(() => {
      commitSettledScrollState();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pdfDoc, pageCount, viewMode, zoom, rotation, viewportWidth, commitSettledScrollState]);

  const flushReadingProgress = useCallback(() => {
    const id = activeTab?.id;
    const total = Math.max(1, Number(pageCountRef.current) || 1);
    const page = clampPageNumber(currentPageRef.current || 1, total);
    if (id && pageCountRef.current > 0) {
      onPageChange?.(id, page, total);
    }
  }, [activeTab?.id, onPageChange]);

  const handleExitReaderWithFlush = useCallback(() => {
    autoSaveCtrlRef.current?.flushNow?.();
    flushReadingProgress();
    onExitReader?.();
  }, [flushReadingProgress, onExitReader]);

  // Sync currentPage back to App & IndexedDB (debounced on scroll + immediate flush on unmount)
  useEffect(() => {
    if (!activeTab?.id || !pageCount) return undefined;
    const timer = window.setTimeout(() => {
      onPageChange?.(activeTab.id, currentPage, pageCount);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [activeTab?.id, currentPage, pageCount, onPageChange]);

  useEffect(() => {
    return () => {
      flushReadingProgress();
    };
  }, [flushReadingProgress]);

  // Jump to specific page (also used by VerticalFastScroller and Outline drawer)
  const jumpToPage = useCallback(
    (targetPage, options = {}) => {
      const { skipScrollIntoView = false } = options;
      const total = Math.max(1, pageCount || 1);
      const clamped = clampPageNumber(targetPage, total);
      currentPageRef.current = clamped;
      pdfRenderQueueRef.current?.setAnchorPage(clamped);
      setCurrentPage(clamped);
      setVisiblePages(
        new Set(
          Array.from(
            { length: Math.min(total, clamped + 2) - Math.max(1, clamped - 2) + 1 },
            (_, i) => Math.max(1, clamped - 2) + i
          )
        )
      );
      if (viewMode === 'continuous' && !skipScrollIntoView) {
        const el = pageRefsMap.current.get(clamped);
        if (el) {
          el.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }
      showBottomPagePill(clamped, total);
    },
    [pageCount, viewMode, showBottomPagePill]
  );

  const handleMoveOrCopyLayerRow = useCallback(
    (rowId, { targetPage, copy = false } = {}) => {
      if (!rowId) return;
      const total = Math.max(1, pageCount || activeTab?.pageCount || 1);
      const dst = clampPageNumber(targetPage, total);
      const src = currentPage || 1;
      if (!copy && dst === src) return;

      commitAnnotations((prev) =>
        moveOrCopyLayerToPage(prev, {
          sourcePage: src,
          rowId,
          targetPage: dst,
          totalPages: total,
          copy,
        })
      );
      if (!copy && (rowId === selectedAnnotationId || rowId === INK_GROUP_LAYER_ID)) {
        setSelectedAnnotationId(null);
      }
      // Flush immediately to IndexedDB so cross-page transfer persists right away
      autoSaveCtrlRef.current?.flushNow?.();
      jumpToPage(dst);
      triggerHaptic(10);
      onNotify?.(
        copy
          ? lang === 'en'
            ? `Copied layer to page ${dst}`
            : `تم نسخ الطبقة إلى الصفحة ${dst}`
          : lang === 'en'
            ? `Moved layer to page ${dst}`
            : `تم نقل الطبقة إلى الصفحة ${dst}`,
        'success'
      );
    },
    [
      pageCount,
      activeTab?.pageCount,
      currentPage,
      commitAnnotations,
      selectedAnnotationId,
      jumpToPage,
      onNotify,
      lang,
    ]
  );

  // Unified Two-Stage Full-Screen Scroll Auto-Hide across PDF, DOCX, and PPTX (Portrait & Landscape):
  // Stage 1 (0ms -> 500ms): Immediately hide Android Status Bar & bottom white gesture bar (zero top gap)
  // Stage 2 (500ms later, even if scrolling stops): Smoothly hide both app top & bottom toolbars edge-to-edge
  const triggerTwoStageScrollAutoHide = useCallback(() => {
    if (isEditModeRef.current || isLaserModeRef.current || chromeModalOpenRef.current) {
      return;
    }
    if (!systemBarsHiddenRef.current) {
      systemBarsHiddenRef.current = true;
      setSystemBarsHidden(true);
      setSystemBarsVisible(false).catch(() => {});
    }
    if (chromeVisibleRef.current && !stage2HideTimerRef.current) {
      stage2HideTimerRef.current = window.setTimeout(() => {
        stage2HideTimerRef.current = null;
        if (!isEditModeRef.current && !chromeModalOpenRef.current) {
          setChromeVisible(false);
        }
      }, 500);
    }
  }, []);

  // Single-Tap toggles app top & bottom toolbars cleanly in/out of full-screen mode
  const toggleReaderToolbarsOnSingleTap = useCallback(() => {
    if (stage2HideTimerRef.current) {
      window.clearTimeout(stage2HideTimerRef.current);
      stage2HideTimerRef.current = null;
    }
    const nextVisible = !chromeVisibleRef.current;
    chromeVisibleRef.current = nextVisible;
    setChromeVisible(nextVisible);
    if (!nextVisible) {
      if (!systemBarsHiddenRef.current) {
        systemBarsHiddenRef.current = true;
        setSystemBarsHidden(true);
        setSystemBarsVisible(false).catch(() => {});
      }
    } else {
      if (systemBarsHiddenRef.current) {
        systemBarsHiddenRef.current = false;
        setSystemBarsHidden(false);
        setSystemBarsVisible(true).catch(() => {});
      }
    }
  }, []);

  // Always restore Android system bars & clear timers on reader close/unmount
  useEffect(() => {
    return () => {
      if (stage2HideTimerRef.current) {
        window.clearTimeout(stage2HideTimerRef.current);
        stage2HideTimerRef.current = null;
      }
      systemBarsHiddenRef.current = false;
      setSystemBarsVisible(true).catch(() => {});
    };
  }, []);

  // Smart Double-Tap Zoom: <= 1.05 -> 2.2x (220%), > 1.05 -> 1.0x (100%)
  const computeSmartDoubleTapZoom = useCallback((currentZoom) => {
    const z = Number(currentZoom) || 1.0;
    return z <= 1.05 ? 2.2 : 1.0;
  }, []);

  const doubleTapAnimRafRef = useRef(null);

  // Smooth 200ms cubic-bezier(0.22, 1, 0.36, 1) GPU focal-point double-tap zoom animation
  const animateZoomAroundPoint = useCallback(
    (targetScale, focalClientX, focalClientY, { showBadge = false } = {}) => {
      if (doubleTapAnimRafRef.current) {
        window.cancelAnimationFrame(doubleTapAnimRafRef.current);
        doubleTapAnimRafRef.current = null;
      }
      const container = scrollContainerRef.current;
      const wrapper = pagesWrapperRef.current;
      const goalScale = clampZoom(targetScale);
      const startScale = zoomRef.current;

      if (!container || !wrapper || Math.abs(goalScale - startScale) < 0.01) {
        commitZoomAroundPoint(goalScale, focalClientX, focalClientY, 0, 0, null, { showBadge });
        return;
      }

      const rect = container.getBoundingClientRect();
      const fx = Number.isFinite(focalClientX) ? focalClientX : rect.left + rect.width / 2;
      const fy = Number.isFinite(focalClientY) ? focalClientY : rect.top + rect.height / 2;
      const anchor = captureAnchorForPoint(fx, fy);
      const contentX = fx - rect.left + container.scrollLeft;
      const contentY = fy - rect.top + container.scrollTop;
      const startTs = performance.now();
      const durationMs = 200;

      if (showBadge) {
        showTransientZoomBadge(goalScale);
      }

      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTs) / durationMs));
        // Smooth exponential ease-out matching cubic-bezier(0.22, 1, 0.36, 1)
        const eased = rawT >= 1 ? 1 : 1 - Math.pow(1 - rawT, 3.6);
        const curScale = startScale + (goalScale - startScale) * eased;
        const relScale = curScale / startScale;
        const tx = contentX - contentX * relScale;
        const ty = contentY - contentY * relScale;

        wrapper.style.willChange = 'transform';
        wrapper.style.transformOrigin = '0 0';
        wrapper.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${curScale.toFixed(5)})`;

        if (rawT < 1) {
          doubleTapAnimRafRef.current = window.requestAnimationFrame(step);
        } else {
          doubleTapAnimRafRef.current = null;
          // Commit synchronously via flushSync inside commitZoomAroundPoint (clears transform & sets exact scroll in 1 frame)
          commitZoomAroundPoint(goalScale, fx, fy, 0, 0, anchor, { showBadge });
        }
      };

      doubleTapAnimRafRef.current = window.requestAnimationFrame(step);
    },
    [captureAnchorForPoint, commitZoomAroundPoint, showTransientZoomBadge]
  );

  useEffect(() => {
    return () => {
      if (doubleTapAnimRafRef.current) {
        window.cancelAnimationFrame(doubleTapAnimRafRef.current);
        doubleTapAnimRafRef.current = null;
      }
    };
  }, []);

  // Zero-state-update passive scroll tracking (120ms debounced idle commit for locked 60-120fps scrolling)
  const handleCanvasScroll = useCallback(() => {
    if (scrollSettleTimerRef.current) {
      window.clearTimeout(scrollSettleTimerRef.current);
    }
    scrollSettleTimerRef.current = window.setTimeout(() => {
      scrollSettleTimerRef.current = null;
      commitSettledScrollState();
    }, 120);

    if (scrollRafRef.current) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el) return;
      const top = el.scrollTop;
      const prevTop = scrollMetricsRef.current.scrollTop;
      const signedDelta = top - prevTop;
      if (Math.abs(signedDelta) > 2) {
        scrollMetricsRef.current.direction = signedDelta > 0 ? 'down' : 'up';
      }
      scrollMetricsRef.current.scrollTop = top;
      const clientHeight = Math.max(1, el.clientHeight || 1);
      const total = Math.max(1, pageCountRef.current || 1);

      if (viewModeRef.current === 'continuous' && pageRefsMap.current.size > 0) {
        const rect = el.getBoundingClientRect();
        const resolved = resolvePageAtViewportPoint(rect.top + clientHeight / 2, el);
        if (resolved && resolved !== currentPageRef.current) {
          currentPageRef.current = resolved;
          pdfRenderQueueRef.current?.setAnchorPage(resolved);
        }
      }

      if (!isLaserModeRef.current && !isScrubbingRef.current) {
        showBottomPagePill(currentPageRef.current, total);
      }

      if (!isEditModeRef.current && !isLaserModeRef.current) {
        const delta = Math.abs(top - lastScrollTopRef.current);
        if (delta > 6 && top > 12 && !chromeModalOpenRef.current) {
          triggerTwoStageScrollAutoHide();
          if (selectionStateRef.current) {
            setSelectionState(null);
          }
        }
      }
      lastScrollTopRef.current = top;
    });
  }, [commitSettledScrollState, showBottomPagePill, triggerTwoStageScrollAutoHide]);

  // Passive Touch Pinch & Ctrl/Cmd+Wheel Zoom (native single-finger inertial scroll preserved 100%)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return undefined;

    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();

      let session = wheelGestureRef.current;
      if (!session) {
        cancelInFlightPageRenders();
        const anchor = captureAnchorForPoint(e.clientX, e.clientY);
        if (!anchor) return;
        session = {
          baseZoom: zoomRef.current,
          targetZoom: zoomRef.current,
          liveRatio: 1,
          focalClientX: e.clientX,
          focalClientY: e.clientY,
          anchor,
        };
        wheelGestureRef.current = session;
      }

      const clampedDelta = Math.max(-100, Math.min(100, e.deltaY));
      const deltaFactor = Math.exp(-clampedDelta * 0.0025);
      const nextTarget = clampZoom(session.targetZoom * deltaFactor);
      const liveRatio = nextTarget / session.baseZoom;

      session.targetZoom = nextTarget;
      session.liveRatio = liveRatio;
      session.focalClientX = e.clientX;
      session.focalClientY = e.clientY;

      const focalX = e.clientX - session.anchor.containerLeft;
      const focalY = e.clientY - session.anchor.containerTop;
      const tx = focalX - session.anchor.contentX * liveRatio + session.anchor.startScrollLeft;
      const ty = focalY - session.anchor.contentY * liveRatio + session.anchor.startScrollTop;

      applyLiveGpuTransform(tx, ty, nextTarget);
      showTransientZoomBadge(nextTarget);

      if (wheelCommitTimerRef.current) window.clearTimeout(wheelCommitTimerRef.current);
      wheelCommitTimerRef.current = window.setTimeout(() => {
        const done = wheelGestureRef.current;
        wheelGestureRef.current = null;
        if (done) {
          commitZoomAroundPoint(
            done.targetZoom,
            done.focalClientX,
            done.focalClientY,
            0,
            0,
            done.anchor
          );
        }
      }, 120);
    };

    const onTouchStart = (e) => {
      if (isLaserModeRef.current) return;

      if (e.touches.length === 2) {
        if (pinchCommitTimerRef.current) window.clearTimeout(pinchCommitTimerRef.current);
        cancelInFlightPageRenders();

        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const startDist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY) || 1;
        const startMidX = (t0.clientX + t1.clientX) / 2;
        const startMidY = (t0.clientY + t1.clientY) / 2;
        const anchor = captureAnchorForPoint(startMidX, startMidY);
        if (!anchor) return;

        pinchGestureRef.current = {
          isZooming: true,
          startDist,
          baseZoom: zoomRef.current,
          liveRatio: 1,
          targetZoom: zoomRef.current,
          startMidX,
          startMidY,
          lastMidX: startMidX,
          lastMidY: startMidY,
          anchor,
        };
        lastTapRef.current = null;
      }
    };

    const onTouchMove = (e) => {
      if (isLaserModeRef.current) return;

      if (e.touches.length === 2 && pinchGestureRef.current) {
        // Prevent browser scroll/zoom from fighting our 2-finger focal pinch transform
        if (e.cancelable) e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const currentDist = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY) || 1;
        const currentMidX = (t0.clientX + t1.clientX) / 2;
        const currentMidY = (t0.clientY + t1.clientY) / 2;
        const g = pinchGestureRef.current;

        const targetZoom = clampZoom(g.baseZoom * (currentDist / g.startDist));
        const liveRatio = targetZoom / g.baseZoom;
        const panDx = currentMidX - g.startMidX;
        const panDy = currentMidY - g.startMidY;

        const tx = g.anchor.focalX - g.anchor.contentX * liveRatio + g.anchor.startScrollLeft + panDx;
        const ty = g.anchor.focalY - g.anchor.contentY * liveRatio + g.anchor.startScrollTop + panDy;

        g.targetZoom = targetZoom;
        g.liveRatio = liveRatio;
        g.lastMidX = currentMidX;
        g.lastMidY = currentMidY;

        applyLiveGpuTransform(tx, ty, targetZoom);
        showTransientZoomBadge(targetZoom);
      }
    };

    const onTouchEnd = (e) => {
      if (pinchGestureRef.current && e.touches.length < 2) {
        const g = pinchGestureRef.current;
        pinchGestureRef.current = null;
        lastPinchEndTimeRef.current = Date.now();
        suppressNextClickRef.current = true;
        const panDx = g.lastMidX - g.startMidX;
        const panDy = g.lastMidY - g.startMidY;

        if (pinchCommitTimerRef.current) window.clearTimeout(pinchCommitTimerRef.current);
        commitZoomAroundPoint(
          g.targetZoom,
          g.startMidX,
          g.startMidY,
          panDx,
          panDy,
          g.anchor
        );
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [
    applyLiveGpuTransform,
    cancelInFlightPageRenders,
    captureAnchorForPoint,
    commitZoomAroundPoint,
    showTransientZoomBadge,
  ]);

  // Unified Keyboard shortcuts in BOTH Reading & Edit Modes (Ctrl+Z, Ctrl+Y, Ctrl+C, Ctrl+V, Delete, Escape, +/-, Arrows, W/Q)
  useEffect(() => {
    const onKey = (e) => {
      const targetEl = e.target;
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const isEditableEl = (el) =>
        Boolean(
          el &&
            (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)
        );
      if (isEditableEl(targetEl) || isEditableEl(activeEl)) return;

      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        if (e.code === 'KeyW') {
          e.preventDefault();
          handleToggleModeRef.current?.();
          return;
        }
        if (e.code === 'KeyQ') {
          e.preventDefault();
          triggerHaptic(8);
          if (readerMode === 'edit' && !isOfficeDoc) {
            if (isLaserModeRef.current) {
              exitLaserMode();
            } else {
              enterLaserMode('edit');
            }
          } else if (laserActive) {
            exitLaserMode();
          } else {
            enterLaserMode('read');
          }
          return;
        }
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        const lower = e.key.toLowerCase();
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if (lower === 'y' || (lower === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (lower === 'c' && readerMode === 'edit' && selectedAnnotationId) {
          const target = currentAnnotations.find((a) => a.id === selectedAnnotationId);
          if (target) {
            e.preventDefault();
            handleCopyAnnotation(target);
            return;
          }
        }
        if (lower === 'v' && readerMode === 'edit' && clipboardItem) {
          e.preventDefault();
          handlePasteClipboard();
          return;
        }
      }

      if (
        readerMode === 'edit' &&
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedAnnotationId
      ) {
        const target = currentAnnotations.find((a) => a.id === selectedAnnotationId);
        if (target && !target.locked) {
          e.preventDefault();
          handleDeleteAnnotation(selectedAnnotationId);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (eyedropperActive) setEyedropperActive(false);
        else if (flattenConfirmState) setFlattenConfirmState(null);
        else if (layersSheetOpen) setLayersSheetOpen(false);
        else if (pageContextMenu) setPageContextMenu(null);
        else if (organizerOpen) setOrganizerOpen(false);
        else if (exportModalOpen) setExportModalOpen(false);
        else if (fileInfoOpen) setFileInfoOpen(false);
        else if (redoPopoverOpen) setRedoPopoverOpen(false);
        else if (tabDropdownOpen) setTabDropdownOpen(false);
        else if (moreMenuOpen) setMoreMenuOpen(false);
        else if (cropTargetId) setCropTargetId(null);
        else if (stampsSheetOpen) setStampsSheetOpen(false);
        else if (signatureSheetOpen) setSignatureSheetOpen(false);
        else if (selectionState) setSelectionState(null);
        else if (isLaserModeRef.current) exitLaserMode();
        else if (readerMode === 'edit' && selectedAnnotationId) setSelectedAnnotationId(null);
        else if (readerMode === 'edit') setReaderMode('read');
        else if (drawerOpen) setDrawerOpen(false);
        else if (toneOpen) setToneOpen(false);
        else if (searchOpen) setSearchOpen(false);
        else onExitReader?.();
      } else if (e.key === '+' || e.key === '=') {
        commitZoomAroundPoint(zoomRef.current + 0.25);
      } else if (e.key === '-') {
        commitZoomAroundPoint(zoomRef.current - 0.25);
      } else if (e.key === '0' && mod) {
        e.preventDefault();
        commitZoomAroundPoint(1.0);
      } else if (viewMode === 'single') {
        if (e.key === 'ArrowRight') {
          jumpToPage(isRtl ? currentPage - 1 : currentPage + 1);
        } else if (e.key === 'ArrowLeft') {
          jumpToPage(isRtl ? currentPage + 1 : currentPage - 1);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    readerMode,
    handleUndo,
    handleRedo,
    handleCopyAnnotation,
    handlePasteClipboard,
    handleDeleteAnnotation,
    currentAnnotations,
    clipboardItem,
    selectedAnnotationId,
    layersSheetOpen,
    flattenConfirmState,
    pageContextMenu,
    organizerOpen,
    exportModalOpen,
    fileInfoOpen,
    redoPopoverOpen,
    tabDropdownOpen,
    moreMenuOpen,
    cropTargetId,
    stampsSheetOpen,
    signatureSheetOpen,
    selectionState,
    laserActive,
    eyedropperActive,
    drawerOpen,
    toneOpen,
    searchOpen,
    onExitReader,
    viewMode,
    isRtl,
    currentPage,
    jumpToPage,
    commitZoomAroundPoint,
    isOfficeDoc,
    isXodoSmooth,
    getXodoBoundsInputs,
    enterLaserMode,
    exitLaserMode,
    cancelXodoTileRenders,
    stopXodoAnimations,
    writeXodoTransformNow,
    syncXodoPageAndVisibility,
    scheduleXodoTileRender,
  ]);

  // Register V2.9/V3.0 internal OS Edge-Back priority handler so Android/iOS swipe back steps cleanly
  useEffect(() => {
    if (!backHandlerRef) return undefined;
    backHandlerRef.current = () => {
      if (eyedropperActive) {
        setEyedropperActive(false);
        return true;
      }
      if (flattenConfirmState) {
        setFlattenConfirmState(null);
        return true;
      }
      if (layersSheetOpen) {
        setLayersSheetOpen(false);
        return true;
      }
      if (pageContextMenu) {
        setPageContextMenu(null);
        return true;
      }
      if (organizerOpen) {
        setOrganizerOpen(false);
        return true;
      }
      if (exportModalOpen) {
        setExportModalOpen(false);
        return true;
      }
      if (fileInfoOpen) {
        setFileInfoOpen(false);
        return true;
      }
      if (redoPopoverOpen) {
        setRedoPopoverOpen(false);
        return true;
      }
      if (tabDropdownOpen) {
        setTabDropdownOpen(false);
        return true;
      }
      if (moreMenuOpen) {
        setMoreMenuOpen(false);
        return true;
      }
      if (cropTargetId) {
        setCropTargetId(null);
        return true;
      }
      if (stampsSheetOpen) {
        setStampsSheetOpen(false);
        return true;
      }
      if (signatureSheetOpen) {
        setSignatureSheetOpen(false);
        return true;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
        return true;
      }
      if (toneOpen) {
        setToneOpen(false);
        return true;
      }
      if (searchOpen) {
        setSearchOpen(false);
        return true;
      }
      if (selectionState) {
        setSelectionState(null);
        return true;
      }
      if (isLaserModeRef.current) {
        exitLaserMode();
        return true;
      }
      if (readerMode === 'edit') {
        setReaderMode('read');
        setSelectedAnnotationId(null);
        return true;
      }
      // Flush any debounced annotations/edits & exact reading progress immediately before returning to Home
      autoSaveCtrlRef.current?.flushNow?.();
      flushReadingProgress();
      return false;
    };
    return () => {
      if (backHandlerRef) backHandlerRef.current = null;
    };
  }, [
    backHandlerRef,
    eyedropperActive,
    laserActive,
    layersSheetOpen,
    flattenConfirmState,
    pageContextMenu,
    organizerOpen,
    exportModalOpen,
    fileInfoOpen,
    redoPopoverOpen,
    tabDropdownOpen,
    moreMenuOpen,
    cropTargetId,
    stampsSheetOpen,
    signatureSheetOpen,
    drawerOpen,
    toneOpen,
    searchOpen,
    selectionState,
    readerMode,
  ]);

  // Text selection detection (active in Reading Mode AND Edit Markup Mode)
  const canSelectText = readerMode === 'read' || (readerMode === 'edit' && activeTool === 'markup');

  const captureTextSelection = useCallback(() => {
    if (!canSelectText) return;
    const sel = window.getSelection?.();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      return;
    }
    const text = sel.toString().trim();
    if (!text) return;

    const range = sel.getRangeAt(0);
    const commonNode =
      range.commonAncestorContainer.nodeType === 1
        ? range.commonAncestorContainer
        : range.commonAncestorContainer.parentElement;
    const pageEl = commonNode?.closest?.('[data-reader-page]');
    if (!pageEl) return;

    const pageNum = Number(pageEl.getAttribute('data-reader-page'));
    const pageRect = pageEl.getBoundingClientRect();
    if (!pageRect.width || !pageRect.height) return;

    const rawRects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 1 && r.height > 1
    );
    if (rawRects.length === 0) return;

    const normalizedRects = rawRects.map((r) => ({
      x: Math.max(0, Math.min(1, (r.left - pageRect.left) / pageRect.width)),
      y: Math.max(0, Math.min(1, (r.top - pageRect.top) / pageRect.height)),
      width: Math.max(0.01, Math.min(1, r.width / pageRect.width)),
      height: Math.max(0.01, Math.min(1, r.height / pageRect.height)),
    }));

    const bounds = range.getBoundingClientRect();
    setSelectionState({
      pageNumber: pageNum,
      text: text.slice(0, 400),
      rects: normalizedRects,
      anchor: {
        x: bounds.left + bounds.width / 2,
        y: bounds.top,
        bottom: bounds.bottom,
      },
    });
  }, [canSelectText]);

  // Mobile double-tap detection (strict 220ms separation so double-tap NEVER toggles toolbars)
  const handleViewportTouchEnd = (e) => {
    if (
      e.changedTouches.length === 1 &&
      e.touches.length === 0 &&
      !pinchGestureRef.current &&
      Date.now() - lastPinchEndTimeRef.current > 350 &&
      readerMode === 'read' &&
      !e.target.closest?.('[data-reader-floating-ui="true"]')
    ) {
      const touch = e.changedTouches[0];
      const now = Date.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        now - prev.time <= 220 &&
        Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y) <= 24
      ) {
        lastTapRef.current = null;
        if (clickToggleTimerRef.current) {
          window.clearTimeout(clickToggleTimerRef.current);
          clickToggleTimerRef.current = null;
        }
        lastDoubleTapTimeRef.current = now;
        suppressNextClickRef.current = true;
        const target = computeSmartDoubleTapZoom(zoomRef.current);
        animateZoomAroundPoint(target, touch.clientX, touch.clientY, { showBadge: false });
        return;
      }
      lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
    }

    if (canSelectText) {
      window.setTimeout(captureTextSelection, 60);
    }
  };

  // Desktop double-click zoom toggle (decoupled from toolbar visibility)
  const handleViewportDoubleClick = (e) => {
    if (readerMode === 'edit') return;
    if (e.target.closest?.('[data-reader-floating-ui="true"]')) return;
    if (e.target.closest?.('[data-reader-highlight="true"]')) return;
    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
      sel.removeAllRanges?.();
    }
    if (clickToggleTimerRef.current) {
      window.clearTimeout(clickToggleTimerRef.current);
      clickToggleTimerRef.current = null;
    }
    lastDoubleTapTimeRef.current = Date.now();
    setSelectionState(null);
    suppressNextClickRef.current = true;
    const target = computeSmartDoubleTapZoom(zoomRef.current);
    animateZoomAroundPoint(target, e.clientX, e.clientY, { showBadge: false });
  };

  const handleSaveMarkup = useCallback(
    (color, note = '', style = 'highlight') => {
      if (!selectionState || !activeTab?.id) return;
      const newMarkup = {
        id: makeAnnotationId('markup'),
        type: 'markup',
        pageNumber: selectionState.pageNumber,
        style: style || markupStyle || 'highlight',
        color,
        opacity: readerMode === 'edit' && activeTool === 'markup' ? opacity : 0.38,
        text: selectionState.text,
        note: note || '',
        rects: selectionState.rects,
        createdAt: Date.now(),
      };
      commitAnnotations((prev) => [...prev, newMarkup]);
      triggerHaptic(10);
      window.getSelection?.()?.removeAllRanges?.();
      setSelectionState(null);
      onNotify?.(t('readerNoteSaved'), 'success');
    },
    [
      selectionState,
      activeTab?.id,
      markupStyle,
      readerMode,
      activeTool,
      opacity,
      commitAnnotations,
      onNotify,
      t,
    ]
  );

  // Single tap on center canvas toggles floating chrome in Reading Mode only
  const handleCanvasClick = (e) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (Date.now() - lastDoubleTapTimeRef.current < 320) {
      return;
    }
    if (e.target.closest?.('[data-reader-floating-ui="true"]')) return;
    if (e.target.closest?.('[data-reader-highlight="true"]')) return;

    if (canSelectText) {
      const sel = window.getSelection?.();
      if (sel && !sel.isCollapsed && sel.toString().trim().length > 0) {
        captureTextSelection();
        return;
      }
    }

    if (selectionState) {
      setSelectionState(null);
      return;
    }

    if (readerMode === 'edit' || isLaserModeRef.current) {
      return;
    }

    if (toneOpen) {
      setToneOpen(false);
      return;
    }

    if (clickToggleTimerRef.current) {
      window.clearTimeout(clickToggleTimerRef.current);
      clickToggleTimerRef.current = null;
      return;
    }

    clickToggleTimerRef.current = window.setTimeout(() => {
      clickToggleTimerRef.current = null;
      if (Date.now() - lastDoubleTapTimeRef.current < 320) return;
      toggleReaderToolbarsOnSingleTap();
      showBottomPagePill(currentPageRef.current, pageCountRef.current);
    }, 220);
  };

  // In-document Arabic & English search across all pages (lazy cached)
  useEffect(() => {
    if (!searchOpen) return;
    searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!pdfDoc || !searchQuery.trim()) {
      setSearchMatches([]);
      setActiveMatchIdx(0);
      return undefined;
    }

    let cancelled = false;
    const runSearch = async () => {
      setSearchingText(true);
      try {
        const pageTexts = [];
        for (let p = 1; p <= pdfDoc.numPages; p += 1) {
          if (cancelled) return;
          if (!pageTextCacheRef.current.has(p)) {
            const page = await pdfDoc.getPage(p);
            const tc = await page.getTextContent();
            const joined = (tc.items || []).map((it) => it.str || '').join(' ');
            pageTextCacheRef.current.set(p, joined);
          }
          pageTexts.push({ pageNumber: p, text: pageTextCacheRef.current.get(p) || '' });
        }
        if (cancelled) return;
        const found = searchDocumentText(pageTexts, searchQuery);
        setSearchMatches(found);
        setActiveMatchIdx(0);
        if (found.length > 0) {
          jumpToPage(found[0].pageNumber);
        }
      } finally {
        if (!cancelled) setSearchingText(false);
      }
    };

    const timer = window.setTimeout(runSearch, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pdfDoc, searchQuery, jumpToPage]);

  const handleStepMatch = (delta) => {
    if (searchMatches.length === 0) return;
    const nextIdx = (activeMatchIdx + delta + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(nextIdx);
    jumpToPage(searchMatches[nextIdx].pageNumber);
  };

  const showTransientModePill = useCallback((label) => {
    setModePillLabel(label);
    if (modePillTimerRef.current) window.clearTimeout(modePillTimerRef.current);
    modePillTimerRef.current = window.setTimeout(() => {
      setModePillLabel(null);
    }, 1500);
  }, []);

  const applyPickedEyedropperColor = useCallback(
    (hex) => {
      if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return;
      const upper = hex.toUpperCase();
      const selItem = selectedAnnotationId
        ? currentAnnotations.find((a) => a.id === selectedAnnotationId)
        : null;
      if (activeTool === 'text' || selItem?.type === 'text') {
        setTextStyle((prev) => ({ ...prev, color: upper }));
        if (selItem?.type === 'text') {
          handleUpdateAnnotation({ ...selItem, color: upper });
        }
      } else if (activeTool === 'shape' || selItem?.type === 'shape') {
        setShapeStyle((prev) => ({ ...prev, strokeColor: upper }));
        if (selItem?.type === 'shape') {
          handleUpdateAnnotation({ ...selItem, strokeColor: upper });
        }
      } else {
        setActiveColor(upper);
      }
      triggerHaptic(10);
      onNotify?.(
        lang === 'en' ? `Picked color ${upper}` : `تم التقاط اللون ${upper}`,
        'success'
      );
    },
    [activeTool, selectedAnnotationId, currentAnnotations, handleUpdateAnnotation, lang, onNotify]
  );

  const handleStartEyedropper = useCallback(async () => {
    if (typeof window !== 'undefined' && typeof window.EyeDropper === 'function') {
      try {
        const dropper = new window.EyeDropper();
        const result = await dropper.open();
        if (result?.sRGBHex) {
          applyPickedEyedropperColor(result.sRGBHex);
        }
        return;
      } catch {
        // User cancelled or browser blocked; fall back gracefully
        return;
      }
    }
    setEyedropperActive(true);
  }, [applyPickedEyedropperColor]);

  const handleSampleCanvasColorAtPoint = useCallback(
    (clientX, clientY) => {
      if (!eyedropperActive) return false;
      const container = scrollContainerRef.current;
      if (!container) {
        setEyedropperActive(false);
        return true;
      }
      const canvases = Array.from(container.querySelectorAll('canvas'));
      for (const canvas of canvases) {
        const rect = canvas.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom &&
          canvas.width > 0 &&
          canvas.height > 0
        ) {
          try {
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            const px = Math.min(
              canvas.width - 1,
              Math.max(0, Math.floor(((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width))
            );
            const py = Math.min(
              canvas.height - 1,
              Math.max(0, Math.floor(((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height))
            );
            const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
            const hex =
              '#' +
              [r, g, b]
                .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
                .join('')
                .toUpperCase();
            applyPickedEyedropperColor(hex);
          } catch {
            // ignore tainted canvas
          }
          break;
        }
      }
      setEyedropperActive(false);
      return true;
    },
    [eyedropperActive, applyPickedEyedropperColor]
  );

  const handleToggleMode = () => {
    if (isOfficeDoc) return;
    triggerHaptic(10);
    setRedoPopoverOpen(false);
    setTabDropdownOpen(false);
    setMoreMenuOpen(false);
    setEyedropperActive(false);
    if (readerMode === 'read') {
      setLaserActive(false);
      setReaderMode('edit');
      setChromeVisible(true);
      setSearchOpen(false);
      setToneOpen(false);
      setDrawerOpen(false);
      setSelectionState(null);
      setSelectedAnnotationId(null);
      showTransientModePill(t('readerModeEditLabel'));
    } else {
      setReaderMode('read');
      setSelectedAnnotationId(null);
      setSignatureSheetOpen(false);
      setStampsSheetOpen(false);
      setCropTargetId(null);
      showTransientModePill(t('readerModeReadingLabel'));
    }
  };
  handleToggleModeRef.current = handleToggleMode;

  // Single Undo button with ~350ms Long-Press / Right-Click Redo Popover
  const handleUndoPointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    undoLongPressedRef.current = false;
    if (undoLongPressTimerRef.current) window.clearTimeout(undoLongPressTimerRef.current);
    if (!canRedo) return;
    undoLongPressTimerRef.current = window.setTimeout(() => {
      undoLongPressedRef.current = true;
      triggerHaptic(12);
      setRedoPopoverOpen(true);
    }, 350);
  };

  const clearUndoLongPress = () => {
    if (undoLongPressTimerRef.current) {
      window.clearTimeout(undoLongPressTimerRef.current);
      undoLongPressTimerRef.current = null;
    }
  };

  const handleUndoClick = () => {
    clearUndoLongPress();
    if (undoLongPressedRef.current) {
      undoLongPressedRef.current = false;
      return;
    }
    if (redoPopoverOpen) {
      setRedoPopoverOpen(false);
      return;
    }
    if (!canUndo) return;
    triggerHaptic(8);
    handleUndo();
  };

  const handleUndoContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    clearUndoLongPress();
    if (canRedo) {
      triggerHaptic(12);
      setRedoPopoverOpen((v) => !v);
    }
  };

  // Bookmark single tap = toggle bookmark; long-press (~380ms) or right-click = Bookmarks tab in TOC drawer
  const handleBookmarkPointerDown = (e) => {
    if (e.button && e.button !== 0) return;
    bookmarkLongPressedRef.current = false;
    if (bookmarkLongPressTimerRef.current) window.clearTimeout(bookmarkLongPressTimerRef.current);
    bookmarkLongPressTimerRef.current = window.setTimeout(() => {
      bookmarkLongPressedRef.current = true;
      triggerHaptic(12);
      setToneOpen(false);
      setDrawerInitialTab('bookmarks');
      setDrawerOpen(true);
    }, 380);
  };

  const clearBookmarkLongPress = () => {
    if (bookmarkLongPressTimerRef.current) {
      window.clearTimeout(bookmarkLongPressTimerRef.current);
      bookmarkLongPressTimerRef.current = null;
    }
  };

  const handleBookmarkClick = () => {
    clearBookmarkLongPress();
    if (bookmarkLongPressedRef.current) {
      bookmarkLongPressedRef.current = false;
      return;
    }
    triggerHaptic(10);
    handleToggleBookmarkWithHistory(currentPage);
  };

  if (!activeTab) return null;

  const isEditMode = readerMode === 'edit';
  const baseWidth = computeFitWidthTarget(viewportWidth);
  const pageTargetWidth = Math.round(baseWidth * zoom);
  const isCurrentBookmarked = currentBookmarks.some((bm) => bm.pageNumber === currentPage);
  const activeSearchPage = searchMatches[activeMatchIdx]?.pageNumber || null;

  const pagesToRender =
    viewMode === 'single'
      ? [currentPage]
      : Array.from({ length: Math.max(1, pageCount) }, (_, i) => i + 1);

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const isLightBackdrop =
    resolvedTheme === 'light' && paperTone !== 'oled-dark' && paperTone !== 'smart-dark';
  const isPdfLaserPresentation =
    !isOfficeDoc && ((!isEditMode && laserActive) || (isEditMode && activeTool === 'laser'));
  const headerVisible = !isPdfLaserPresentation && (isEditMode || chromeVisible);
  const isToolbarVisible = !isPdfLaserPresentation && (isEditMode ? activeTool !== 'laser' : chromeVisible);
  const pillOffsetPx = computeBottomPillOffsetPx({
    isToolbarVisible,
    toolbarHeight: bottomBarHeight,
    baseEdgePx: 16,
    gapAboveToolbarPx: 12,
  });

  // Measure active bottom toolbar height onto --reader-bottom-bar-height for synchronized pill riding
  useEffect(() => {
    if (isOfficeDoc || isPdfLaserPresentation || loading || loadError) return undefined;
    let ro = null;
    let rafId = null;

    const findFooter = () =>
      bottomDockRef.current ||
      readerRootRef.current?.querySelector('footer[data-testid="reader-bottom-dock"]') ||
      readerRootRef.current?.querySelector('footer[data-testid="edit-bottom-dock"]');

    const measure = () => {
      const footer = findFooter();
      if (!footer) return false;
      const style = typeof window !== 'undefined' ? window.getComputedStyle(footer) : null;
      const padBottom = style ? parseFloat(style.paddingBottom || '14') : 14;
      const safeExtra = Math.max(0, padBottom - 14);
      const h = Math.max(48, Math.round(footer.offsetHeight - safeExtra));
      setBottomBarHeight((prev) => (prev !== h ? h : prev));
      if (readerRootRef.current) {
        readerRootRef.current.style.setProperty('--reader-bottom-bar-height', `${h}px`);
      }
      return true;
    };

    const attachObserver = () => {
      const footer = findFooter();
      if (!footer) {
        rafId = window.requestAnimationFrame(attachObserver);
        return;
      }
      measure();
      if (typeof ResizeObserver === 'function') {
        ro = new ResizeObserver(() => measure());
        ro.observe(footer);
      }
    };

    attachObserver();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
    };
  }, [isEditMode, isOfficeDoc, isPdfLaserPresentation, loading, loadError, chromeVisible, activeTool]);

  const handleScrubStateChange = useCallback(
    (scrubbing) => {
      isScrubbingRef.current = Boolean(scrubbing);
      if (scrubbing) {
        hideBottomPagePill();
      } else {
        showBottomPagePill(currentPageRef.current, pageCountRef.current);
      }
    },
    [hideBottomPagePill, showBottomPagePill]
  );

  return (
    <div
      ref={readerRootRef}
      data-testid="focus-pdf-reader"
      data-no-ptr="true"
      data-paper-tone={paperTone}
      data-reader-mode={readerMode}
      data-zoom-mode={zoomMode}
      data-zoom-percent={Math.round(zoom * 100)}
      data-chrome-visible={chromeVisible ? 'true' : 'false'}
      style={{ '--reader-bottom-bar-height': `${bottomBarHeight}px` }}
      onPointerDown={() => {
        if (redoPopoverOpen) setRedoPopoverOpen(false);
        if (tabDropdownOpen) setTabDropdownOpen(false);
        if (moreMenuOpen) setMoreMenuOpen(false);
      }}
      className={`fixed inset-0 h-[100dvh] w-full z-[80] flex flex-col overflow-hidden transition-colors duration-200 ${
        isLightBackdrop ? 'bg-[#F8FAFC] text-[#09090B]' : 'bg-[#000000] text-white'
      }`}
    >
      <div className="relative z-10 flex-1 min-h-0 flex flex-col">
      {/* LOCKED-INSET GPU-COMPOSITED TOP HEADER BAR (never collapses paddingTop when status bar hides -> zero cutout jump) */}
      <header
        data-reader-floating-ui="true"
        data-testid="reader-top-bar"
        style={{
          transform: headerVisible ? 'translate3d(0, 0, 0)' : 'translate3d(0, -100%, 0)',
          opacity: headerVisible ? 1 : 0,
          transition: 'transform 180ms ease-out, opacity 180ms ease-out',
          willChange: 'transform, opacity',
        }}
        className={`fixed top-0 inset-x-0 z-[100] isolate ${
          headerVisible ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
      >
        <div
          style={{
            paddingTop: `${lockedTopInsetPx + 8}px`,
          }}
          className={`box-border h-auto min-h-[54px] pb-2.5 px-3 border-b flex items-center justify-between gap-2 ${
            isLightBackdrop
              ? 'bg-[#FFFFFF]/95 border-slate-200 text-slate-900'
              : 'bg-[#0A0A0A]/95 border-white/10 text-white'
          }`}
        >
          {/* Far Right (RTL leading): Simple Exit/Back button */}
          <button
            type="button"
            onClick={() => {
              autoSaveCtrlRef.current?.flushNow?.();
              handleExitReaderWithFlush();
            }}
            data-testid="reader-exit-btn"
            aria-label={t('back')}
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors active:scale-95 ${
              isLightBackdrop ? 'hover:bg-slate-100 text-slate-800' : 'hover:bg-white/10 text-white'
            }`}
          >
            <BackIcon className="w-5 h-5" />
          </button>

          {/* Center: Compact truncated filename + chevron dropdown + subtle non-intrusive Auto-Save Status */}
          <div
            className="relative flex-1 min-w-0 flex items-center justify-center gap-1.5"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              data-testid="reader-tab-dropdown-btn"
              onClick={() => {
                setRedoPopoverOpen(false);
                setMoreMenuOpen(false);
                setTabDropdownOpen((v) => !v);
              }}
              className={`max-w-full inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs sm:text-sm font-extrabold transition-colors ${
                isLightBackdrop
                  ? 'hover:bg-slate-100 text-slate-900'
                  : 'hover:bg-white/10 text-white'
              }`}
            >
              <span title={activeTab.name} className="truncate max-w-[145px] sm:max-w-[240px]">
                <bdi>{formatDisplayFilename(activeTab.name, 26)}</bdi>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 opacity-70 shrink-0 transition-transform duration-150 ${
                  tabDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Tier 1 Subtle Non-Intrusive Auto-Save Status Pill */}
            {saveStatus !== 'idle' && (
              <span
                data-testid="reader-autosave-status"
                role="status"
                aria-live="polite"
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold whitespace-nowrap shrink-0 transition-opacity duration-300 ${
                  saveStatus === 'saving'
                    ? 'bg-amber-500/15 text-amber-400'
                    : saveStatus === 'error'
                      ? 'bg-[#E52521]/20 text-[#E52521]'
                      : 'bg-emerald-500/15 text-emerald-400'
                }`}
              >
                {saveStatus === 'saving' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
                )}
                <span>
                  {saveStatus === 'saving'
                    ? t('autoSaveSaving')
                    : saveStatus === 'error'
                      ? t('autoSaveError')
                      : t('autoSaveSaved')}
                </span>
              </span>
            )}

            {tabDropdownOpen && (
              <div
                data-testid="reader-tab-dropdown-menu"
                className="absolute top-full mt-1.5 left-1/2 -translate-x-1/2 w-[270px] sm:w-[310px] rounded-2xl bg-[#111114] border border-white/15 shadow-2xl p-1.5 text-white z-50 animate-in fade-in zoom-in-95 duration-120"
              >
                <div className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-white/50 flex items-center justify-between">
                  <span>{t('readerTabsDropdown')}</span>
                  <span dir="ltr" className="font-mono">
                    {tabs.length}
                  </span>
                </div>
                <div className="max-h-60 overflow-y-auto space-y-1">
                  {tabs.map((tab) => {
                    const isActive = tab.id === activeTab.id;
                    const tabPage = isActive ? currentPage : tab.currentPage || 1;
                    const tabTotal = isActive ? pageCount || tab.pageCount || '?' : tab.pageCount || '?';
                    return (
                      <div
                        key={tab.id}
                        data-testid={`reader-tab-${tab.id}`}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl transition-colors ${
                          isActive
                            ? 'bg-[#E52521]/20 border border-[#E52521]/50 text-white'
                            : 'hover:bg-white/10 text-white/80'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectTab?.(tab.id);
                            setTabDropdownOpen(false);
                          }}
                          className="flex-1 min-w-0 text-start flex items-center gap-2"
                        >
                          <FileText className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
                          <span className="text-xs font-bold truncate">
                            <bdi>{formatDisplayFilename(tab.name, 26)}</bdi>
                          </span>
                          <span dir="ltr" className="text-[10px] font-mono text-white/55 shrink-0">
                            {tabPage}/{tabTotal}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid={`reader-close-tab-${tab.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCloseTabWithCleanup(tab.id);
                          }}
                          aria-label={t('close')}
                          className="w-6 h-6 rounded-lg hover:bg-white/15 flex items-center justify-center text-white/60 hover:text-white shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Left Control Cluster (RTL: center -> far-left = [Single Undo (Long-Press Redo), Laser/Eye ⇄ Pen, Three-Dot ⋮]) */}
          <div
            className="flex items-center gap-1 shrink-0"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {/* 1) Single Undo Button with crimson canRedo dot + Long-Press / Right-Click Floating Redo Popover */}
            {!isOfficeDoc && (
              <div className="relative">
                <button
                  type="button"
                  data-testid="reader-undo-btn"
                  aria-disabled={!canUndo && !canRedo}
                  onPointerDown={handleUndoPointerDown}
                  onPointerUp={clearUndoLongPress}
                  onPointerCancel={clearUndoLongPress}
                  onPointerLeave={clearUndoLongPress}
                  onClick={handleUndoClick}
                  onContextMenu={handleUndoContextMenu}
                  aria-label={t('readerUndoTooltip')}
                  title={t('readerUndoTooltip')}
                  className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-all active:scale-95 ${
                    canUndo
                      ? isLightBackdrop
                        ? 'text-slate-900 hover:bg-slate-100'
                        : 'text-white hover:bg-white/12'
                      : canRedo
                        ? isLightBackdrop
                          ? 'text-slate-500 hover:bg-slate-100'
                          : 'text-white/55 hover:bg-white/10'
                        : isLightBackdrop
                          ? 'text-slate-300'
                          : 'text-white/25'
                  }`}
                >
                  <Undo2 className="w-4 h-4" />
                  {canRedo && (
                    <span
                      data-testid="reader-redo-dot"
                      className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#E52521] ring-2 ring-[#0B0B0E]"
                    />
                  )}
                </button>

                {/* Floating Redo Popover directly underneath Undo */}
                {redoPopoverOpen && canRedo && (
                  <div
                    data-testid="reader-redo-popover"
                    className="absolute top-full mt-1.5 left-1/2 -translate-x-1/2 z-50 animate-in fade-in zoom-in-95 duration-120"
                  >
                    <button
                      type="button"
                      data-testid="reader-redo-btn"
                      onClick={() => {
                        triggerHaptic(10);
                        handleRedo();
                      }}
                      className="h-9 px-3 rounded-xl bg-[#141418] border border-[#E52521]/60 text-white shadow-2xl flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap hover:bg-[#E52521] transition-colors"
                    >
                      <Redo2 className="w-4 h-4" />
                      <span>{t('editRedo')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}



            {/* 1b) Vanishing Laser Pen quick toggle (Reading Mode & Office Viewers) */}
            {!isEditMode && (
              <button
                type="button"
                data-testid="reader-laser-toggle-btn"
                aria-pressed={laserActive}
                onClick={() => {
                  triggerHaptic(8);
                  if (laserActive) {
                    exitLaserMode();
                  } else {
                    enterLaserMode('read');
                  }
                }}
                aria-label={lang === 'en' ? 'Laser Pointer' : 'قلم الليزر'}
                title={lang === 'en' ? 'Laser Pointer' : 'قلم الليزر'}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all active:scale-95 ${
                  laserActive
                    ? 'bg-[#E52521] text-white shadow-md shadow-[#E52521]/40'
                    : isLightBackdrop
                      ? 'text-slate-700 hover:bg-slate-100'
                      : 'text-white/80 hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </button>
            )}

            {/* 2) Eye ⇄ Pen Mode Morph Button + 1.5s Transient Mode Label directly underneath (PDF only) */}
            {!isOfficeDoc && (
              <div className="relative">
                <button
                  type="button"
                  onClick={handleToggleMode}
                  data-testid="reader-mode-toggle"
                  aria-label={isEditMode ? t('readerModeEditLabel') : t('readerModeReadingLabel')}
                  title={isEditMode ? t('readerModeEditLabel') : t('readerModeReadingLabel')}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 active:scale-95 ${
                    isEditMode
                      ? 'bg-[#E52521] text-white shadow-md shadow-[#E52521]/35'
                      : isLightBackdrop
                        ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                        : 'bg-white/[0.07] text-white hover:bg-white/14'
                  }`}
                >
                  {isEditMode ? (
                    <Pencil className="w-4 h-4 transition-transform duration-200 scale-105" />
                  ) : (
                    <Eye className="w-4 h-4 transition-transform duration-200" />
                  )}
                </button>

                {modePillLabel && (
                  <div
                    data-testid="reader-mode-transient-pill"
                    className="absolute top-full mt-1.5 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-2.5 py-1 rounded-full bg-[#111114]/95 border border-[#E52521]/60 text-white text-[11px] font-extrabold whitespace-nowrap shadow-xl backdrop-blur-xl animate-in fade-in duration-150"
                  >
                    {modePillLabel}
                  </div>
                )}
              </div>
            )}

            {/* 3) Three-Dot File Actions Menu (⋮) at Far Left */}
            <div className="relative">
              <button
                type="button"
                data-testid="reader-more-menu-btn"
                onClick={() => {
                  setRedoPopoverOpen(false);
                  setTabDropdownOpen(false);
                  setMoreMenuOpen((v) => !v);
                }}
                aria-label={t('readerActionsTitle')}
                title={t('readerActionsTitle')}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors active:scale-95 ${
                  moreMenuOpen
                    ? 'bg-[#E52521]/20 text-[#E52521]'
                    : isLightBackdrop
                      ? 'hover:bg-slate-100 text-slate-800'
                      : 'hover:bg-white/10 text-white'
                }`}
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {moreMenuOpen && (
                <div
                  data-testid="reader-more-menu"
                  className={`absolute top-full mt-1.5 ${
                    isRtl ? 'left-0' : 'right-0'
                  } w-60 rounded-2xl bg-[#111114] border border-white/15 shadow-2xl p-1.5 text-white z-50 animate-in fade-in zoom-in-95 duration-120 space-y-0.5`}
                >
                  {!isOfficeDoc && (
                    <button
                      type="button"
                      data-testid="more-menu-export"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setExportModalOpen(true);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-start gap-2.5 text-xs font-bold text-start"
                    >
                      <Download className="w-4 h-4 text-[#E52521] shrink-0 mt-0.5" />
                      <span className="min-w-0">
                        <span className="block">{t('readerExportEmbeddedLabel')}</span>
                        <span className="block text-[10px] font-normal text-white/50 mt-0.5">
                          {t('readerAutoSavedSubtext')}
                        </span>
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="more-menu-download"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      onDownloadTab?.(activeTab);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                  >
                    <Share2 className="w-4 h-4 text-white/75 shrink-0" />
                    <span>{t('readerActionShare')}</span>
                  </button>

                  {!isOfficeDoc && (
                    <>
                      <div className="my-1 border-t border-white/10" />

                      {/* V3.0 Pro Actions */}
                      <button
                        type="button"
                        data-testid="more-menu-protect"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onOpenTabInTool?.('protect-pdf', activeTab);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                      >
                        <Lock className="w-4 h-4 text-[#E52521] shrink-0" />
                        <span>{t('moreMenuProtectUnlock')}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="more-menu-compare"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onOpenCompareMode?.({
                            ...activeTab,
                            password: tabPasswordRef.current?.[activeTab.id] || undefined,
                          });
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                      >
                        <Columns2 className="w-4 h-4 text-[#E52521] shrink-0" />
                        <span>{t('moreMenuCompare')}</span>
                      </button>

                      <div className="my-1 border-t border-white/10" />

                      {/* Screen Rotation Mode ("وضع تدوير الشاشة") */}
                      <div className="px-3 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-white/90">
                          <span className="flex items-center gap-2">
                            <RotateCw className="w-4 h-4 text-[#E52521]" />
                            <span>{t('readerScreenRotationMode')}</span>
                          </span>
                          <button
                            type="button"
                            data-testid="more-menu-rotate-view"
                            onClick={() => setRotation((r) => (r + 90) % 360)}
                            className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-mono font-bold text-white"
                            title={t('readerActionRotate')}
                          >
                            {rotation}°
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {[
                            { id: 'auto', label: t('readerOrientationAuto') },
                            { id: 'portrait', label: t('readerOrientationPortrait') },
                            { id: 'landscape', label: t('readerOrientationLandscape') },
                          ].map((mode) => {
                            const active = screenOrientationMode === mode.id;
                            return (
                              <button
                                key={mode.id}
                                type="button"
                                data-testid={`orientation-mode-${mode.id}`}
                                onClick={async () => {
                                  setScreenOrientationMode(mode.id);
                                  try {
                                    if (mode.id === 'auto') {
                                      if (typeof screen?.orientation?.unlock === 'function') {
                                        screen.orientation.unlock();
                                      }
                                    } else if (mode.id === 'portrait') {
                                      if (typeof screen?.orientation?.lock === 'function') {
                                        await screen.orientation.lock('portrait-primary').catch(() => {});
                                      }
                                      setRotation(0);
                                    } else if (mode.id === 'landscape') {
                                      if (typeof screen?.orientation?.lock === 'function') {
                                        await screen.orientation.lock('landscape-primary').catch(() => {});
                                      }
                                      setRotation(90);
                                    }
                                  } catch {
                                    // unsupported on desktop/browser
                                  }
                                  triggerHaptic(8);
                                }}
                                className={`py-1.5 rounded-lg text-[10px] font-extrabold text-center transition-all ${
                                  active
                                    ? 'bg-[#E52521] text-white shadow-sm'
                                    : 'bg-white/5 hover:bg-white/12 text-white/75'
                                }`}
                              >
                                {mode.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Auto-Crop Margins ("الهوامش") */}
                      <button
                        type="button"
                        data-testid="more-menu-autocrop"
                        onClick={() => {
                          handleToggleAutoCrop();
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-xs font-bold text-start"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Crop className="w-4 h-4 text-[#E52521] shrink-0" />
                          <span className="truncate">{t('readerAutoCropMenuLabel')}</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                          autoCropMargins ? 'bg-[#E52521] text-white' : 'bg-white/10 text-white/60'
                        }`}>
                          {autoCropMargins ? t('readerActiveBadge') : t('off') || 'Off'}
                        </span>
                      </button>

                      {/* Table of Contents & Bookmarks ("الفهرست") */}
                      <button
                        type="button"
                        data-testid="more-menu-toc"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setDrawerInitialTab('outline');
                          setDrawerOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                      >
                        <ListTree className="w-4 h-4 text-white/75 shrink-0" />
                        <span>{t('readerTocBookmarksMenuLabel')}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="more-menu-viewmode"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setViewMode((m) => (m === 'continuous' ? 'single' : 'continuous'));
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                      >
                        <ScrollText className="w-4 h-4 text-white/75 shrink-0" />
                        <span>
                          {viewMode === 'continuous'
                            ? t('readerActionSinglePage')
                            : t('readerActionContinuous')}
                        </span>
                      </button>

                      <button
                        type="button"
                        data-testid="more-menu-outline"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setDrawerInitialTab('outline');
                          setDrawerOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                      >
                        <BookOpen className="w-4 h-4 text-white/75 shrink-0" />
                        <span>{t('readerDrawerOutline')}</span>
                      </button>

                      <button
                        type="button"
                        data-testid="more-menu-layers"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setLayersSheetOpen(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 text-xs font-bold text-start"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Layers className="w-4 h-4 text-[#E11D48] shrink-0" />
                          <span className="truncate">
                            {lang === 'en' ? 'Page Layers' : 'طبقات الصفحة'}
                          </span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#E11D48]/20 text-[#FB7185] border border-[#E11D48]/30 text-[10px] font-extrabold tabular-nums shrink-0">
                          {currentPageLayerCount}
                        </span>
                      </button>

                      <div className="my-1 border-t border-white/10" />

                      <button
                        type="button"
                        data-testid="more-menu-flatten-all"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          if (currentAnnotations.length === 0) {
                            onNotify?.(t('flattenNoItemsToast'), 'info');
                          } else {
                            setFlattenConfirmState({ mode: 'all' });
                          }
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-amber-500/15 flex items-center gap-2.5 text-xs font-extrabold text-amber-300 text-start"
                      >
                        <Layers className="w-4 h-4 shrink-0" />
                        <span>{t('readerFlattenAll')}</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    data-testid="more-menu-file-info"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setFileInfoOpen(true);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-xs font-bold text-start"
                  >
                    <Info className="w-4 h-4 text-white/75 shrink-0" />
                    <span>{t('readerFileInfo')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* In-Document Search Bar (docked neatly under slim header when open) */}
        {searchOpen && (
          <div
            data-testid="reader-search-bar"
            className="px-3 py-2 bg-[#111114]/96 border-b border-white/10 text-white flex items-center gap-2 max-w-full"
          >
            <Search className="w-4 h-4 text-[#E52521] shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleStepMatch(e.shiftKey ? -1 : 1);
                if (e.key === 'Escape') setSearchOpen(false);
              }}
              placeholder={t('readerSearchPlaceholder')}
              data-testid="reader-search-input"
              className="flex-1 min-w-0 h-8 bg-transparent text-xs sm:text-sm text-white placeholder:text-white/45 focus:outline-none"
            />
            {searchingText ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-white/60 shrink-0" />
            ) : searchQuery.trim() ? (
              <span
                dir="ltr"
                data-testid="reader-search-count"
                className="text-[11px] font-mono text-white/70 tabular-nums shrink-0"
              >
                {searchMatches.length > 0
                  ? `${activeMatchIdx + 1}/${searchMatches.length}`
                  : t('readerNoMatches')}
              </span>
            ) : null}
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => handleStepMatch(-1)}
                data-testid="reader-search-prev"
                className="w-7 h-7 rounded-lg hover:bg-white/10 disabled:opacity-30 flex items-center justify-center"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={searchMatches.length === 0}
                onClick={() => handleStepMatch(1)}
                data-testid="reader-search-next"
                className="w-7 h-7 rounded-lg hover:bg-white/10 disabled:opacity-30 flex items-center justify-center"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
                aria-label={t('close')}
                className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-white/60 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* V3.0 Part 2 Non-Intrusive Quick-Open "Save to Vault" Pill (external PDFs not duplicated yet) */}
        {activeTab.isQuickOpen && onSaveQuickOpenToVault && (
          <div
            data-reader-floating-ui="true"
            className="px-3 py-1.5 bg-[#0E0E12]/92 border-b border-white/10 flex items-center justify-center"
          >
            <button
              type="button"
              data-testid="quickopen-save-vault-btn"
              onClick={() => onSaveQuickOpenToVault(activeTab.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E52521]/18 hover:bg-[#E52521] border border-[#E52521]/50 text-white text-[11px] font-extrabold transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5 shrink-0" />
              <span>{t('quickOpenSaveToVault')}</span>
            </button>
          </div>
        )}
      </header>

      {/* V2.8 Transient Zoom Badge (1s auto-fade, DOM-updated via ref for zero React re-renders during zoom) */}
      <div
        ref={zoomBadgeRef}
        data-reader-floating-ui="true"
        data-testid="reader-zoom-badge"
        data-visible="false"
        aria-live="polite"
        dir="ltr"
        style={{ top: 'var(--ap-floating-pill-top)', opacity: 0 }}
        className="fixed left-1/2 -translate-x-1/2 z-40 pointer-events-none px-3 py-1 rounded-full bg-[#111114]/95 border border-white/15 text-white text-xs font-extrabold font-mono tabular-nums shadow-xl transition-opacity duration-200"
      >
        {Math.round(zoom * 100)}%
      </div>

      {/* Mobile-Safe Eyedropper Sampling Banner */}
      {eyedropperActive && (
        <div
          data-reader-floating-ui="true"
          data-testid="eyedropper-active-banner"
          style={{ top: 'var(--ap-floating-pill-top)' }}
          className="fixed left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-[#111114] border border-[#E52521]/70 text-white text-xs font-extrabold shadow-2xl flex items-center gap-2"
        >
          <Pipette className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
          <span className="whitespace-nowrap">
            {lang === 'en' ? 'Tap anywhere on the page to pick a color' : 'انقر على أي نقطة في الصفحة لالتقاط لونها'}
          </span>
          <button
            type="button"
            onClick={() => setEyedropperActive(false)}
            className="w-5 h-5 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
            aria-label={t('close')}
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* MAIN DOCUMENT VIEWPORT (Universal PDF + DOCX + PPTX + Vanishing Laser Overlay) */}
      <div className="relative z-0 flex-1 min-h-0 flex flex-col overflow-hidden">
        {isOfficeDoc ? (
          <Suspense
            fallback={
              <div className="flex-1 flex flex-col items-center justify-center gap-3 text-white/70">
                <Loader2 className="w-8 h-8 animate-spin text-[#E52521]" />
                <p className="text-xs font-bold">{t('readerLoadingDoc')}</p>
              </div>
            }
          >
            {activeDocType === 'docx' ? (
              <DocxDocumentViewer
                bytes={activeTab.bytes}
                fileName={activeTab.name}
                paperTone={paperTone}
                searchQuery={searchOpen ? searchQuery : ''}
                laserActive={laserActive}
                laserColor={laserColor}
                stylusOnly={palmRejectionEnabled}
                chromeVisible={chromeVisible}
                lockedTopInsetPx={lockedTopInsetPx}
                onScrollAutoHide={triggerTwoStageScrollAutoHide}
                onSingleTapToggle={toggleReaderToolbarsOnSingleTap}
                onToggleLaser={() => setLaserActive((v) => !v)}
                onSelectLaserColor={setLaserColor}
                onNotify={onNotify}
              />
            ) : (
              <PptxDocumentViewer
                docKey={activeTab.id || activeTab.name}
                bytes={activeTab.bytes}
                fileName={activeTab.name}
                initialSlide={activeTab.currentPage || 1}
                paperTone={paperTone}
                searchQuery={searchOpen ? searchQuery : ''}
                laserActive={laserActive}
                laserColor={laserColor}
                stylusOnly={palmRejectionEnabled}
                chromeVisible={chromeVisible}
                lockedTopInsetPx={lockedTopInsetPx}
                onChromeVisibleChange={setChromeVisible}
                onScrollAutoHide={triggerTwoStageScrollAutoHide}
                onSingleTapToggle={toggleReaderToolbarsOnSingleTap}
                onToggleLaser={() => setLaserActive((v) => !v)}
                onSelectLaserColor={setLaserColor}
                onPageCountResolved={(n) => {
                  if (n > 0) {
                    pageCountRef.current = n;
                    setPageCount(n);
                  }
                }}
                onSlideChange={(slide, total) => {
                  currentPageRef.current = slide;
                  pageCountRef.current = total;
                  setCurrentPage(slide);
                  setPageCount(total);
                  if (activeTab?.id && total > 0) {
                    onPageChange?.(activeTab.id, slide, total);
                  }
                }}
                onNotify={onNotify}
              />
            )}
          </Suspense>
        ) : (
          <>
            {/* FLOATING PAPER CANVAS (strict dir="ltr" + pure native inertial scrolling) */}
            <div
              ref={scrollContainerRef}
              dir="ltr"
              data-pdf-scroll-container="true"
              onScroll={handleCanvasScroll}
              onClick={(e) => {
                if (eyedropperActive) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSampleCanvasColorAtPoint(e.clientX, e.clientY);
                  return;
                }
                handleCanvasClick(e);
              }}
              onDoubleClick={handleViewportDoubleClick}
              onMouseUp={captureTextSelection}
              onTouchEnd={handleViewportTouchEnd}
              style={{
                WebkitOverflowScrolling: 'touch',
                touchAction: isEditMode ? undefined : zoom > 1.02 ? 'pan-x pan-y' : 'pan-y',
                scrollBehavior: 'auto',
                scrollSnapType: 'none',
              }}
              data-testid="reader-canvas-viewport"
              className={`flex-1 no-scrollbar p-0 overflow-auto overscroll-contain ${
                eyedropperActive ? 'cursor-crosshair' : ''
              }`}
            >
              {loading ? (
                <div
                  dir={isRtl ? 'rtl' : 'ltr'}
                  className="h-full min-h-[60vh] flex flex-col items-center justify-center gap-3 text-white/70 px-4"
                >
                  <Loader2 className="w-8 h-8 animate-spin text-[#E52521]" />
                  <p className="text-xs font-bold">{t('readerLoadingDoc')}</p>
                </div>
              ) : loadError ? (
                <div
                  dir={isRtl ? 'rtl' : 'ltr'}
                  className="h-full min-h-[60vh] flex flex-col items-center justify-center gap-3 text-center max-w-sm mx-auto px-4"
                >
                  <AlertCircle className="w-8 h-8 text-[#E52521]" />
                  <p className="text-sm font-bold">{loadError}</p>
                  <button
                    type="button"
                    onClick={onExitReader}
                    className="px-4 py-2 rounded-xl bg-[#E52521] text-white text-xs font-bold"
                  >
                    {t('back')}
                  </button>
                </div>
              ) : (
                <div
                  ref={pagesSizerRef}
                  dir="ltr"
                  style={{
                    position: 'relative',
                    width:
                      zoom > 1.005 && baseStageSize.width > 0
                        ? `${Math.round(baseStageSize.width * zoom)}px`
                        : '100%',
                    height:
                      zoom > 1.005 && baseStageSize.height > 0
                        ? `${Math.round(baseStageSize.height * zoom)}px`
                        : 'auto',
                    minHeight: '100%',
                  }}
                >
                <div
                  ref={pagesWrapperRef}
                  dir="ltr"
                  data-testid="reader-pages-wrapper"
                  style={{
                    transformOrigin: '0 0',
                    transform: `translate3d(0px, 0px, 0) scale(${zoom})`,
                    willChange: 'transform',
                    backfaceVisibility: 'hidden',
                    width:
                      zoom > 1.005 && baseStageSize.width > 0
                        ? `${baseStageSize.width}px`
                        : '100%',
                    paddingTop: `${lockedTopInsetPx + 66}px`,
                  }}
                  className={`relative flex flex-col items-center gap-4 px-2.5 sm:px-6 min-h-full ${
                    isEditMode
                      ? 'pb-[calc(10rem+env(safe-area-inset-bottom,0px))]'
                      : 'pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))]'
                  }`}
                >
                  {pagesToRender.map((pageNum) => {
                    const pageAnnotations = annotationsByPage.get(pageNum) || EMPTY_ANNOTATIONS;
                    const lookAhead = scrollDirection === 'down' ? 4 : 2;
                    const lookBehind = scrollDirection === 'up' ? 4 : 2;
                    const shouldRender =
                      viewMode === 'single'
                        ? pageNum === currentPage
                        : pageNum >= currentPage - lookBehind && pageNum <= currentPage + lookAhead;
                    const shouldPrefetchPreview =
                      viewMode === 'single'
                        ? pageNum === currentPage
                        : pageNum >= currentPage - (lookBehind + 2) &&
                          pageNum <= currentPage + (lookAhead + 2);

                    return (
                      <ReaderPageCanvas
                        key={`${activeTab.id}-p-${pageNum}`}
                        pdfDoc={pdfDoc}
                        docKey={activeTab.id}
                        nativePath={activeTab.nativePath || null}
                        pageCache={pdfPageCacheRef.current}
                        renderQueue={pdfRenderQueueRef.current}
                        pageNumber={pageNum}
                        targetWidth={baseWidth}
                        baseTargetWidth={baseWidth}
                        defaultAspectRatio={defaultPageMetrics.aspectRatio}
                        defaultBaseWidth={defaultPageMetrics.baseWidth}
                        zoomScale={1}
                        zoomMode={zoomMode}
                        tileRenderSpec={null}
                        rotation={rotation}
                        paperTone={paperTone}
                        autoCropMargins={autoCropMargins}
                        shouldRender={shouldRender}
                        shouldPrefetchPreview={shouldPrefetchPreview}
                        renderEpoch={renderEpoch}
                        palmRejectionEnabled={palmRejectionEnabled}
                        annotations={pageAnnotations}
                        editMode={isEditMode}
                        activeTool={activeTool}
                        penMode={penMode}
                        activeColor={activeColor}
                        strokeWidth={strokeWidth}
                        opacity={opacity}
                        textStyle={textStyle}
                        shapeStyle={shapeStyle}
                        angleSnap={angleSnap}
                        snapEnabled={snapEnabled}
                        customFonts={customFonts}
                        autoEditTextId={autoEditTextId}
                        selectedId={selectedAnnotationId}
                        searchQuery={searchOpen ? searchQuery : ''}
                        isActiveSearchPage={activeSearchPage === pageNum}
                        onPageMeasured={handlePageMeasured}
                        onSelectAnnotation={setSelectedAnnotationId}
                        onAddAnnotation={handleAddAnnotation}
                        onUpdateAnnotation={handleUpdateAnnotation}
                        onDeleteAnnotation={handleDeleteAnnotation}
                        onDuplicateAnnotation={handleDuplicateAnnotation}
                        onCopyAnnotation={handleCopyAnnotation}
                        onReorderLayer={handleReorderLayer}
                        onToggleLock={handleToggleLock}
                        onFlattenAnnotation={(item) => setFlattenConfirmState({ mode: 'single', item })}
                        onPageContextMenu={handleOpenPageContextMenu}
                        onConsumedAutoEdit={() => setAutoEditTextId(null)}
                        registerPageRef={registerPageRef}
                        registerRenderCancel={registerRenderCancel}
                        registerTileCancel={registerTileCancel}
                      />
                    );
                  })}
                </div>
                </div>
              )}
            </div>

            {/* Ephemeral Vanishing Presentation Laser Canvas Overlay (Read Mode & Edit Laser Tool) */}
            <LaserOverlayCanvas
              active={(!isEditMode && laserActive) || (isEditMode && activeTool === 'laser')}
              color={laserColor}
              stylusOnly={palmRejectionEnabled}
              scrollContainerRef={scrollContainerRef}
              onExternalPan={handleLaserExternalPan}
            />
          </>
        )}
      </div>

      {/* V3.0 Right-Edge Vertical Fast-Scroller Thumb (compact edge grip; badge ONLY on active drag) */}
      {!isOfficeDoc && !loading && !loadError && !isPdfLaserPresentation && (
        <VerticalFastScroller
          scrollContainerRef={scrollContainerRef}
          pageRefsMap={pageRefsMap}
          currentPage={currentPage}
          pageCount={pageCount}
          viewMode={viewMode}
          isEditMode={isEditMode}
          onScrubPage={jumpToPage}
          onScrubStateChange={handleScrubStateChange}
          isVirtualScroll={false}
          getVirtualScrollMetrics={getXodoVirtualScrollMetrics}
          onVirtualScrollTo={handleXodoVirtualScrollTo}
          onVirtualScrubEnd={handleXodoVirtualScrubEnd}
          virtualScrollSyncRef={fastScrollerSyncRef}
        />
      )}

      {/* Xodo-Style Bottom-Right Floating Page Indicator Pill (2000ms auto-hide + synced vertical ride with bottom toolbar) */}
      {!isOfficeDoc && !loading && !loadError && pageCount > 0 && !isPdfLaserPresentation && (
        <div
          ref={(node) => {
            bottomPillRef.current = node;
            if (node) {
              const vis = bottomPillVisibleRef.current;
              node.dataset.visible = vis ? 'true' : 'false';
              node.style.opacity = vis ? '1' : '0';
              node.style.pointerEvents = vis ? 'auto' : 'none';
              const inner = node.firstElementChild;
              if (inner) {
                inner.style.transform = vis ? 'scale(1)' : 'scale(0.95)';
              }
            }
          }}
          dir="ltr"
          data-reader-floating-ui="true"
          data-testid="reader-bottom-page-pill"
          aria-live="polite"
          style={{
            right: '16px',
            bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
            '--pill-y': `${pillOffsetPx}px`,
            transform: 'translate3d(0, var(--pill-y, 0px), 0)',
            transition:
              'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 250ms ease',
            willChange: 'transform, opacity',
          }}
          className="fixed z-30 select-none"
        >
          <span
            ref={bottomPillTextRef}
            className={`inline-flex items-center justify-center rounded-full px-3.5 py-1.5 text-xs font-semibold tabular-nums shadow-lg backdrop-blur-md transition-transform duration-[180ms] ${
              isLightBackdrop
                ? 'bg-white/95 text-[#09090B] border border-black/10'
                : 'bg-[#141418]/95 text-white border border-white/10'
            }`}
          >
            {currentPageRef.current || currentPage} / {pageCount}
          </span>
        </div>
      )}
      </div>

      {/* Single-Page Mode Floating Left/Right Page Steppers */}
      {!isOfficeDoc && !loading && !loadError && viewMode === 'single' && pageCount > 1 && !isPdfLaserPresentation && (chromeVisible || isEditMode) && (
        <div
          data-reader-floating-ui="true"
          className="fixed top-1/2 -translate-y-1/2 inset-x-3 pointer-events-none z-30 flex items-center justify-between"
        >
          <button
            type="button"
            disabled={isRtl ? currentPage >= pageCount : currentPage <= 1}
            onClick={() => jumpToPage(isRtl ? currentPage + 1 : currentPage - 1)}
            className="pointer-events-auto w-10 h-10 rounded-full bg-[#111114]/85 border border-white/15 text-white disabled:opacity-25 flex items-center justify-center backdrop-blur-md shadow-xl"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={isRtl ? currentPage <= 1 : currentPage >= pageCount}
            onClick={() => jumpToPage(isRtl ? currentPage - 1 : currentPage + 1)}
            className="pointer-events-auto w-10 h-10 rounded-full bg-[#111114]/85 border border-white/15 text-white disabled:opacity-25 flex items-center justify-center backdrop-blur-md shadow-xl"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}

      {/* V3.0 CLEAN 4-ICON BOTTOM READING BAR (Xodo 200ms opacity + 8px micro-slide, zero layout shift) */}
      {!isEditMode && !isOfficeDoc && !laserActive && (
        <footer
          ref={bottomDockRef}
          data-reader-floating-ui="true"
          data-testid="reader-bottom-dock"
          style={{
            paddingBottom: 'max(calc(env(safe-area-inset-bottom, 0px) + 10px), 14px)',
            transition:
              'opacity 200ms cubic-bezier(0.2, 0, 0, 1), transform 200ms cubic-bezier(0.2, 0, 0, 1)',
          }}
          className={`fixed bottom-0 inset-x-0 z-40 px-3 sm:px-6 pt-2 flex flex-col items-center gap-2 pointer-events-none will-change-[opacity,transform] ${
            chromeVisible
              ? 'translate-y-0 opacity-100'
              : 'translate-y-2 opacity-0'
          }`}
        >

          {toneOpen && (
            <div className={chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'}>
              <PaperTonePopover
                open={toneOpen}
                paperTone={paperTone}
                onSelectTone={handleSelectTone}
                onClose={() => setToneOpen(false)}
              />
            </div>
          )}

          {/* 4-Icon Reading Dock Pill: Page Grid | Display/Tone | Search | Bookmark */}
          <div
            data-testid="reader-dock-pill"
            className={`${chromeVisible ? 'pointer-events-auto' : 'pointer-events-none'} rounded-2xl bg-[#0A0A0A]/95 border border-white/14 shadow-[0_14px_40px_rgba(0,0,0,0.65)] px-1.5 py-1.5 grid grid-cols-4 gap-0.5 text-white w-full max-w-[388px]`}
          >
            {/* 1. Page Grid (Pro Page Organizer Grid) */}
            <button
              type="button"
              data-testid="dock-grid-btn"
              onClick={() => {
                setToneOpen(false);
                setOrganizerOpen(true);
              }}
              className="py-1.5 px-1 rounded-xl hover:bg-white/10 flex flex-col items-center justify-center gap-1 transition-colors"
            >
              <LayoutGrid className="w-4 h-4 text-[#E52521]" />
              <span className="text-[10px] font-extrabold whitespace-nowrap leading-tight">
                {t('readerPageGrid')}
              </span>
            </button>

            {/* 2. Display / Paper Tone */}
            <button
              type="button"
              data-testid="dock-tone-btn"
              onClick={() => setToneOpen((v) => !v)}
              className={`py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                toneOpen || paperTone !== 'original'
                  ? 'bg-[#E52521]/20 text-[#E52521]'
                  : 'text-white/85 hover:bg-white/10'
              }`}
            >
              <SunMoon className="w-4 h-4" />
              <span className="text-[10px] font-extrabold whitespace-nowrap leading-tight">
                {t('readerDisplayTone')}
              </span>
            </button>

            {/* 3. In-Document Search */}
            <button
              type="button"
              data-testid="dock-search-btn"
              onClick={() => {
                setToneOpen(false);
                setSearchOpen((v) => !v);
              }}
              className={`py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                searchOpen
                  ? 'bg-[#E52521] text-white'
                  : 'text-white/85 hover:bg-white/10'
              }`}
            >
              <Search className="w-4 h-4" />
              <span className="text-[10px] font-extrabold whitespace-nowrap leading-tight">
                {lang === 'ar' ? 'بحث' : 'Search'}
              </span>
            </button>

            {/* 4. Bookmark (tap toggles bookmark; long-press / right-click opens Saved Bookmarks drawer) */}
            <button
              type="button"
              data-testid="dock-bookmark-btn"
              aria-pressed={isCurrentBookmarked}
              onPointerDown={handleBookmarkPointerDown}
              onPointerUp={clearBookmarkLongPress}
              onPointerCancel={clearBookmarkLongPress}
              onPointerLeave={clearBookmarkLongPress}
              onClick={handleBookmarkClick}
              onContextMenu={(e) => {
                e.preventDefault();
                clearBookmarkLongPress();
                setToneOpen(false);
                setDrawerInitialTab('bookmarks');
                setDrawerOpen(true);
              }}
              title={t('readerBookmarkLongPressHint')}
              className={`py-1.5 px-2 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                isCurrentBookmarked
                  ? 'bg-[#E52521]/20 text-[#E52521]'
                  : 'text-white/85 hover:bg-white/10'
              }`}
            >
              <Bookmark className={`w-4 h-4 ${isCurrentBookmarked ? 'fill-current' : ''}`} />
              <span className="text-[10px] font-extrabold truncate max-w-full">
                {lang === 'ar' ? 'شارة' : 'Bookmark'}
              </span>
            </button>
          </div>
        </footer>
      )}

      {/* PERMANENTLY PINNED BOTTOM FLOATING LASER DOCK (Decoupled from scroll auto-hide; crisp solid surface) */}
      {isPdfLaserPresentation && (
        <div
          dir="ltr"
          data-reader-floating-ui="true"
          data-testid="reader-laser-color-pill"
          onPointerDown={stopLaserBarEvent}
          onMouseDown={stopLaserBarEvent}
          onTouchStart={stopLaserBarEvent}
          onClick={stopLaserBarEvent}
          style={{
            position: 'fixed',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)',
            zIndex: 120,
            background: 'rgba(16, 16, 20, 0.96)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.55)',
            borderRadius: '9999px',
            padding: '6px 10px',
            pointerEvents: 'auto',
            touchAction: 'manipulation',
          }}
          className="flex items-center gap-2 text-white select-none"
        >
          {LASER_GLOW_COLORS.map((swatch) => {
            const selected = laserColor.toLowerCase() === swatch.hex.toLowerCase();
            return (
              <button
                key={swatch.id}
                type="button"
                onPointerDown={stopLaserBarEvent}
                onMouseDown={stopLaserBarEvent}
                onTouchStart={stopLaserBarEvent}
                onClick={(e) => {
                  e.stopPropagation();
                  setLaserColor(swatch.hex);
                }}
                aria-label={lang === 'ar' ? swatch.labelAr : swatch.labelEn}
                style={{
                  backgroundColor: swatch.hex,
                  boxShadow: selected ? `0 0 8px ${swatch.hex}` : undefined,
                  pointerEvents: 'auto',
                  touchAction: 'manipulation',
                }}
                className={`w-6 h-6 rounded-full transition-transform shrink-0 ${
                  selected ? 'ring-2 ring-white scale-110' : 'opacity-80 hover:opacity-100'
                }`}
              />
            );
          })}

          <span aria-hidden="true" className="w-px h-5 bg-white/15 shrink-0 mx-0.5" />

          <button
            type="button"
            data-testid="reader-laser-exit-btn"
            onPointerDown={stopLaserBarEvent}
            onMouseDown={stopLaserBarEvent}
            onTouchStart={stopLaserBarEvent}
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic(8);
              exitLaserMode();
            }}
            aria-label={t('close')}
            style={{
              pointerEvents: 'auto',
              touchAction: 'manipulation',
            }}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-[#E60026] active:bg-[#E60026] text-white flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2.4} />
          </button>
        </div>
      )}

      {/* V2.9/V3.0 EDIT STUDIO MODE: CONTEXTUAL PROPERTY PILL + BOTTOM TOOL STRIP */}
      {isEditMode && !isOfficeDoc && activeTool !== 'laser' && (
        <Suspense fallback={null}>
          <EditToolDock
            activeTool={activeTool}
            penMode={penMode}
            markupStyle={markupStyle}
            activeColor={activeColor}
            strokeWidth={strokeWidth}
            opacity={opacity}
            textStyle={textStyle}
            shapeStyle={shapeStyle}
            angleSnap={angleSnap}
            snapEnabled={snapEnabled}
            pageLayerCount={currentPageLayerCount}
            scrollContainerRef={scrollContainerRef}
            palmRejectionEnabled={palmRejectionEnabled}
            laserColor={laserColor}
            customFonts={customFonts}
            selectedItem={
              selectedAnnotationId
                ? currentAnnotations.find((a) => a.id === selectedAnnotationId) || null
                : null
            }
            hasClipboardItem={Boolean(clipboardItem)}
            isExporting={isExporting}
            canUpdateVault={activeTab.sourceType !== 'linked'}
            hasSelection={Boolean(selectedAnnotationId)}
            exportModalOpen={false}
            onSelectTool={handleSelectEditTool}
            onChangePenMode={handlePenModeChange}
            onChangeMarkupStyle={setMarkupStyle}
            onChangeColor={setActiveColor}
            onChangeStrokeWidth={setStrokeWidth}
            onChangeOpacity={setOpacity}
            onChangeTextStyle={(partial) =>
              setTextStyle((prev) => ({ ...prev, ...partial }))
            }
            onChangeShapeStyle={(partial) =>
              setShapeStyle((prev) => ({ ...prev, ...partial }))
            }
            onToggleAngleSnap={() => setAngleSnap((v) => !v)}
            onToggleSnap={() => setSnapEnabled((v) => !v)}
            onOpenLayers={() => setLayersSheetOpen(true)}
            onTogglePalmRejection={handleTogglePalmRejection}
            onChangeLaserColor={setLaserColor}
            onStartEyedropper={handleStartEyedropper}
            onUpdateSelectedItem={handleUpdateAnnotation}
            onOpenSignatureVault={() => setSignatureSheetOpen(true)}
            onOpenImageStampVault={() => setStampsSheetOpen(true)}
            onOpenCropModal={(id) => setCropTargetId(id)}
            onPasteClipboard={handlePasteClipboard}
            onLayerForward={(id) => handleReorderLayer(id, 'forward')}
            onLayerBackward={(id) => handleReorderLayer(id, 'backward')}
            onFlattenSelected={(item) => setFlattenConfirmState({ mode: 'single', item })}
            onDuplicateSelected={handleDuplicateAnnotation}
            onDeleteSelected={handleDeleteAnnotation}
            onExportDownload={handleExportDownload}
            onExportUpdateVault={handleExportUpdateVault}
          />
        </Suspense>
      )}

      {/* V3.0 PRO MULTI-SELECT PAGE ORGANIZER GRID (Lazy-Loaded) */}
      {organizerOpen && pdfDoc && (
        <ModuleErrorBoundary
          moduleName={t('organizerTitle')}
          onBackHome={() => setOrganizerOpen(false)}
          testId="page-organizer-error-boundary"
        >
          <Suspense
            fallback={
              <div className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-[#E52521]" />
              </div>
            }
          >
            <PageOrganizerGrid
              pdfDoc={pdfDoc}
              initialDescriptors={currentPageDescriptors}
              initialAnnotations={currentAnnotations}
              currentPage={currentPage}
              isDark={!isLightBackdrop}
              onJumpToPage={jumpToPage}
              onCommitChanges={handleCommitOrganizerChanges}
              onClose={() => setOrganizerOpen(false)}
              onNotify={onNotify}
            />
          </Suspense>
        </ModuleErrorBoundary>
      )}

      {/* V3.0 LONG-PRESS / RIGHT-CLICK PAGE CONTEXT MENU WITH SMART PASTE */}
      {pageContextMenu && (
        <PageContextMenu
          clientX={pageContextMenu.clientX}
          clientY={pageContextMenu.clientY}
          canPaste={pageContextMenu.canPaste}
          onSelectAction={handleContextMenuAction}
          onClose={() => setPageContextMenu(null)}
        />
      )}

      {/* V3.0 SELECTIVE PERMANENT FLATTEN CONFIRMATION MODAL */}
      {flattenConfirmState && (
        <div
          role="dialog"
          aria-modal="true"
          data-reader-floating-ui="true"
          data-testid="flatten-confirm-modal"
          className="fixed inset-0 z-[78] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => !isFlattening && setFlattenConfirmState(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#111114] border border-white/15 p-5 text-white shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-black text-white">
                  {flattenConfirmState.mode === 'all'
                    ? t('flattenAllConfirmTitle')
                    : t('flattenConfirmTitle')}
                </h3>
                <p className="mt-1.5 text-xs text-white/70 leading-relaxed">
                  {flattenConfirmState.mode === 'all'
                    ? t('flattenAllConfirmDesc')
                    : t('flattenConfirmDesc')}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isFlattening}
                onClick={() => setFlattenConfirmState(null)}
                data-testid="flatten-cancel-btn"
                className="px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs font-bold text-white/80"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={isFlattening}
                onClick={handleConfirmFlatten}
                data-testid="flatten-confirm-btn"
                className="px-4 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold shadow-lg shadow-[#E52521]/25 inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {isFlattening && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isFlattening ? t('flattenWorking') : t('flattenConfirmAction')}</span>
              </button>
            </div>
          </div>
        </div>
      )}


      {/* V3.0 FILE INFO MODAL (from Top ⋮ Menu) */}
      {fileInfoOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-reader-floating-ui="true"
          data-testid="reader-file-info-modal"
          className="fixed inset-0 z-[72] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4"
          onClick={() => setFileInfoOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-[#111114] border border-white/14 p-5 text-white shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-[#E52521]" />
                <h3 className="text-sm font-black">{t('readerFileInfo')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setFileInfoOpen(false)}
                aria-label={t('close')}
                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/14 flex items-center justify-center text-white/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 break-all font-bold">
                {activeTab.name}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                  <div className="text-white/50 text-[10px]">{t('readerFileInfoPages')}</div>
                  <div className="font-mono font-extrabold mt-0.5">{pageCount}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                  <div className="text-white/50 text-[10px]">{t('readerFileInfoSize')}</div>
                  <div className="font-mono font-extrabold mt-0.5">
                    {formatFileSize(activeTab.bytes?.byteLength || 0)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                  <div className="text-white/50 text-[10px]">{t('readerFileInfoAnnotations')}</div>
                  <div className="font-mono font-extrabold mt-0.5">{currentAnnotations.length}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10">
                  <div className="text-white/50 text-[10px]">{t('readerFileInfoPath')}</div>
                  <div className="font-mono text-[11px] truncate mt-0.5" dir="ltr">
                    {activeTab.path || '/Vault'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EXPORT ANNOTATED PDF MODAL (Accessible from Top ⋮ Menu in BOTH Reading & Edit Modes) */}
      {exportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-reader-floating-ui="true"
          data-testid="export-annotated-modal"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => !isExporting && setExportModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#111114] border border-white/14 p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-5 text-white shadow-2xl space-y-4"
          >
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden -mt-1" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-white">{t('exportModalTitle')}</h3>
                <p className="mt-1 text-xs text-white/65 leading-relaxed">
                  {t('exportModalDesc')}
                </p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setExportModalOpen(false)}
                aria-label={t('close')}
                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/14 flex items-center justify-center text-white/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {activeTab.sourceType !== 'linked' && (
                <button
                  type="button"
                  disabled={isExporting}
                  data-testid="export-update-vault-btn"
                  onClick={async () => {
                    await handleExportUpdateVault();
                    setExportModalOpen(false);
                  }}
                  className="w-full min-h-[60px] rounded-2xl border border-white/14 bg-white/[0.05] hover:border-[#E52521]/70 hover:bg-white/[0.09] px-4 py-3 flex items-center gap-3.5 text-start transition-all disabled:opacity-50"
                >
                  <span className="w-10 h-10 rounded-xl bg-[#E52521]/18 text-[#E52521] flex items-center justify-center shrink-0">
                    {isExporting ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <FolderCheck className="w-5 h-5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-extrabold text-white">
                      {t('exportUpdateVault')}
                    </span>
                    <span className="block text-[11px] text-white/60">
                      {t('exportUpdateVaultSub')}
                    </span>
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={isExporting}
                data-testid="export-download-pdf-btn"
                onClick={async () => {
                  await handleExportDownload();
                  setExportModalOpen(false);
                }}
                className="w-full min-h-[60px] rounded-2xl bg-[#E52521] hover:bg-[#C81E1A] px-4 py-3 flex items-center gap-3.5 text-start transition-all shadow-lg shadow-[#E52521]/25 disabled:opacity-50"
              >
                <span className="w-10 h-10 rounded-xl bg-white/15 text-white flex items-center justify-center shrink-0">
                  {isExporting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Download className="w-5 h-5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-extrabold text-white">
                    {t('exportDownloadPdf')}
                  </span>
                  <span className="block text-[11px] text-white/80">
                    {t('exportDownloadPdfSub')}
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* V2.7/V2.9 LAZY-LOADED LOCAL SIGNATURE VAULT BOTTOM SHEET */}
      {signatureSheetOpen && (
        <Suspense fallback={null}>
          <SignatureVaultSheet
            open={signatureSheetOpen}
            onClose={() => {
              setSignatureSheetOpen(false);
              setPendingInsertPoint(null);
            }}
            onPlaceSignature={handlePlaceSignature}
            onNotify={onNotify}
          />
        </Suspense>
      )}

      {/* V2.9 LAZY-LOADED IMAGES & SAVED STAMPS VAULT BOTTOM SHEET */}
      {stampsSheetOpen && (
        <Suspense fallback={null}>
          <ImageStampVaultSheet
            isOpen={stampsSheetOpen}
            onClose={() => {
              setStampsSheetOpen(false);
              setPendingInsertPoint(null);
            }}
            onInsertImage={handleInsertImage}
            onInsertStamp={handleInsertBuiltinStamp}
            onToast={(msg) => onNotify?.(msg, 'success')}
          />
        </Suspense>
      )}

      {/* V2.9 LAZY-LOADED QUICK IMAGE CROPPER MODAL */}
      {cropTargetId && (
        <Suspense fallback={null}>
          <ImageCropModal
            isOpen={Boolean(cropTargetId)}
            dataUrl={
              currentAnnotations.find((a) => a.id === cropTargetId)?.dataUrl || ''
            }
            onClose={() => setCropTargetId(null)}
            onApplyCrop={handleApplyImageCrop}
          />
        </Suspense>
      )}

      {/* Instant Text Selection Markup Pill (Reading Mode & Edit Markup Mode) */}
      <SelectionHighlightPill
        selection={canSelectText ? selectionState : null}
        defaultStyle={isEditMode ? markupStyle : 'highlight'}
        onHighlight={handleSaveMarkup}
        onCopy={() => onNotify?.(t('copied'), 'info')}
        onClose={() => {
          window.getSelection?.()?.removeAllRanges?.();
          setSelectionState(null);
        }}
      />

      {/* V3.0 Part 2 OLED Glassmorphic Password Modal for Encrypted PDFs */}
      {passwordPrompt.required && (
        <div
          role="dialog"
          aria-modal="true"
          data-reader-floating-ui="true"
          data-testid="reader-password-modal"
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/82 backdrop-blur-md p-4"
        >
          <form
            onSubmit={handleSubmitReaderPassword}
            className="w-full max-w-sm rounded-3xl bg-[#111114]/96 border border-white/15 p-5 text-white shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#E52521]/18 text-[#E52521] flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-black text-white">{t('readerPasswordTitle')}</h3>
                <p className="mt-1 text-xs text-white/65 leading-relaxed">
                  {t('readerPasswordDesc')}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="relative">
                <input
                  type={showPasswordInput ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    if (passwordPrompt.error) {
                      setPasswordPrompt((p) => ({ ...p, error: '' }));
                    }
                  }}
                  placeholder={t('readerPasswordPlaceholder')}
                  autoFocus
                  data-testid="reader-password-input"
                  className="w-full h-11 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 pe-11 text-sm font-semibold text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[#E52521]"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswordInput((v) => !v)}
                  aria-label={showPasswordInput ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 end-2 flex items-center justify-center w-8 text-white/60 hover:text-white"
                >
                  {showPasswordInput ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {passwordPrompt.error && (
                <p
                  data-testid="reader-password-error"
                  className="text-xs font-bold text-red-400 flex items-center gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{passwordPrompt.error}</span>
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="reader-password-cancel-btn"
                onClick={() => {
                  setPasswordPrompt({ required: false, error: '', submitting: false });
                  handleCloseTabWithCleanup(activeTab.id);
                }}
                className="px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs font-bold text-white/80"
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                disabled={!passwordInput || passwordPrompt.submitting}
                data-testid="reader-password-submit-btn"
                className="px-4 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {passwordPrompt.submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t('readerPasswordUnlockBtn')}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Per-Page "طبقات الصفحة" Half-Height Bottom Sheet */}
      {!isOfficeDoc && (
        <LayersBottomSheet
          isOpen={layersSheetOpen}
          onClose={() => setLayersSheetOpen(false)}
          pageNumber={currentPage}
          totalPages={Math.max(1, pageCount || activeTab.pageCount || 1)}
          pageAnnotations={currentPageAnnotations}
          onToggleVisibility={handleToggleLayerVisibility}
          onToggleLock={handleToggleLayerLock}
          onReorderRow={handleReorderLayerRow}
          onMoveOrCopyRow={handleMoveOrCopyLayerRow}
          onDeleteRow={handleDeleteLayerRow}
        />
      )}

      {/* Document Outline / Custom Bookmarks Drawer (2 RTL Tabs) */}
      <ReaderOutlineDrawer
        open={drawerOpen}
        initialTab={drawerInitialTab}
        pdfDoc={pdfDoc}
        pageCount={pageCount}
        currentPage={currentPage}
        bookmarks={currentBookmarks}
        onSelectPage={jumpToPage}
        onUpsertBookmark={handleUpsertBookmarkWithHistory}
        onRemoveBookmark={handleRemoveBookmarkWithHistory}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
