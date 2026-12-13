import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  MousePointer2,
  Type,
  Shapes,
  ImagePlus,
  Highlighter,
  PenTool,
  Eraser,
  StickyNote,
  PenLine,
  Underline,
  Strikethrough,
  X,
  FolderCheck,
  Loader2,
  Bold,
  Italic,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Minus,
  Plus,
  ArrowRight,
  ArrowLeftRight,
  Square,
  Circle,
  Triangle,
  MessageSquare,
  Magnet,
  Lock,
  Unlock,
  Crop,
  ClipboardPaste,
  SquareDashed,
  ChevronDown,
  MoreHorizontal,
  ArrowUp,
  ArrowDown,
  Layers,
  Copy,
  Trash2,
  Sparkles,
  Hand,
  Undo2,
  Redo2,
} from 'lucide-react';
import {
  ANNOTATION_COLORS,
  TEXT_BG_PRESETS,
  STROKE_DASH_STYLES,
} from '../../utils/annotationEngine.js';
import { getFontDisplayLabel } from '../../utils/fontVaultEngine.js';
import { useI18n } from '../../utils/i18n.js';
import { triggerHaptic } from '../../utils/useIsInstalledApp.js';
import FontPickerPopover from './FontPickerPopover.jsx';
import { ColorPickerPopover } from './ColorPickerPopover.jsx';
import { LASER_GLOW_COLORS } from './LaserOverlayCanvas.jsx';

const SHAPE_OPTIONS = [
  { id: 'line', key: 'editShapeLine', Icon: Minus },
  { id: 'arrow', key: 'editShapeArrow', Icon: ArrowRight },
  { id: 'double-arrow', key: 'editShapeDoubleArrow', Icon: ArrowLeftRight },
  { id: 'rect', key: 'editShapeRect', Icon: Square },
  { id: 'ellipse', key: 'editShapeEllipse', Icon: Circle },
  { id: 'triangle', key: 'editShapeTriangle', Icon: Triangle },
  { id: 'callout', key: 'editShapeCallout', Icon: MessageSquare },
];

const QUICK_PEN_COLORS = ['#111111', '#E11D48', '#2563EB'];
const QUICK_MARKUP_COLORS = ['#FACC15', '#22C55E', '#E11D48'];
const QUICK_PEN_WIDTHS = [0.003, 0.006, 0.012];
const QUICK_SHAPE_WIDTHS = [2, 3, 5, 8, 12];
const QUICK_OPACITIES = [1, 0.75, 0.45];

const LONG_PRESS_MS = 650;
const LONG_PRESS_MOVE_TOLERANCE_PX = 12;
const POPOVER_DISMISS_COOLDOWN_MS = 300;

const QUICK_TOOL_BTN_STYLE = {
  touchAction: 'pan-x',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
};

function LongPressRing({ active }) {
  if (!active) return null;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 40 40"
      className="pointer-events-none absolute inset-[-3px] w-[calc(100%+6px)] h-[calc(100%+6px)] -rotate-90"
    >
      <circle
        cx="20"
        cy="20"
        r="18"
        fill="none"
        stroke="#E11D48"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="113.1"
        strokeDashoffset="113.1"
      >
        <animate
          attributeName="stroke-dashoffset"
          from="113.1"
          to="0"
          dur={`${LONG_PRESS_MS}ms`}
          fill="freeze"
        />
      </circle>
    </svg>
  );
}

export default function EditToolDock({
  activeTool,
  penMode,
  markupStyle,
  activeColor,
  strokeWidth,
  opacity,
  textStyle,
  shapeStyle,
  angleSnap = false,
  snapEnabled = true,
  pageLayerCount = 0,
  scrollContainerRef = null,
  customFonts = [],
  selectedItem = null,
  hasClipboardItem = false,
  isExporting = false,
  canUpdateVault = true,
  hasSelection = false,
  exportModalOpen: externalExportModalOpen = false,
  palmRejectionEnabled = false,
  laserColor = '#E11D48',
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onCloseExportModal,
  onSelectTool,
  onChangePenMode,
  onChangeMarkupStyle,
  onChangeColor,
  onChangeStrokeWidth,
  onChangeOpacity,
  onChangeTextStyle,
  onChangeShapeStyle,
  onToggleAngleSnap,
  onToggleSnap,
  onOpenLayers,
  onTogglePalmRejection,
  onChangeLaserColor,
  onStartEyedropper,
  onUpdateSelectedItem,
  onOpenSignatureVault,
  onOpenImageStampVault,
  onOpenCropModal,
  onPasteClipboard,
  onLayerForward,
  onLayerBackward,
  onFlattenSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onExportDownload,
  onExportUpdateVault,
}) {
  const { t, lang } = useI18n();
  // Active floating popover above the contextual property pill: null | 'more' | 'color' | 'shape' | 'font'
  const [openPopover, setOpenPopover] = useState(null);
  const [longPressTarget, setLongPressTarget] = useState(null);
  const dockRef = useRef(null);

  // Bulletproof Long-Press Guard refs:
  // - isHoldingRef stays TRUE for the entire duration the opening pointer is held down
  // - 300ms dismissal cooldown starts ONLY when pointerup / pointercancel occurs
  const longPressTimerRef = useRef(null);
  const longPressSessionRef = useRef(null); // { pointerId, startX, startY, targetKey, triggered }
  const isHoldingRef = useRef(false);
  const openingPointerIdRef = useRef(null);
  const dismissCooldownUntilRef = useRef(0);
  const suppressNextClickRef = useRef(false);
  const suppressClickTimerRef = useRef(null);

  const exportModalOpen = Boolean(externalExportModalOpen);
  const closeExportModal = () => onCloseExportModal?.();

  const clearPendingLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressSessionRef.current = null;
    setLongPressTarget(null);
  };

  useEffect(
    () => () => {
      clearPendingLongPress();
      if (suppressClickTimerRef.current) window.clearTimeout(suppressClickTimerRef.current);
    },
    []
  );

  const isDismissBlocked = (pointerId = null) => {
    if (isHoldingRef.current) return true;
    if (
      pointerId !== null &&
      openingPointerIdRef.current !== null &&
      pointerId === openingPointerIdRef.current
    ) {
      return true;
    }
    return performance.now() < dismissCooldownUntilRef.current;
  };

  const endHoldAndStartCooldown = () => {
    if (!isHoldingRef.current && openingPointerIdRef.current === null) return;
    isHoldingRef.current = false;
    dismissCooldownUntilRef.current = performance.now() + POPOVER_DISMISS_COOLDOWN_MS;
    suppressNextClickRef.current = true;
    if (suppressClickTimerRef.current) window.clearTimeout(suppressClickTimerRef.current);
    suppressClickTimerRef.current = window.setTimeout(() => {
      openingPointerIdRef.current = null;
      suppressNextClickRef.current = false;
      suppressClickTimerRef.current = null;
    }, POPOVER_DISMISS_COOLDOWN_MS + 20);
  };

  const openPopoverGuarded = (name, pointerId = null) => {
    openingPointerIdRef.current = pointerId;
    dismissCooldownUntilRef.current = performance.now() + POPOVER_DISMISS_COOLDOWN_MS;
    setOpenPopover(name);
  };

  // Global release listener guarantees hold ends & 300ms cooldown starts even if pointer drifts off the button before lifting
  useEffect(() => {
    const onGlobalRelease = (e) => {
      if (
        isHoldingRef.current &&
        (openingPointerIdRef.current === null || e.pointerId === openingPointerIdRef.current)
      ) {
        longPressSessionRef.current = null;
        endHoldAndStartCooldown();
      }
    };
    window.addEventListener('pointerup', onGlobalRelease, true);
    window.addEventListener('pointercancel', onGlobalRelease, true);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease, true);
      window.removeEventListener('pointercancel', onGlobalRelease, true);
    };
  }, []);

  // Close popovers when active tool changes (NEVER close if holding or inside release cooldown)
  useEffect(() => {
    if (isDismissBlocked()) return;
    setOpenPopover(null);
  }, [activeTool]);

  // Strictly block ALL close triggers while holding or during the 300ms post-release cooldown
  useEffect(() => {
    if (!openPopover || openPopover === 'font') return undefined;

    const onOutsidePointerDown = (e) => {
      if (isDismissBlocked(e.pointerId)) return;
      if (dockRef.current && dockRef.current.contains(e.target)) return;
      openingPointerIdRef.current = null;
      setOpenPopover(null);
    };

    const onBlockedInteraction = (e) => {
      if (isDismissBlocked(e.pointerId ?? null)) {
        if (e.type === 'contextmenu') {
          e.preventDefault();
        }
        e.stopPropagation?.();
      }
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isDismissBlocked()) return;
        e.stopPropagation();
        openingPointerIdRef.current = null;
        setOpenPopover(null);
      }
    };

    const scrollEl = scrollContainerRef?.current || null;
    const onScrollStart = () => {
      if (isDismissBlocked()) return;
      openingPointerIdRef.current = null;
      setOpenPopover(null);
    };

    window.addEventListener('pointerdown', onOutsidePointerDown, true);
    window.addEventListener('click', onBlockedInteraction, true);
    window.addEventListener('contextmenu', onBlockedInteraction, true);
    window.addEventListener('pointercancel', onBlockedInteraction, true);
    window.addEventListener('keydown', onKeyDown, true);
    if (scrollEl) {
      scrollEl.addEventListener('scroll', onScrollStart, { passive: true });
    }
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointerDown, true);
      window.removeEventListener('click', onBlockedInteraction, true);
      window.removeEventListener('contextmenu', onBlockedInteraction, true);
      window.removeEventListener('pointercancel', onBlockedInteraction, true);
      window.removeEventListener('keydown', onKeyDown, true);
      if (scrollEl) {
        scrollEl.removeEventListener('scroll', onScrollStart);
      }
    };
  }, [openPopover, scrollContainerRef]);

  const togglePopover = (name, pointerId = null) => {
    if (suppressNextClickRef.current || isDismissBlocked(pointerId)) {
      return;
    }
    triggerHaptic(8);
    if (openPopover === name) {
      openingPointerIdRef.current = null;
      setOpenPopover(null);
    } else {
      openPopoverGuarded(name, pointerId);
    }
  };

  /**
   * Builds bulletproof 650ms long-press + quick-tap handlers for tool buttons.
   * - Opening popovers from tool buttons happens strictly on long-press (no second-tap-to-open).
   * - Sets isHoldingRef.current = true while held down, blocking all close triggers.
   * - Starts the 300ms cooldown guard ONLY when pointerup or pointercancel occurs.
   * - Prevents native browser long-press context menu and selection.
   */
  const bindQuickToolLongPress = ({
    targetKey,
    popoverName = null,
    selectToolId = null,
    onTap,
  }) => ({
    style: QUICK_TOOL_BTN_STYLE,
    onContextMenu: (e) => {
      e.preventDefault();
      e.stopPropagation();
    },
    onPointerDown: (e) => {
      if (e.button && e.button !== 0) return;
      clearPendingLongPress();
      if (!popoverName) return;

      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      longPressSessionRef.current = {
        pointerId,
        startX,
        startY,
        targetKey,
        triggered: false,
      };
      setLongPressTarget(targetKey);

      longPressTimerRef.current = window.setTimeout(() => {
        const sess = longPressSessionRef.current;
        if (!sess || sess.pointerId !== pointerId) return;
        sess.triggered = true;
        longPressTimerRef.current = null;
        isHoldingRef.current = true;
        openingPointerIdRef.current = pointerId;
        suppressNextClickRef.current = true;
        setLongPressTarget(null);

        try {
          navigator.vibrate?.(25);
        } catch {
          // ignore haptic errors
        }

        if (selectToolId) {
          onSelectTool?.(selectToolId);
        }
        setOpenPopover(popoverName);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e) => {
      const sess = longPressSessionRef.current;
      if (!sess || sess.pointerId !== e.pointerId || sess.triggered) return;
      const dist = Math.hypot(e.clientX - sess.startX, e.clientY - sess.startY);
      if (dist > LONG_PRESS_MOVE_TOLERANCE_PX) {
        clearPendingLongPress();
      }
    },
    onPointerUp: (e) => {
      const sess = longPressSessionRef.current;
      if (sess && sess.pointerId === e.pointerId) {
        if (sess.triggered) {
          e.preventDefault();
          e.stopPropagation();
          longPressSessionRef.current = null;
          endHoldAndStartCooldown();
          return;
        }
        clearPendingLongPress();
      }
    },
    onPointerCancel: (e) => {
      const sess = longPressSessionRef.current;
      if (sess && sess.pointerId === e.pointerId) {
        if (sess.triggered) {
          // NEVER close an already-opened popover on pointercancel — start 300ms release cooldown
          longPressSessionRef.current = null;
          endHoldAndStartCooldown();
          return;
        }
        clearPendingLongPress();
      }
    },
    onClick: (e) => {
      if (suppressNextClickRef.current || isDismissBlocked(null)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      onTap?.(e);
    },
  });

  // V3.0 Minimalist Tool Strip: icons only for inactive tools; compact crimson icon+label pill ONLY for active tool
  const TOOLS = [
    { id: 'select', label: t('editToolSelect'), Icon: MousePointer2, longPressPopover: null },
    { id: 'text', label: t('editToolText'), Icon: Type, longPressPopover: 'more' },
    { id: 'shape', label: t('editToolShapes'), Icon: Shapes, longPressPopover: 'shape' },
    { id: 'image', label: t('editToolImages'), Icon: ImagePlus, longPressPopover: null },
    { id: 'markup', label: t('editToolMarkup'), Icon: Highlighter, longPressPopover: 'more' },
    { id: 'pen', label: t('editToolPenEraser'), Icon: PenTool, longPressPopover: 'more' },
    { id: 'laser', label: lang === 'en' ? 'Laser' : 'ليزر', Icon: Sparkles, longPressPopover: null },
    { id: 'note', label: t('editToolNote'), Icon: StickyNote, longPressPopover: 'color' },
    { id: 'signature', label: t('editToolSignature'), Icon: PenLine, longPressPopover: null },
  ];

  const handleToolTap = (toolId) => {
    triggerHaptic(10);
    openingPointerIdRef.current = null;
    setOpenPopover(null);
    if (toolId === 'signature') {
      onSelectTool?.('select');
      onOpenSignatureVault?.();
      return;
    }
    if (toolId === 'image') {
      onSelectTool?.('image');
      onOpenImageStampVault?.();
      return;
    }
    if (toolId === 'pen' && activeTool === 'eraser') {
      onSelectTool?.('pen');
      return;
    }
    onSelectTool?.(toolId);
  };

  // Determine which contextual property pill mode to display
  const selType = selectedItem?.type || null;
  let pillMode = activeTool;
  if (activeTool === 'select' && selType) {
    if (selType === 'text') pillMode = 'text';
    else if (selType === 'shape') pillMode = 'shape';
    else if (selType === 'image' || selType === 'stamp' || selType === 'signature') pillMode = 'image';
    else if (selType === 'note') pillMode = 'note';
    else if (selType === 'markup') pillMode = 'markup';
    else if (selType === 'stroke') pillMode = 'pen';
  }
  if (activeTool === 'eraser') {
    pillMode = 'pen';
  }

  // Active values for Text
  const effectiveText =
    selType === 'text' && selectedItem
      ? {
          fontFamily: selectedItem.fontFamily || 'Cairo',
          fontSize: selectedItem.fontSize || 18,
          bold: Boolean(selectedItem.bold),
          italic: Boolean(selectedItem.italic),
          underline: Boolean(selectedItem.underline),
          align: selectedItem.align || 'right',
          color: selectedItem.color || '#111827',
          backgroundColor: selectedItem.backgroundColor || 'transparent',
          borderEnabled: Boolean(selectedItem.borderEnabled),
          opacity: selectedItem.opacity ?? 1,
        }
      : textStyle;

  const patchText = (partial) => {
    onChangeTextStyle?.(partial);
    if (selType === 'text' && selectedItem) {
      onUpdateSelectedItem?.({ ...selectedItem, ...partial });
    }
  };

  // Active values for Shape
  const effectiveShape =
    selType === 'shape' && selectedItem
      ? {
          shapeKind: selectedItem.shapeKind || 'rect',
          strokeColor: selectedItem.strokeColor || '#E52521',
          fillColor: selectedItem.fillColor || 'transparent',
          strokeWidth: selectedItem.strokeWidth || 3,
          strokeStyle: selectedItem.strokeStyle || 'solid',
          cornerRadius: selectedItem.cornerRadius ?? 8,
          opacity: selectedItem.opacity ?? 1,
        }
      : shapeStyle;

  const patchShape = (partial) => {
    onChangeShapeStyle?.(partial);
    if (selType === 'shape' && selectedItem) {
      onUpdateSelectedItem?.({ ...selectedItem, ...partial });
    }
  };

  const isClosedShape =
    effectiveShape.shapeKind === 'rect' ||
    effectiveShape.shapeKind === 'ellipse' ||
    effectiveShape.shapeKind === 'triangle' ||
    effectiveShape.shapeKind === 'callout';

  const isRoundedShape =
    effectiveShape.shapeKind === 'rect' || effectiveShape.shapeKind === 'callout';

  const ActiveShapeOption =
    SHAPE_OPTIONS.find((s) => s.id === effectiveShape.shapeKind) || SHAPE_OPTIONS[1];
  const ActiveShapeIcon = ActiveShapeOption.Icon;

  const dotPreviewPx = Math.max(5, Math.min(18, Math.round(strokeWidth * 1500)));

  const cyclePenWidth = () => {
    triggerHaptic(8);
    const idx = QUICK_PEN_WIDTHS.findIndex((w) => Math.abs(w - strokeWidth) < 0.0015);
    const next = QUICK_PEN_WIDTHS[(idx + 1) % QUICK_PEN_WIDTHS.length];
    onChangeStrokeWidth?.(next);
  };

  const cycleShapeWidth = () => {
    triggerHaptic(8);
    const curr = Number(effectiveShape.strokeWidth) || 3;
    const idx = QUICK_SHAPE_WIDTHS.findIndex((w) => w >= curr);
    const next = QUICK_SHAPE_WIDTHS[(idx + 1) % QUICK_SHAPE_WIDTHS.length];
    patchShape({ strokeWidth: next });
  };

  const cycleSelectedOpacity = () => {
    if (!selectedItem) return;
    triggerHaptic(8);
    const curr = selectedItem.opacity ?? 1;
    const idx = QUICK_OPACITIES.findIndex((v) => Math.abs(v - curr) < 0.12);
    const next = QUICK_OPACITIES[(idx + 1) % QUICK_OPACITIES.length];
    onUpdateSelectedItem?.({ ...selectedItem, opacity: next });
  };

  // Determine active color & opacity targets for the unified ColorPickerPopover
  const currentPopoverColor =
    pillMode === 'text'
      ? effectiveText.color || '#111827'
      : pillMode === 'shape'
        ? effectiveShape.strokeColor || '#E52521'
        : activeColor || '#E11D48';

  const currentPopoverOpacity =
    pillMode === 'text'
      ? effectiveText.opacity ?? 1
      : pillMode === 'shape'
        ? effectiveShape.opacity ?? 1
        : opacity ?? 1;

  const handlePopoverColorSelect = (hex) => {
    if (pillMode === 'text') patchText({ color: hex });
    else if (pillMode === 'shape') patchShape({ strokeColor: hex });
    else onChangeColor?.(hex);
  };

  const handlePopoverOpacityChange = (val) => {
    if (pillMode === 'text') patchText({ opacity: val });
    else if (pillMode === 'shape') patchShape({ opacity: val });
    else onChangeOpacity?.(val);
  };

  const isImageSelected =
    Boolean(selectedItem) &&
    (selType === 'image' || selType === 'stamp' || selType === 'signature');

  return (
    <>
      {/* FLOATING MINIMALIST CONTEXTUAL PROPERTY PILL + COMPACT ICON-ONLY EDIT STRIP */}
      <footer
        ref={dockRef}
        data-reader-floating-ui="true"
        data-testid="edit-bottom-dock"
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom, 0px) + 10px), 14px)' }}
        className="fixed bottom-0 inset-x-0 z-40 px-3 sm:px-6 pt-2 flex flex-col items-center gap-2 pointer-events-none"
      >
        {/* FLOATING POPOVER SLOT (Color Palette / 7-Shape Grid / `⋯` Vertical Properties) */}
        <div className="relative w-full flex justify-center pointer-events-none">
          {/* A) Unified Compact Color Picker Popover */}
          {openPopover === 'color' && (
            <div
              data-testid="edit-color-popover"
              className="pointer-events-auto animate-in fade-in zoom-in-95 duration-120"
            >
              <ColorPickerPopover
                color={currentPopoverColor}
                opacity={currentPopoverOpacity}
                showOpacity={pillMode !== 'note'}
                onChangeColor={handlePopoverColorSelect}
                onChangeOpacity={handlePopoverOpacityChange}
                onStartEyedropper={onStartEyedropper}
                onClose={() => setOpenPopover(null)}
              />
            </div>
          )}

          {/* B) Floating 7-Shape Grid Popover */}
          {openPopover === 'shape' && pillMode === 'shape' && (
            <div
              data-testid="edit-shape-popover"
              className="pointer-events-auto max-w-[calc(100vw-24px)] rounded-2xl bg-[#141418]/96 border border-white/16 backdrop-blur-xl shadow-2xl p-2.5 text-white animate-in fade-in zoom-in-95 duration-120"
            >
              <div className="grid grid-cols-4 gap-1.5">
                {SHAPE_OPTIONS.map(({ id, key, Icon }) => {
                  const active = effectiveShape.shapeKind === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`shape-kind-${id}`}
                      onClick={() => {
                        patchShape({ shapeKind: id });
                        setOpenPopover(null);
                      }}
                      title={t(key)}
                      aria-label={t(key)}
                      className={`h-10 px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
                        active
                          ? 'bg-[#E52521] text-white'
                          : 'bg-white/[0.06] text-white/80 hover:bg-white/14 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* C) Floating `⋯` Secondary Properties Vertical Popover */}
          {openPopover === 'more' && (
            <div
              data-testid="edit-more-props-popover"
              className="pointer-events-auto w-[284px] max-w-[calc(100vw-24px)] rounded-2xl bg-[#141418]/96 border border-white/16 backdrop-blur-xl shadow-2xl p-3.5 text-white space-y-3 animate-in fade-in zoom-in-95 duration-120"
            >
              <div className="flex items-center justify-between pb-1.5 border-b border-white/10">
                <span className="text-[11px] font-extrabold text-white/85">
                  {t('editMoreProps')}
                </span>
                <button
                  type="button"
                  onClick={() => setOpenPopover(null)}
                  aria-label={t('close')}
                  className="w-6 h-6 rounded-lg hover:bg-white/12 flex items-center justify-center text-white/60 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* RICH TEXT SECONDARY CONTROLS */}
              {pillMode === 'text' && (
                <div className="space-y-3">
                  {/* Bold / Italic / Underline + Alignment */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.06]">
                      <button
                        type="button"
                        data-testid="text-bold-btn"
                        aria-pressed={effectiveText.bold}
                        onClick={() => patchText({ bold: !effectiveText.bold })}
                        aria-label={t('editTextBold')}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                          effectiveText.bold ? 'bg-[#E52521] text-white' : 'text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="text-italic-btn"
                        aria-pressed={effectiveText.italic}
                        onClick={() => patchText({ italic: !effectiveText.italic })}
                        aria-label={t('editTextItalic')}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                          effectiveText.italic ? 'bg-[#E52521] text-white' : 'text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        data-testid="text-underline-btn"
                        aria-pressed={effectiveText.underline}
                        onClick={() => patchText({ underline: !effectiveText.underline })}
                        aria-label={t('editTextUnderline')}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                          effectiveText.underline ? 'bg-[#E52521] text-white' : 'text-white/75 hover:bg-white/10'
                        }`}
                      >
                        <Underline className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.06]">
                      {[
                        { id: 'left', Icon: AlignLeft, label: t('editTextAlignLeft') },
                        { id: 'center', Icon: AlignCenter, label: t('editTextAlignCenter') },
                        { id: 'right', Icon: AlignRight, label: t('editTextAlignRight') },
                      ].map(({ id, Icon, label }) => (
                        <button
                          key={id}
                          type="button"
                          data-testid={`text-align-${id}`}
                          onClick={() => patchText({ align: id })}
                          aria-label={label}
                          className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
                            effectiveText.align === id
                              ? 'bg-[#E52521] text-white'
                              : 'text-white/75 hover:bg-white/10'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Background Swatches + Box Border */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-white/55">{t('editTextBg')}</span>
                      {TEXT_BG_PRESETS.map((bg) => {
                        const selected =
                          (effectiveText.backgroundColor || 'transparent') === bg.value;
                        return (
                          <button
                            key={bg.id}
                            type="button"
                            data-testid={`text-bg-${bg.id}`}
                            onClick={() => patchText({ backgroundColor: bg.value })}
                            title={lang === 'ar' ? bg.labelAr : bg.labelEn}
                            className={`w-6 h-6 rounded-md border transition-transform ${
                              selected
                                ? 'border-[#E52521] scale-110 ring-1 ring-[#E52521]'
                                : 'border-white/30'
                            }`}
                            style={{
                              background:
                                bg.value === 'transparent'
                                  ? 'repeating-conic-gradient(#52525B 0% 25%, #27272A 0% 50%) 50% / 8px 8px'
                                  : bg.value,
                            }}
                          />
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      data-testid="text-border-toggle"
                      aria-pressed={effectiveText.borderEnabled}
                      onClick={() => patchText({ borderEnabled: !effectiveText.borderEnabled })}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                        effectiveText.borderEnabled
                          ? 'bg-[#E52521] text-white'
                          : 'bg-white/[0.07] text-white/75 hover:text-white'
                      }`}
                    >
                      <SquareDashed className="w-3.5 h-3.5" />
                      <span>{t('editTextBorder')}</span>
                    </button>
                  </div>

                  {/* Font Size Slider (step = 1 pt) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editTextSize')}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round(Number(effectiveText.fontSize) || 18)}pt
                      </span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={96}
                      step={1}
                      value={Math.round(Number(effectiveText.fontSize) || 18)}
                      onChange={(e) => patchText({ fontSize: Number(e.target.value) })}
                      aria-label={t('editTextSize')}
                      data-testid="text-size-slider"
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>

                  {/* Opacity Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editOpacity')}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round((effectiveText.opacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={effectiveText.opacity ?? 1}
                      onChange={(e) => patchText({ opacity: Number(e.target.value) })}
                      aria-label={t('editOpacity')}
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>
                </div>
              )}

              {/* VECTOR SHAPES SECONDARY CONTROLS */}
              {pillMode === 'shape' && (
                <div className="space-y-3">
                  {/* Stroke Width Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editStrokeWidth')}</span>
                      <span className="font-mono tabular-nums">{effectiveShape.strokeWidth}px</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={16}
                      step={1}
                      value={effectiveShape.strokeWidth || 3}
                      onChange={(e) => patchShape({ strokeWidth: Number(e.target.value) })}
                      aria-label={t('editStrokeWidth')}
                      data-testid="shape-stroke-width"
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>

                  {/* Fill Color (closed shapes) */}
                  {isClosedShape && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold text-white/60">{t('editFillColor')}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="shape-fill-transparent"
                          onClick={() => patchShape({ fillColor: 'transparent' })}
                          title={t('editNoFill')}
                          className={`w-6 h-6 rounded-md border ${
                            !effectiveShape.fillColor || effectiveShape.fillColor === 'transparent'
                              ? 'border-[#E52521] ring-1 ring-[#E52521]'
                              : 'border-white/30'
                          }`}
                          style={{
                            background:
                              'repeating-conic-gradient(#52525B 0% 25%, #27272A 0% 50%) 50% / 8px 8px',
                          }}
                        />
                        {['#FFFFFF', '#FFFDF5', '#FEE2E2', '#FEF3C7', '#DBEAFE'].map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => patchShape({ fillColor: hex })}
                            className={`w-6 h-6 rounded-md border ${
                              effectiveShape.fillColor?.toLowerCase() === hex.toLowerCase()
                                ? 'border-[#E52521] ring-1 ring-[#E52521]'
                                : 'border-white/25'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Stroke Style (Solid / Dashed / Dotted) */}
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-white/[0.06]">
                    {STROKE_DASH_STYLES.map((dashId) => {
                      const dashLabels = {
                        solid: lang === 'ar' ? 'متصل' : 'Solid',
                        dashed: lang === 'ar' ? 'متقطع' : 'Dashed',
                        dotted: lang === 'ar' ? 'منقط' : 'Dotted',
                      };
                      return (
                        <button
                          key={dashId}
                          type="button"
                          data-testid={`shape-dash-${dashId}`}
                          onClick={() => patchShape({ strokeStyle: dashId })}
                          className={`h-7 rounded-lg text-[11px] font-bold transition-colors ${
                            (effectiveShape.strokeStyle || 'solid') === dashId
                              ? 'bg-[#E52521] text-white'
                              : 'text-white/70 hover:text-white'
                          }`}
                        >
                          {dashLabels[dashId] || dashId}
                        </button>
                      );
                    })}
                  </div>

                  {/* Corner Radius (Rect / Callout) */}
                  {isRoundedShape && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                        <span>{t('editCornerRadius')}</span>
                        <span className="font-mono tabular-nums">{effectiveShape.cornerRadius ?? 8}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={28}
                        step={2}
                        value={effectiveShape.cornerRadius ?? 8}
                        onChange={(e) => patchShape({ cornerRadius: Number(e.target.value) })}
                        className="cut-slider w-full h-4 cursor-pointer"
                      />
                    </div>
                  )}

                  {/* Opacity + Angle Snap */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editOpacity')}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round((effectiveShape.opacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={effectiveShape.opacity ?? 1}
                      onChange={(e) => patchShape({ opacity: Number(e.target.value) })}
                      aria-label={t('editOpacity')}
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>

                  <button
                    type="button"
                    data-testid="shape-angle-snap-toggle"
                    aria-pressed={angleSnap}
                    onClick={() => onToggleAngleSnap?.()}
                    className={`w-full h-8 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      angleSnap
                        ? 'bg-[#E52521] text-white shadow-sm shadow-[#E52521]/30'
                        : 'bg-white/[0.07] text-white/80 hover:text-white'
                    }`}
                  >
                    <Magnet className="w-3.5 h-3.5" />
                    <span>{t('editAngleSnap')}</span>
                  </button>
                </div>
              )}

              {/* FREEHAND PEN / ERASER SECONDARY CONTROLS */}
              {pillMode === 'pen' && (
                <div className="space-y-3">
                  {/* Nib Type: Ballpoint Pen vs Highlighter Marker */}
                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-bold text-white/60">
                      {t('editNibTypeRow')}
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-white/[0.06]">
                      <button
                        type="button"
                        data-testid="pen-mode-ink"
                        onClick={() => {
                          onSelectTool?.('pen');
                          onChangePenMode?.('pen');
                        }}
                        className={`h-8 rounded-lg text-xs font-bold transition-colors ${
                          activeTool === 'pen' && penMode === 'pen'
                            ? 'bg-[#E52521] text-white'
                            : 'text-white/75 hover:text-white'
                        }`}
                      >
                        {t('editPenModeInk')}
                      </button>
                      <button
                        type="button"
                        data-testid="pen-mode-marker"
                        onClick={() => {
                          onSelectTool?.('pen');
                          onChangePenMode?.('marker');
                        }}
                        className={`h-8 rounded-lg text-xs font-bold transition-colors ${
                          activeTool === 'pen' && penMode === 'marker'
                            ? 'bg-[#E52521] text-white'
                            : 'text-white/75 hover:text-white'
                        }`}
                      >
                        {t('editPenModeMarker')}
                      </button>
                    </div>
                  </div>

                  {/* Full Color Palette + Custom Color */}
                  <div className="flex items-center justify-between gap-1.5">
                    {ANNOTATION_COLORS.map((swatch) => (
                      <button
                        key={swatch.id}
                        type="button"
                        data-testid={`prop-color-${swatch.id}`}
                        onClick={() => {
                          onSelectTool?.('pen');
                          onChangeColor?.(swatch.hex);
                        }}
                        aria-label={lang === 'ar' ? swatch.labelAr : swatch.labelEn}
                        className={`w-6 h-6 rounded-full ${
                          activeColor.toLowerCase() === swatch.hex.toLowerCase()
                            ? 'ring-2 ring-white ring-offset-1 ring-offset-[#141418]'
                            : 'ring-1 ring-white/25'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    ))}
                    <label className="w-6 h-6 rounded-full border border-dashed border-white/45 overflow-hidden cursor-pointer relative shrink-0">
                      <input
                        type="color"
                        value={activeColor}
                        onChange={(e) => {
                          onSelectTool?.('pen');
                          onChangeColor?.(e.target.value);
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                      />
                      <span
                        className="block w-full h-full"
                        style={{
                          background:
                            'conic-gradient(#E52521, #FACC15, #22C55E, #2563EB, #E52521)',
                        }}
                      />
                    </label>
                  </div>

                  {/* Thickness Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editStrokeWidth')}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round(strokeWidth * 1000)}pt
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.002}
                      max={0.022}
                      step={0.001}
                      value={strokeWidth}
                      onChange={(e) => onChangeStrokeWidth?.(Number(e.target.value))}
                      aria-label={t('editStrokeWidth')}
                      data-testid="prop-stroke-width"
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>

                  {/* Opacity Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editOpacity')}</span>
                      <span className="font-mono tabular-nums">{Math.round(opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.18}
                      max={1}
                      step={0.05}
                      value={opacity}
                      onChange={(e) => onChangeOpacity?.(Number(e.target.value))}
                      aria-label={t('editOpacity')}
                      data-testid="prop-opacity"
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>

                  {/* Smart Stylus / Palm Rejection Mode */}
                  <button
                    type="button"
                    data-testid="palm-rejection-toggle"
                    aria-pressed={palmRejectionEnabled}
                    onClick={() => {
                      triggerHaptic(8);
                      onTogglePalmRejection?.();
                    }}
                    className={`w-full h-8 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      palmRejectionEnabled
                        ? 'bg-[#E52521] text-white shadow-sm shadow-[#E52521]/30'
                        : 'bg-white/[0.07] text-white/80 hover:text-white'
                    }`}
                  >
                    <Hand className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {lang === 'en'
                        ? palmRejectionEnabled
                          ? 'Palm Rejection: Stylus Only'
                          : 'Palm Rejection (Stylus Only)'
                        : palmRejectionEnabled
                          ? 'رفض راحة اليد: القلم فقط مفعّل'
                          : 'وضع رفض راحة اليد (للقلم فقط)'}
                    </span>
                  </button>
                </div>
              )}

              {/* MARKUP SECONDARY CONTROLS */}
              {pillMode === 'markup' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-1.5">
                    {ANNOTATION_COLORS.map((swatch) => (
                      <button
                        key={swatch.id}
                        type="button"
                        data-testid={`prop-color-${swatch.id}`}
                        onClick={() => onChangeColor?.(swatch.hex)}
                        className={`w-6 h-6 rounded-full ${
                          activeColor.toLowerCase() === swatch.hex.toLowerCase()
                            ? 'ring-2 ring-white ring-offset-1 ring-offset-[#141418]'
                            : 'ring-1 ring-white/25'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    ))}
                    <label className="w-6 h-6 rounded-full border border-dashed border-white/45 overflow-hidden cursor-pointer relative shrink-0">
                      <input
                        type="color"
                        value={activeColor}
                        onChange={(e) => onChangeColor?.(e.target.value)}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                      />
                      <span
                        className="block w-full h-full"
                        style={{
                          background:
                            'conic-gradient(#E52521, #FACC15, #22C55E, #2563EB, #E52521)',
                        }}
                      />
                    </label>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editOpacity')}</span>
                      <span className="font-mono tabular-nums">{Math.round(opacity * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.18}
                      max={1}
                      step={0.05}
                      value={opacity}
                      onChange={(e) => onChangeOpacity?.(Number(e.target.value))}
                      aria-label={t('editOpacity')}
                      data-testid="prop-opacity"
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>
                </div>
              )}

              {/* IMAGES & STAMPS / SIGNATURE SECONDARY CONTROLS */}
              {pillMode === 'image' && isImageSelected && (
                <div className="space-y-3">
                  {/* Opacity Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-bold text-white/60">
                      <span>{t('editOpacity')}</span>
                      <span className="font-mono tabular-nums">
                        {Math.round((selectedItem.opacity ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedItem.opacity ?? 1}
                      onChange={(e) =>
                        onUpdateSelectedItem?.({
                          ...selectedItem,
                          opacity: Number(e.target.value),
                        })
                      }
                      aria-label={t('editOpacity')}
                      data-testid="image-opacity-slider"
                      className="cut-slider w-full h-4 cursor-pointer"
                    />
                  </div>

                  {/* Layer Order (Bring Forward / Send Backward) */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="more-layer-forward"
                      onClick={() => onLayerForward?.(selectedItem.id)}
                      className="h-8 px-2.5 rounded-xl bg-white/[0.07] hover:bg-white/14 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-[#E52521]" />
                      <span>{t('editLayerForward')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="more-layer-backward"
                      onClick={() => onLayerBackward?.(selectedItem.id)}
                      className="h-8 px-2.5 rounded-xl bg-white/[0.07] hover:bg-white/14 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-white/75" />
                      <span>{t('editLayerBackward')}</span>
                    </button>
                  </div>

                  {/* Permanent Flatten / Duplicate / Delete */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid="more-flatten-btn"
                      onClick={() => {
                        setOpenPopover(null);
                        onFlattenSelected?.(selectedItem);
                      }}
                      className="h-8 px-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('editFlattenBtn')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="more-duplicate-btn"
                      onClick={() => {
                        setOpenPopover(null);
                        onDuplicateSelected?.(selectedItem);
                      }}
                      className="h-8 px-2 rounded-xl bg-white/[0.07] hover:bg-white/14 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('editDuplicateObject')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="more-delete-btn"
                      onClick={() => {
                        setOpenPopover(null);
                        onDeleteSelected?.(selectedItem.id);
                      }}
                      className="h-8 px-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('delete')}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="prop-open-stamps-vault"
                    onClick={() => {
                      setOpenPopover(null);
                      onOpenImageStampVault?.();
                    }}
                    className="w-full h-8 rounded-xl bg-white/[0.07] hover:bg-white/14 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#E52521]" />
                    <span>{t('editOpenStampsVault')}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* CONTEXTUAL PROPERTY PILL (Hidden in Select mode — no floating post-copy banner) */}
        {pillMode !== 'select' && (
        <div
          data-testid="edit-property-pill"
          className="pointer-events-auto max-w-[calc(100vw-20px)] rounded-full bg-[#0A0A0A]/95 border border-white/14 shadow-2xl px-2.5 py-1.5 text-white flex items-center justify-center gap-2 animate-tab-fade"
        >
          {/* 1) RICH TEXT: Font selector | Size (- 18 +) | Active Color dot | `⋯` */}
          {pillMode === 'text' && (
            <>
              <button
                type="button"
                onClick={() => togglePopover('font')}
                aria-label={t('editTextFontsBtn')}
                data-testid="edit-text-fonts-btn"
                className={`h-8 px-2.5 rounded-full border text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-all ${
                  openPopover === 'font'
                    ? 'bg-[#E52521] border-[#E52521] text-white'
                    : 'bg-white/[0.08] border-white/16 text-white hover:border-[#E52521]/70'
                }`}
              >
                <span className="max-w-[82px] truncate">
                  {getFontDisplayLabel(effectiveText.fontFamily, customFonts)}
                </span>
                <ChevronDown className="w-3 h-3 opacity-75 shrink-0" />
              </button>

              <div className="inline-flex items-center gap-0.5 bg-white/[0.07] rounded-full px-1 h-8 shrink-0">
                <button
                  type="button"
                  data-testid="text-size-dec"
                  onClick={() => {
                    const currentPt = Math.round(Number(effectiveText.fontSize) || 18);
                    patchText({ fontSize: Math.max(8, currentPt - 1) });
                  }}
                  aria-label="Decrease font size"
                  className="w-6 h-6 rounded-full hover:bg-white/14 flex items-center justify-center touch-manipulation select-none"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span
                  data-testid="text-size-value"
                  className="text-[11px] font-mono font-bold tabular-nums w-6 text-center select-none"
                >
                  {Math.round(Number(effectiveText.fontSize) || 18)}
                </span>
                <button
                  type="button"
                  data-testid="text-size-inc"
                  onClick={() => {
                    const currentPt = Math.round(Number(effectiveText.fontSize) || 18);
                    patchText({ fontSize: Math.min(96, currentPt + 1) });
                  }}
                  aria-label="Increase font size"
                  className="w-6 h-6 rounded-full hover:bg-white/14 flex items-center justify-center touch-manipulation select-none"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <button
                type="button"
                data-testid="edit-quick-color-btn"
                {...bindQuickToolLongPress({
                  targetKey: 'quick-color-text',
                  popoverName: 'color',
                  onTap: () => togglePopover('color'),
                })}
                aria-label={t('editTextColor')}
                title={t('editTextColor')}
                className={`relative w-7 h-7 rounded-full shrink-0 transition-transform active:scale-90 ${
                  openPopover === 'color'
                    ? 'ring-2 ring-[#E52521] ring-offset-2 ring-offset-[#141417]'
                    : 'ring-2 ring-white/35'
                }`}
                style={{ ...QUICK_TOOL_BTN_STYLE, backgroundColor: effectiveText.color || '#111827' }}
              >
                <LongPressRing active={longPressTarget === 'quick-color-text'} />
              </button>

              <button
                type="button"
                data-testid="edit-more-props-btn"
                {...bindQuickToolLongPress({
                  targetKey: 'quick-more-text',
                  popoverName: 'more',
                  onTap: () => togglePopover('more'),
                })}
                aria-label={t('editMoreProps')}
                title={t('editMoreProps')}
                className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  openPopover === 'more'
                    ? 'bg-[#E52521] text-white'
                    : 'bg-white/[0.08] text-white/85 hover:bg-white/15'
                }`}
              >
                <LongPressRing active={longPressTarget === 'quick-more-text'} />
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </>
          )}

          {/* 2) VECTOR SHAPES: Active Shape selector | Active Stroke Color dot | Width (`3px`) | `⋯` */}
          {pillMode === 'shape' && (
            <>
              <button
                type="button"
                data-testid="edit-shape-picker-btn"
                {...bindQuickToolLongPress({
                  targetKey: 'quick-shape-picker',
                  popoverName: 'shape',
                  onTap: () => togglePopover('shape'),
                })}
                aria-label={t('editPickShape')}
                title={t(ActiveShapeOption.key)}
                className={`relative h-8 px-2.5 rounded-full border text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors ${
                  openPopover === 'shape'
                    ? 'bg-[#E52521] border-[#E52521] text-white'
                    : 'bg-white/[0.08] border-white/16 text-white hover:border-[#E52521]/70'
                }`}
              >
                <LongPressRing active={longPressTarget === 'quick-shape-picker'} />
                <ActiveShapeIcon className="w-4 h-4" />
                <ChevronDown className="w-3 h-3 opacity-75" />
              </button>

              <button
                type="button"
                data-testid="edit-quick-color-btn"
                {...bindQuickToolLongPress({
                  targetKey: 'quick-color-shape',
                  popoverName: 'color',
                  onTap: () => togglePopover('color'),
                })}
                aria-label={t('editStrokeColor')}
                title={t('editStrokeColor')}
                className={`relative w-7 h-7 rounded-full shrink-0 transition-transform active:scale-90 ${
                  openPopover === 'color'
                    ? 'ring-2 ring-[#E52521] ring-offset-2 ring-offset-[#141417]'
                    : 'ring-2 ring-white/35'
                }`}
                style={{ ...QUICK_TOOL_BTN_STYLE, backgroundColor: effectiveShape.strokeColor || '#E52521' }}
              >
                <LongPressRing active={longPressTarget === 'quick-color-shape'} />
              </button>

              <button
                type="button"
                data-testid="shape-stroke-width-btn"
                onClick={cycleShapeWidth}
                title={t('editStrokeWidth')}
                className="h-8 px-2.5 rounded-full bg-white/[0.08] hover:bg-white/15 text-[11px] font-mono font-extrabold tabular-nums shrink-0"
              >
                {effectiveShape.strokeWidth || 3}px
              </button>

              <button
                type="button"
                data-testid="edit-more-props-btn"
                {...bindQuickToolLongPress({
                  targetKey: 'quick-more-shape',
                  popoverName: 'more',
                  onTap: () => togglePopover('more'),
                })}
                aria-label={t('editMoreProps')}
                title={t('editMoreProps')}
                className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  openPopover === 'more'
                    ? 'bg-[#E52521] text-white'
                    : 'bg-white/[0.08] text-white/85 hover:bg-white/15'
                }`}
              >
                <LongPressRing active={longPressTarget === 'quick-more-shape'} />
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </>
          )}

          {/* 3) FREEHAND PEN / ERASER: Sub-mode toggle | 3 Favorite Colors | Stroke Width dot | `⋯` */}
          {pillMode === 'pen' && (
            <>
              <div className="inline-flex items-center p-0.5 rounded-full bg-white/[0.08] shrink-0">
                <button
                  type="button"
                  data-testid="pen-submode-pen"
                  onClick={() => onSelectTool?.('pen')}
                  aria-label={t('editPenModeInk')}
                  title={t('editPenModeInk')}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    activeTool === 'pen' ? 'bg-[#E52521] text-white' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="edit-tool-eraser"
                  onClick={() => onSelectTool?.('eraser')}
                  aria-label={t('editToolEraser')}
                  title={t('editToolEraser')}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                    activeTool === 'eraser' ? 'bg-[#E52521] text-white' : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                </button>
              </div>

              {activeTool === 'eraser' ? (
                <span className="text-[11px] font-bold text-white/75 px-1.5 whitespace-nowrap">
                  {t('editEraserHint')}
                </span>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {QUICK_PEN_COLORS.map((hex, i) => {
                      const selected = activeColor.toLowerCase() === hex.toLowerCase();
                      return (
                        <button
                          key={hex}
                          type="button"
                          data-testid={`quick-pen-color-${i}`}
                          onClick={() => onChangeColor?.(hex)}
                          className={`w-6 h-6 rounded-full transition-transform active:scale-90 ${
                            selected
                              ? 'ring-2 ring-white ring-offset-2 ring-offset-[#141417] scale-105'
                              : 'ring-1 ring-white/30'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      );
                    })}
                    <button
                      type="button"
                      data-testid="edit-quick-color-btn"
                      {...bindQuickToolLongPress({
                        targetKey: 'quick-color-pen',
                        popoverName: 'color',
                        onTap: () => togglePopover('color'),
                      })}
                      aria-label={t('editPickColor')}
                      title={t('editPickColor')}
                      className={`relative w-6 h-6 rounded-full border border-white/40 transition-transform active:scale-90 ${
                        openPopover === 'color'
                          ? 'ring-2 ring-[#E52521] ring-offset-2 ring-offset-[#141417]'
                          : ''
                      }`}
                      style={{
                        ...QUICK_TOOL_BTN_STYLE,
                        background:
                          'conic-gradient(#E52521, #FACC15, #22C55E, #2563EB, #8B5CF6, #E52521)',
                      }}
                    >
                      <LongPressRing active={longPressTarget === 'quick-color-pen'} />
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="pen-quick-width-btn"
                    onClick={cyclePenWidth}
                    title={t('editStrokeWidth')}
                    aria-label={t('editStrokeWidth')}
                    className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/15 flex items-center justify-center shrink-0"
                  >
                    <span
                      data-testid="stroke-dot-preview"
                      className="rounded-full transition-all"
                      style={{
                        width: `${dotPreviewPx}px`,
                        height: `${dotPreviewPx}px`,
                        backgroundColor: activeColor,
                        opacity,
                      }}
                    />
                  </button>

                  <button
                    type="button"
                    data-testid="edit-more-props-btn"
                    {...bindQuickToolLongPress({
                      targetKey: 'quick-more-pen',
                      popoverName: 'more',
                      onTap: () => togglePopover('more'),
                    })}
                    aria-label={t('editMoreProps')}
                    title={t('editMoreProps')}
                    className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      openPopover === 'more'
                        ? 'bg-[#E52521] text-white'
                        : 'bg-white/[0.08] text-white/85 hover:bg-white/15'
                    }`}
                  >
                    <LongPressRing active={longPressTarget === 'quick-more-pen'} />
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </>
              )}
            </>
          )}

          {/* 4) MARKUP: Sub-mode icons (Highlight/Underline/Strike) | 3 Favorite Colors | `⋯` */}
          {pillMode === 'markup' && (
            <>
              <div className="inline-flex items-center p-0.5 rounded-full bg-white/[0.08] shrink-0">
                {[
                  { id: 'highlight', label: t('editMarkupHighlight'), Icon: Highlighter },
                  { id: 'underline', label: t('editMarkupUnderline'), Icon: Underline },
                  { id: 'strikethrough', label: t('editMarkupStrike'), Icon: Strikethrough },
                ].map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`markup-style-${id}`}
                    onClick={() => onChangeMarkupStyle?.(id)}
                    title={label}
                    aria-label={label}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                      markupStyle === id
                        ? 'bg-[#E52521] text-white'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {QUICK_MARKUP_COLORS.map((hex, i) => {
                  const selected = activeColor.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      data-testid={`quick-markup-color-${i}`}
                      onClick={() => onChangeColor?.(hex)}
                      className={`w-6 h-6 rounded-full transition-transform active:scale-90 ${
                        selected
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#141417] scale-105'
                          : 'ring-1 ring-white/30'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  );
                })}
                <button
                  type="button"
                  data-testid="edit-quick-color-btn"
                  {...bindQuickToolLongPress({
                    targetKey: 'quick-color-markup',
                    popoverName: 'color',
                    onTap: () => togglePopover('color'),
                  })}
                  aria-label={t('editPickColor')}
                  title={t('editPickColor')}
                  className={`relative w-6 h-6 rounded-full border border-white/40 transition-transform active:scale-90 ${
                    openPopover === 'color'
                      ? 'ring-2 ring-[#E52521] ring-offset-2 ring-offset-[#141417]'
                      : ''
                  }`}
                  style={{
                    ...QUICK_TOOL_BTN_STYLE,
                    background:
                      'conic-gradient(#E52521, #FACC15, #22C55E, #2563EB, #8B5CF6, #E52521)',
                  }}
                >
                  <LongPressRing active={longPressTarget === 'quick-color-markup'} />
                </button>
              </div>

              <button
                type="button"
                data-testid="edit-more-props-btn"
                {...bindQuickToolLongPress({
                  targetKey: 'quick-more-markup',
                  popoverName: 'more',
                  onTap: () => togglePopover('more'),
                })}
                aria-label={t('editMoreProps')}
                title={t('editMoreProps')}
                className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  openPopover === 'more'
                    ? 'bg-[#E52521] text-white'
                    : 'bg-white/[0.08] text-white/85 hover:bg-white/15'
                }`}
              >
                <LongPressRing active={longPressTarget === 'quick-more-markup'} />
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </>
          )}

          {/* 5) IMAGES & STAMPS / SIGNATURE: Quick Crop | Quick Opacity | Aspect Lock | `⋯` */}
          {pillMode === 'image' && (
            <>
              {isImageSelected ? (
                <>
                  {selectedItem.dataUrl && selType !== 'signature' ? (
                    <button
                      type="button"
                      data-testid="image-quick-crop-btn"
                      onClick={() => onOpenCropModal?.(selectedItem.id)}
                      className="h-8 px-2.5 rounded-full bg-white/[0.08] hover:bg-white/15 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <Crop className="w-3.5 h-3.5 text-[#E52521]" />
                      <span>{t('editQuickCrop')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid="prop-open-stamps-vault"
                      onClick={() => onOpenImageStampVault?.()}
                      className="h-8 px-2.5 rounded-full bg-[#E52521] hover:bg-[#C81E1A] text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{t('editToolImages')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="image-quick-opacity-btn"
                    onClick={cycleSelectedOpacity}
                    title={t('editOpacity')}
                    className="h-8 px-2.5 rounded-full bg-white/[0.08] hover:bg-white/15 text-[11px] font-mono font-extrabold tabular-nums shrink-0"
                  >
                    {Math.round((selectedItem.opacity ?? 1) * 100)}%
                  </button>

                  <button
                    type="button"
                    data-testid="image-aspect-lock-btn"
                    aria-pressed={selectedItem.aspectLocked !== false}
                    onClick={() =>
                      onUpdateSelectedItem?.({
                        ...selectedItem,
                        aspectLocked: selectedItem.aspectLocked === false,
                      })
                    }
                    title={t('editAspectLock')}
                    aria-label={t('editAspectLock')}
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      selectedItem.aspectLocked !== false
                        ? 'bg-white/15 text-white'
                        : 'bg-white/[0.06] text-white/60 hover:text-white'
                    }`}
                  >
                    {selectedItem.aspectLocked !== false ? (
                      <Lock className="w-3.5 h-3.5 text-[#E52521]" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="edit-more-props-btn"
                    onClick={() => togglePopover('more')}
                    aria-label={t('editMoreProps')}
                    title={t('editMoreProps')}
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      openPopover === 'more'
                        ? 'bg-[#E52521] text-white'
                        : 'bg-white/[0.08] text-white/85 hover:bg-white/15'
                    }`}
                  >
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="prop-open-stamps-vault"
                  onClick={() => onOpenImageStampVault?.()}
                  className="h-8 px-3 rounded-full bg-[#E52521] hover:bg-[#C81E1A] text-white text-[11px] font-extrabold inline-flex items-center gap-1.5 shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{t('editOpenStampsVault')}</span>
                </button>
              )}
            </>
          )}

          {/* 6) STICKY NOTE: Single Color Dot + Concise Hint */}
          {pillMode === 'note' && (
            <>
              <button
                type="button"
                data-testid="edit-quick-color-btn"
                onClick={() => togglePopover('color')}
                aria-label={t('editPickColor')}
                className={`w-7 h-7 rounded-full shrink-0 transition-transform active:scale-90 ${
                  openPopover === 'color'
                    ? 'ring-2 ring-[#E52521] ring-offset-2 ring-offset-[#141417]'
                    : 'ring-2 ring-white/35'
                }`}
                style={{ backgroundColor: activeColor === '#111111' ? '#FACC15' : activeColor }}
              />
              <span className="text-[11px] font-bold text-white/80 px-1 whitespace-nowrap">
                {t('editNoteHint')}
              </span>
            </>
          )}

          {/* 7) VANISHING PRESENTATION LASER PEN */}
          {pillMode === 'laser' && (
            <div className="flex items-center gap-2 px-1" data-testid="edit-laser-pill">
              <Sparkles className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
              <div className="flex items-center gap-1.5">
                {LASER_GLOW_COLORS.map((swatch) => {
                  const selected =
                    String(laserColor || '').toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      data-testid={`laser-color-${swatch.id}`}
                      onClick={() => onChangeLaserColor?.(swatch.hex)}
                      aria-label={lang === 'ar' ? swatch.labelAr : swatch.labelEn}
                      className={`w-6 h-6 rounded-full transition-transform active:scale-90 ${
                        selected
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-[#141417] scale-110'
                          : 'ring-1 ring-white/30'
                      }`}
                      style={{
                        backgroundColor: swatch.hex,
                        boxShadow: selected ? `0 0 10px ${swatch.hex}` : undefined,
                      }}
                    />
                  );
                })}
              </div>
              <span className="text-[11px] font-bold text-white/80 whitespace-nowrap hidden sm:inline">
                {lang === 'en' ? 'Vanishes in 1.5s' : 'يتلاشى تلقائياً'}
              </span>
            </div>
          )}

        </div>
        )}

        {/* ENLARGED HORIZONTAL SWIPEABLE BOTTOM EDIT TOOL STRIP (46px targets, 22px icons, hidden scrollbar) */}
        <div
          data-testid="edit-tool-strip"
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x' }}
          className="pointer-events-auto max-w-[calc(100vw-16px)] flex flex-nowrap items-center gap-2.5 px-3 py-1.5 overflow-x-auto overscroll-x-contain touch-pan-x [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] rounded-full bg-[#0A0A0A]/95 border border-white/14 shadow-[0_14px_40px_rgba(0,0,0,0.7)] text-white"
        >
          {/* Direct Paste Button inside Annotation Toolbar whenever clipboard holds an item */}
          {hasClipboardItem && (
            <button
              type="button"
              data-testid="edit-toolbar-paste-btn"
              style={QUICK_TOOL_BTN_STYLE}
              onClick={() => {
                triggerHaptic(10);
                onPasteClipboard?.();
              }}
              aria-label={lang === 'en' ? 'Paste' : 'لصق'}
              title={lang === 'en' ? 'Paste' : 'لصق'}
              className="touch-pan-x min-w-[46px] h-[46px] px-3.5 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white inline-flex items-center justify-center gap-1.5 shrink-0 shadow-md shadow-[#DC2626]/35 active:scale-95 transition-all"
            >
              <ClipboardPaste className="w-[22px] h-[22px] shrink-0" strokeWidth={2.2} />
              <span className="text-xs font-extrabold leading-none whitespace-nowrap">
                {lang === 'en' ? 'Paste' : 'لصق'}
              </span>
            </button>
          )}

          {TOOLS.map(({ id, label, Icon, longPressPopover }) => {
            const active = activeTool === id || (id === 'pen' && activeTool === 'eraser');
            const targetKey = `tool-${id}`;
            const handlers = bindQuickToolLongPress({
              targetKey,
              popoverName: longPressPopover,
              selectToolId: longPressPopover ? id : null,
              onTap: () => handleToolTap(id),
            });

            return (
              <button
                key={id}
                type="button"
                data-testid={`edit-tool-${id}`}
                aria-pressed={active}
                aria-label={label}
                title={label}
                {...handlers}
                className={`touch-pan-x relative min-w-[46px] h-[46px] rounded-full inline-flex items-center justify-center transition-all duration-200 shrink-0 active:scale-95 ${
                  active
                    ? 'bg-[#DC2626] text-white px-3.5 gap-2 shadow-md shadow-[#DC2626]/35'
                    : 'w-[46px] text-white/75 hover:text-white hover:bg-white/10'
                }`}
              >
                <LongPressRing active={longPressTarget === targetKey} />
                <Icon className="w-[22px] h-[22px] shrink-0" strokeWidth={active ? 2.35 : 2} />
                {active && (
                  <span
                    data-testid={`edit-tool-active-label-${id}`}
                    className="text-xs font-extrabold leading-none whitespace-nowrap"
                  >
                    {label}
                  </span>
                )}
              </button>
            );
          })}

          {/* Subtle Divider + Undo/Redo + Magnet Snap Toggle + Page Layers Quick Button */}
          <div className="w-px h-6 bg-white/15 shrink-0" />

          <button
            type="button"
            data-testid="edit-undo-btn"
            disabled={!canUndo}
            aria-label={t('editUndo')}
            title={t('editUndo')}
            style={QUICK_TOOL_BTN_STYLE}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (!canUndo) return;
              triggerHaptic(8);
              onUndo?.();
            }}
            className="touch-pan-x min-w-[46px] w-[46px] h-[46px] rounded-full inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 disabled:opacity-30 transition-all shrink-0 active:scale-95"
          >
            <Undo2 className="w-[22px] h-[22px] shrink-0" />
          </button>

          {canRedo && (
            <button
              type="button"
              data-testid="edit-redo-btn"
              aria-label={t('editRedo')}
              title={t('editRedo')}
              style={QUICK_TOOL_BTN_STYLE}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                triggerHaptic(8);
                onRedo?.();
              }}
              className="touch-pan-x min-w-[46px] w-[46px] h-[46px] rounded-full inline-flex items-center justify-center text-[#FB7185] hover:text-white hover:bg-white/10 transition-all shrink-0 active:scale-95"
            >
              <Redo2 className="w-[22px] h-[22px] shrink-0" />
            </button>
          )}

          <button
            type="button"
            data-testid="edit-snap-toggle-btn"
            aria-pressed={snapEnabled}
            aria-label={lang === 'en' ? 'Magnetic Snap' : 'المحاذاة المغناطيسية'}
            title={lang === 'en' ? 'Magnetic Snap' : 'المحاذاة المغناطيسية'}
            style={QUICK_TOOL_BTN_STYLE}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              triggerHaptic(8);
              onToggleSnap?.();
            }}
            className={`touch-pan-x min-w-[46px] w-[46px] h-[46px] rounded-full inline-flex items-center justify-center transition-all shrink-0 active:scale-95 ${
              snapEnabled
                ? 'bg-[#E11D48]/22 text-[#FB7185] border border-[#E11D48]/45'
                : 'text-white/55 hover:text-white hover:bg-white/10'
            }`}
          >
            <Magnet className="w-[22px] h-[22px] shrink-0" />
          </button>

          <button
            type="button"
            data-testid="edit-layers-btn"
            aria-label={lang === 'en' ? 'Page Layers' : 'طبقات الصفحة'}
            title={lang === 'en' ? 'Page Layers' : 'طبقات الصفحة'}
            style={QUICK_TOOL_BTN_STYLE}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              triggerHaptic(8);
              openingPointerIdRef.current = null;
              setOpenPopover(null);
              onOpenLayers?.();
            }}
            className="touch-pan-x relative min-w-[46px] w-[46px] h-[46px] rounded-full inline-flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 transition-all shrink-0 active:scale-95"
          >
            <Layers className="w-[22px] h-[22px] shrink-0" />
            {pageLayerCount > 0 && (
              <span
                data-testid="edit-layers-count-badge"
                className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E11D48] text-white text-[9px] font-black flex items-center justify-center tabular-nums shadow"
              >
                {pageLayerCount}
              </span>
            )}
          </button>
        </div>
      </footer>

      {/* V3.0 2-Tab Arabic / English Font Picker Popover */}
      {openPopover === 'font' && pillMode === 'text' && (
        <FontPickerPopover
          activeFontId={effectiveText.fontFamily}
          customFonts={customFonts}
          onSelectFont={(fontId) => patchText({ fontFamily: fontId })}
          onClose={() => setOpenPopover(null)}
        />
      )}

      {/* Export Annotated PDF Modal */}
      {exportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-reader-floating-ui="true"
          data-testid="export-annotated-modal"
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => !isExporting && closeExportModal()}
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
                onClick={closeExportModal}
                aria-label={t('close')}
                className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/14 flex items-center justify-center text-white/70 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              {canUpdateVault && (
                <button
                  type="button"
                  disabled={isExporting}
                  data-testid="export-update-vault-btn"
                  onClick={async () => {
                    await onExportUpdateVault?.();
                    closeExportModal();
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
                  await onExportDownload?.();
                  closeExportModal();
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
    </>
  );
}
