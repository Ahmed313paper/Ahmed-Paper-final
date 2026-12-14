import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  StickyNote,
  Trash2,
  Copy,
  ClipboardCopy,
  X,
  Check,
  RotateCw,
  ArrowUpToLine,
  ArrowDownToLine,
  Lock,
  Unlock,
  Layers,
  RotateCcw,
} from 'lucide-react';
import {
  BUILTIN_STAMPS,
  clamp01,
  computeImageEdgeCrop,
  getAnnotationBounds,
  hitTestLinearShape,
  hitTestStroke,
  isBoxBasedObject,
  isLinearShapeKind,
  makeAnnotationId,
  moveAnnotationByDelta,
  normalizeAnnotationCoordinates,
  normalizeCropInsets,
  pointsToSmoothSvgPath,
  resizeObjectWith8Handles,
  resolveAnnotationHex,
  resolveFontCss,
  resolvePageAtViewportPoint,
  shouldIgnorePalmPointer,
  snapAngleEndpoint,
  snapProportionalBox,
  snapRotationDegrees,
  transferAnnotationToPage,
} from '../../utils/annotationEngine.js';
import { formatArabicRelativeTime } from '../../utils/storage.js';
import { useI18n } from '../../utils/i18n.js';
import SmartGuidesOverlay, {
  computeSmartSnapAndGuides,
} from './SmartGuidesOverlay.jsx';

const EIGHT_HANDLES = [
  { id: 'nw', cls: '-top-2 -left-2 cursor-nwse-resize' },
  { id: 'n', cls: '-top-2 left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { id: 'ne', cls: '-top-2 -right-2 cursor-nesw-resize' },
  { id: 'e', cls: 'top-1/2 -right-2 -translate-y-1/2 cursor-ew-resize' },
  { id: 'se', cls: '-bottom-2 -right-2 cursor-nwse-resize' },
  { id: 's', cls: '-bottom-2 left-1/2 -translate-x-1/2 cursor-ns-resize' },
  { id: 'sw', cls: '-bottom-2 -left-2 cursor-nesw-resize' },
  { id: 'w', cls: 'top-1/2 -left-2 -translate-y-1/2 cursor-ew-resize' },
];

function getSvgDashArray(strokeStyle, strokePx) {
  if (strokeStyle === 'dashed') return `${Math.max(5, strokePx * 3.2)} ${Math.max(4, strokePx * 2.1)}`;
  if (strokeStyle === 'dotted') return `${Math.max(1.5, strokePx * 0.9)} ${Math.max(4, strokePx * 2.3)}`;
  return undefined;
}

function renderArrowheadPoints(tipX, tipY, fromX, fromY, headLen) {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  const p1x = tipX - headLen * Math.cos(angle - Math.PI / 6);
  const p1y = tipY - headLen * Math.sin(angle - Math.PI / 6);
  const p2x = tipX - headLen * Math.cos(angle + Math.PI / 6);
  const p2y = tipY - headLen * Math.sin(angle + Math.PI / 6);
  return `${tipX.toFixed(1)},${tipY.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
}

export default function AnnotationOverlay({
  pageNumber,
  width,
  height,
  isOledTone = false,
  editMode = false,
  activeTool = 'select', // 'select' | 'text' | 'shape' | 'image' | 'markup' | 'pen' | 'eraser' | 'note'
  penMode = 'pen', // 'pen' | 'marker'
  activeColor = '#E11D48',
  strokeWidth = 0.004,
  opacity = 0.95,
  textStyle = {},
  shapeStyle = {},
  angleSnap = false,
  snapEnabled = true,
  palmRejectionEnabled = false,
  customFonts = [],
  autoEditTextId = null,
  annotations = [],
  selectedId = null,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onDuplicateAnnotation,
  onCopyAnnotation,
  onReorderLayer,
  onToggleLock,
  onFlattenAnnotation,
  onInspectMarkupNote,
  onConsumedAutoEdit,
  onDraggingStateChange,
}) {
  const { lang, t } = useI18n();
  const overlayRef = useRef(null);
  const activePointersRef = useRef(new Set());
  const activePenTimerRef = useRef(null);
  const activePenDetectedRef = useRef(false);
  const pendingCreatedIdRef = useRef(null);
  // mode: 'draw' | 'erase' | 'shape-draw' | 'move' | 'resize' | 'crop' | 'rotate' | 'line-end' | 'callout-ptr'
  const dragSessionRef = useRef(null);

  const [draftStroke, setDraftStroke] = useState(null);
  const [draftShape, setDraftShape] = useState(null);
  const [erasingId, setErasingId] = useState(null);
  const [liveTransform, setLiveTransform] = useState(null); // { id, item }
  const [activeGuides, setActiveGuides] = useState(null);
  const [crossPageDrag, setCrossPageDrag] = useState(null); // { itemId, targetPage, dxPx, dyPx, elLeft, elTop, centerClientX, centerClientY }
  const crossPageDragRef = useRef(null);
  const dragTargetPageRef = useRef(pageNumber);
  const dragStateRef = useRef(null); // { itemId, originPage, targetPage, pointerId, elLeftAtStart, elTopAtStart, elWidthPx, elHeightPx, startClientX, startClientY, lastClientX, lastClientY }
  const [liveRotationBadge, setLiveRotationBadge] = useState(null); // number | null
  const [editingTextId, setEditingTextId] = useState(null);
  const [editingTextDraft, setEditingTextDraft] = useState('');
  const [openNoteId, setOpenNoteId] = useState(null);
  const [noteDraftText, setNoteDraftText] = useState('');

  // Clear open note or text inline editor if item disappears via Undo/Delete
  // (skip clearing while a freshly created item is propagating up to parent state)
  useEffect(() => {
    if (pendingCreatedIdRef.current && annotations.some((a) => a.id === pendingCreatedIdRef.current)) {
      pendingCreatedIdRef.current = null;
    }
    if (
      openNoteId &&
      openNoteId !== pendingCreatedIdRef.current &&
      !annotations.some((a) => a.id === openNoteId)
    ) {
      setOpenNoteId(null);
    }
    if (
      editingTextId &&
      editingTextId !== pendingCreatedIdRef.current &&
      !annotations.some((a) => a.id === editingTextId)
    ) {
      setEditingTextId(null);
    }
  }, [annotations, openNoteId, editingTextId]);

  useEffect(() => {
    if (!editMode) {
      setEditingTextId(null);
      setLiveTransform(null);
      setActiveGuides(null);
      setLiveRotationBadge(null);
      setDraftShape(null);
      setDraftStroke(null);
    }
  }, [editMode]);

  // Enter inline typing immediately when a text box is inserted via Long-Press Page Context Menu
  useEffect(() => {
    if (!autoEditTextId || !editMode) return;
    const found = annotations.find((a) => a.id === autoEditTextId && a.type === 'text');
    if (found) {
      setEditingTextId(found.id);
      setEditingTextDraft(found.text || '');
      onConsumedAutoEdit?.();
    }
  }, [autoEditTextId, editMode, annotations, onConsumedAutoEdit]);

  const getNormPoint = (clientX, clientY) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: 0.5, y: 0.5 };
    return {
      x: clamp01((clientX - rect.left) / rect.width),
      y: clamp01((clientY - rect.top) / rect.height),
    };
  };

  const getUnclampedNormPoint = (clientX, clientY) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return { x: 0.5, y: 0.5, rect: null };
    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
      rect,
    };
  };

  const isDrawOrEraseTool = editMode && (activeTool === 'pen' || activeTool === 'eraser');
  const isShapeTool = editMode && activeTool === 'shape';
  const isTextTool = editMode && activeTool === 'text';
  const isNoteTool = editMode && activeTool === 'note';
  const isSelectTool = editMode && (activeTool === 'select' || activeTool === 'image');

  const commitInlineTextEdit = (targetItem) => {
    if (!targetItem) {
      setEditingTextId(null);
      return;
    }
    const cleanText = editingTextDraft;
    setEditingTextId(null);
    if (cleanText !== (targetItem.text || '')) {
      onUpdateAnnotation?.({
        ...targetItem,
        text: cleanText,
        updatedAt: Date.now(),
      });
    }
  };

  const startInlineTextEdit = (item) => {
    if (!editMode || item.locked) return;
    setEditingTextId(item.id);
    setEditingTextDraft(item.text || '');
  };

  const eraseStrokeAt = (nx, ny) => {
    const strokes = annotations.filter(
      (a) => a && a.type === 'stroke' && a.visible !== false && !a.locked
    );
    for (let i = strokes.length - 1; i >= 0; i -= 1) {
      if (hitTestStroke(strokes[i], nx, ny, 0.02)) {
        const targetId = strokes[i].id;
        setErasingId(targetId);
        window.setTimeout(() => {
          setErasingId((curr) => (curr === targetId ? null : curr));
        }, 120);
        onDeleteAnnotation?.(targetId);
        return true;
      }
    }
    return false;
  };

  const handleSurfacePointerDown = (e) => {
    if (e.pointerType === 'pen') {
      activePenDetectedRef.current = true;
      if (activePenTimerRef.current) window.clearTimeout(activePenTimerRef.current);
      activePenTimerRef.current = window.setTimeout(() => {
        activePenDetectedRef.current = false;
      }, 1500);
    }

    activePointersRef.current.add(e.pointerId);

    // Abort single-finger draw if 2+ fingers touch (preserve 60fps two-finger pinch-to-zoom)
    if (activePointersRef.current.size > 1) {
      if (dragSessionRef.current?.mode === 'draw' || dragSessionRef.current?.mode === 'shape-draw') {
        dragSessionRef.current = null;
        setDraftStroke(null);
        setDraftShape(null);
      }
      return;
    }

    if (!editMode) return;

    // Smart Stylus & Palm Rejection during pen/eraser drawing
    if (
      (activeTool === 'pen' || activeTool === 'eraser') &&
      shouldIgnorePalmPointer(e, {
        stylusOnlyMode: palmRejectionEnabled,
        activePenDetected: activePenDetectedRef.current,
      })
    ) {
      return;
    }

    // If currently inline editing a text box and user clicks outside, commit first
    if (editingTextId) {
      const currentEditing = annotations.find((a) => a.id === editingTextId);
      commitInlineTextEdit(currentEditing);
    }

    const pt = getNormPoint(e.clientX, e.clientY);

    if (activeTool === 'pen') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const isMarker = penMode === 'marker';
      const pressure =
        e.pointerType === 'pen' && Number.isFinite(e.pressure) && e.pressure > 0
          ? Number(Math.max(0.15, Math.min(1, e.pressure)).toFixed(3))
          : 0.5;
      const newStroke = {
        id: makeAnnotationId('stroke'),
        type: 'stroke',
        pageNumber,
        mode: isMarker ? 'marker' : 'pen',
        color: activeColor,
        widthNorm: isMarker ? Math.max(strokeWidth * 2.2, 0.014) : strokeWidth,
        opacity: isMarker ? Math.min(opacity, 0.42) : opacity,
        points: [{ x: pt.x, y: pt.y, p: pressure }],
        createdAt: Date.now(),
      };
      dragSessionRef.current = {
        mode: 'draw',
        pointerId: e.pointerId,
        stroke: newStroke,
      };
      setDraftStroke(newStroke);
      onSelectAnnotation?.(null);
      return;
    }

    if (activeTool === 'eraser') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragSessionRef.current = { mode: 'erase', pointerId: e.pointerId };
      eraseStrokeAt(pt.x, pt.y);
      return;
    }

    if (activeTool === 'text') {
      e.preventDefault();
      e.stopPropagation();
      const boxW = 0.34;
      const boxH = 0.095;
      const nx = Math.max(0.02, Math.min(1 - boxW - 0.02, pt.x - boxW * 0.15));
      const ny = Math.max(0.02, Math.min(1 - boxH - 0.02, pt.y - boxH * 0.35));
      const newText = normalizeAnnotationCoordinates({
        id: makeAnnotationId('text'),
        type: 'text',
        pageNumber,
        x: nx,
        y: ny,
        width: boxW,
        height: boxH,
        rotation: 0,
        visible: true,
        locked: false,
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
      });
      pendingCreatedIdRef.current = newText.id;
      onAddAnnotation?.(newText);
      onSelectAnnotation?.(newText.id);
      setEditingTextId(newText.id);
      setEditingTextDraft('');
      return;
    }

    if (activeTool === 'shape') {
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const kind = shapeStyle.shapeKind || 'rect';
      const baseShape = isLinearShapeKind(kind)
        ? {
            id: makeAnnotationId('shape'),
            type: 'shape',
            shapeKind: kind,
            pageNumber,
            x1: pt.x,
            y1: pt.y,
            x2: pt.x,
            y2: pt.y,
            strokeColor: shapeStyle.strokeColor || '#E52521',
            strokeWidth: shapeStyle.strokeWidth || 3,
            strokeStyle: shapeStyle.strokeStyle || 'solid',
            opacity: shapeStyle.opacity ?? 1,
            createdAt: Date.now(),
          }
        : {
            id: makeAnnotationId('shape'),
            type: 'shape',
            shapeKind: kind,
            pageNumber,
            x: pt.x,
            y: pt.y,
            width: 0.02,
            height: 0.02,
            rotation: 0,
            strokeColor: shapeStyle.strokeColor || '#E52521',
            fillColor:
              kind === 'callout'
                ? shapeStyle.fillColor && shapeStyle.fillColor !== 'transparent'
                  ? shapeStyle.fillColor
                  : '#FFFDF5'
                : shapeStyle.fillColor || 'transparent',
            strokeWidth: shapeStyle.strokeWidth || 3,
            strokeStyle: shapeStyle.strokeStyle || 'solid',
            cornerRadius: shapeStyle.cornerRadius ?? 8,
            opacity: shapeStyle.opacity ?? 1,
            ...(kind === 'callout'
              ? {
                  text: t('editCalloutPlaceholder'),
                  fontFamily: textStyle.fontFamily || 'Cairo',
                  fontSize: 14,
                  textColor: '#18181B',
                  pointerX: clamp01(pt.x + 0.05),
                  pointerY: clamp01(pt.y + 0.14),
                }
              : {}),
            createdAt: Date.now(),
          };

      dragSessionRef.current = {
        mode: 'shape-draw',
        pointerId: e.pointerId,
        startPt: pt,
        shape: baseShape,
      };
      setDraftShape(baseShape);
      onSelectAnnotation?.(null);
      return;
    }

    if (activeTool === 'note') {
      e.preventDefault();
      e.stopPropagation();
      const newNote = {
        id: makeAnnotationId('note'),
        type: 'note',
        pageNumber,
        x: pt.x,
        y: pt.y,
        color: activeColor === '#111111' ? '#FACC15' : activeColor,
        text: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      pendingCreatedIdRef.current = newNote.id;
      onAddAnnotation?.(newNote);
      onSelectAnnotation?.(newNote.id);
      setOpenNoteId(newNote.id);
      setNoteDraftText('');
      return;
    }

    if (isSelectTool) {
      // Check linear shapes & freehand strokes on the canvas surface (skip hidden or locked items)
      for (let i = annotations.length - 1; i >= 0; i -= 1) {
        const item = annotations[i];
        if (!item || item.visible === false || item.locked) continue;
        if (item.type === 'shape' && isLinearShapeKind(item.shapeKind)) {
          if (hitTestLinearShape(item, pt.x, pt.y, 0.024)) {
            e.stopPropagation();
            onSelectAnnotation?.(item.id);
            startObjectMove(e, item);
            return;
          }
        } else if (item.type === 'stroke') {
          if (hitTestStroke(item, pt.x, pt.y, 0.018)) {
            e.stopPropagation();
            onSelectAnnotation?.(item.id);
            startObjectMove(e, item);
            return;
          }
        }
      }
      onSelectAnnotation?.(null);
    }
  };

  const collectSiblingBoxes = (excludeId) => {
    const out = [];
    for (let i = 0; i < annotations.length; i += 1) {
      const a = annotations[i];
      if (!a || a.id === excludeId || a.visible === false) continue;
      if (a.type === 'stroke' || a.type === 'markup') continue;
      const b = getAnnotationBounds(a);
      if (b) out.push(b);
    }
    return out;
  };

  const startObjectMove = (e, item) => {
    if (!editMode || item.locked) return;
    if (editingTextId === item.id) return;
    e.stopPropagation();
    overlayRef.current?.setPointerCapture?.(e.pointerId);
    const startPt = getNormPoint(e.clientX, e.clientY);
    const startBounds = getAnnotationBounds(item);
    const overlayRect = overlayRef.current?.getBoundingClientRect();
    const oLeft = overlayRect ? overlayRect.left : 0;
    const oTop = overlayRect ? overlayRect.top : 0;
    const oWidth = overlayRect && overlayRect.width > 0 ? overlayRect.width : width;
    const oHeight = overlayRect && overlayRect.height > 0 ? overlayRect.height : height;
    const normX = startBounds ? startBounds.x : (item.xNorm ?? item.x ?? startPt.x);
    const normY = startBounds ? startBounds.y : (item.yNorm ?? item.y ?? startPt.y);
    const normW = startBounds ? startBounds.width : 0;
    const normH = startBounds ? startBounds.height : 0;
    const elLeftAtStart = oLeft + normX * oWidth;
    const elTopAtStart = oTop + normY * oHeight;
    const elWidthPx = normW * oWidth;
    const elHeightPx = normH * oHeight;

    onDraggingStateChange?.(true);
    dragTargetPageRef.current = pageNumber;
    dragStateRef.current = {
      itemId: item.id,
      originPage: pageNumber,
      targetPage: pageNumber,
      pointerId: e.pointerId,
      elLeftAtStart,
      elTopAtStart,
      elWidthPx,
      elHeightPx,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
    };
    dragSessionRef.current = {
      mode: 'move',
      pointerId: e.pointerId,
      item,
      startPt,
      startClientX: e.clientX,
      startClientY: e.clientY,
      latestItem: item,
      moved: false,
      cachedSiblings: isBoxBasedObject(item) ? collectSiblingBoxes(item.id) : [],
      wasSnappedX: false,
      wasSnappedY: false,
    };
  };

  const start8HandleResize = (e, item, handle) => {
    if (!editMode || item.locked) return;
    e.stopPropagation();
    e.preventDefault();
    overlayRef.current?.setPointerCapture?.(e.pointerId);
    const startPt = getNormPoint(e.clientX, e.clientY);
    const isImageEdgeCrop =
      (item.type === 'image' || (item.type === 'stamp' && Boolean(item.dataUrl))) &&
      (handle === 'n' || handle === 's' || handle === 'e' || handle === 'w');
    dragSessionRef.current = {
      mode: isImageEdgeCrop ? 'crop' : 'resize',
      pointerId: e.pointerId,
      item,
      handle,
      startPt,
      latestItem: item,
      moved: false,
      cachedSiblings: !isImageEdgeCrop && isBoxBasedObject(item) ? collectSiblingBoxes(item.id) : [],
      wasSnappedX: false,
      wasSnappedY: false,
    };
  };

  const startObjectRotate = (e, item) => {
    if (!editMode || item.locked) return;
    e.stopPropagation();
    e.preventDefault();
    overlayRef.current?.setPointerCapture?.(e.pointerId);
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const cx = (item.x + item.width / 2) * rect.width;
    const cy = (item.y + item.height / 2) * rect.height;
    dragSessionRef.current = {
      mode: 'rotate',
      pointerId: e.pointerId,
      item,
      centerClientX: rect.left + cx,
      centerClientY: rect.top + cy,
      latestItem: item,
      moved: false,
    };
    setLiveRotationBadge(Math.round(item.rotation || 0));
  };

  const startLinearEndpointDrag = (e, item, endpointKey) => {
    if (!editMode || item.locked) return;
    e.stopPropagation();
    e.preventDefault();
    overlayRef.current?.setPointerCapture?.(e.pointerId);
    dragSessionRef.current = {
      mode: 'line-end',
      pointerId: e.pointerId,
      item,
      endpointKey, // 'start' | 'end'
      latestItem: item,
      moved: false,
    };
  };

  const startCalloutPointerDrag = (e, item) => {
    if (!editMode || item.locked) return;
    e.stopPropagation();
    e.preventDefault();
    overlayRef.current?.setPointerCapture?.(e.pointerId);
    dragSessionRef.current = {
      mode: 'callout-ptr',
      pointerId: e.pointerId,
      item,
      latestItem: item,
      moved: false,
    };
  };

  const handleSurfacePointerMove = (e) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    if (activePointersRef.current.size > 1) return;

    const pt = getNormPoint(e.clientX, e.clientY);
    const pageRatio = width / Math.max(1, height);
    const shouldSnap = Boolean(angleSnap || e.shiftKey);

    if (session.mode === 'draw') {
      const pts = session.stroke.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.0025) {
        const pressure =
          e.pointerType === 'pen' && Number.isFinite(e.pressure) && e.pressure > 0
            ? Number(Math.max(0.15, Math.min(1, e.pressure)).toFixed(3))
            : 0.5;
        const updated = { ...session.stroke, points: [...pts, { x: pt.x, y: pt.y, p: pressure }] };
        session.stroke = updated;
        setDraftStroke(updated);
      }
      return;
    }

    if (session.mode === 'erase') {
      eraseStrokeAt(pt.x, pt.y);
      return;
    }

    if (session.mode === 'shape-draw') {
      const kind = session.shape.shapeKind;
      if (isLinearShapeKind(kind)) {
        const endPt = shouldSnap
          ? snapAngleEndpoint(session.startPt.x, session.startPt.y, pt.x, pt.y, pageRatio)
          : pt;
        const updated = { ...session.shape, x2: endPt.x, y2: endPt.y };
        session.shape = updated;
        setDraftShape(updated);
      } else {
        const box = shouldSnap
          ? snapProportionalBox(session.startPt.x, session.startPt.y, pt.x, pt.y, pageRatio)
          : {
              x: Math.min(session.startPt.x, pt.x),
              y: Math.min(session.startPt.y, pt.y),
              width: Math.max(0.02, Math.abs(pt.x - session.startPt.x)),
              height: Math.max(0.02, Math.abs(pt.y - session.startPt.y)),
            };
        const updated = {
          ...session.shape,
          ...box,
          ...(kind === 'callout'
            ? {
                pointerX: clamp01(box.x + box.width * 0.25),
                pointerY: clamp01(box.y + box.height + 0.07),
              }
            : {}),
        };
        session.shape = updated;
        setDraftShape(updated);
      }
      return;
    }

    if (session.mode === 'move') {
      const rawPt = getUnclampedNormPoint(e.clientX, e.clientY);
      const rawDx = rawPt.x - session.startPt.x;
      const rawDy = rawPt.y - session.startPt.y;
      if (Math.hypot(rawDx, rawDy) > 0.003) session.moved = true;

      // Single-source-of-truth cross-page hit-test using dragged element's screen centerY
      const overlayRect = rawPt.rect;
      const ds = dragStateRef.current;
      const deltaClientX = e.clientX - (ds?.startClientX ?? session.startClientX ?? e.clientX);
      const deltaClientY = e.clientY - (ds?.startClientY ?? session.startClientY ?? e.clientY);
      if (ds) {
        ds.lastClientX = e.clientX;
        ds.lastClientY = e.clientY;
      }

      const curElLeft = ds ? ds.elLeftAtStart + deltaClientX : e.clientX;
      const curElTop = ds ? ds.elTopAtStart + deltaClientY : e.clientY;
      const elemCenterClientX = ds ? curElLeft + ds.elWidthPx / 2 : e.clientX;
      const elemCenterClientY = ds ? curElTop + ds.elHeightPx / 2 : e.clientY;

      const resolvedTargetPage = resolvePageAtViewportPoint(elemCenterClientY) ?? pageNumber;
      dragTargetPageRef.current = resolvedTargetPage;
      if (ds) {
        ds.targetPage = resolvedTargetPage;
      }

      if (resolvedTargetPage !== pageNumber) {
        const scaleX = overlayRect && overlayRect.width > 0 ? width / overlayRect.width : 1;
        const scaleY = overlayRect && overlayRect.height > 0 ? height / overlayRect.height : 1;
        const nextCross = {
          itemId: session.item.id,
          targetPage: resolvedTargetPage,
          dxPx: deltaClientX * scaleX,
          dyPx: deltaClientY * scaleY,
          elLeft: curElLeft,
          elTop: curElTop,
          centerClientX: elemCenterClientX,
          centerClientY: elemCenterClientY,
        };
        crossPageDragRef.current = nextCross;
        setCrossPageDrag(nextCross);
        setActiveGuides([]);
        session.latestItem = session.item;
        setLiveTransform({ id: session.item.id, item: session.item });
        return;
      }

      if (crossPageDragRef.current) {
        crossPageDragRef.current = null;
        setCrossPageDrag(null);
      }

      const dx = pt.x - session.startPt.x;
      const dy = pt.y - session.startPt.y;
      let nextItem = moveAnnotationByDelta(session.item, dx, dy);

      if (isBoxBasedObject(nextItem)) {
        const snapRes = computeSmartSnapAndGuides({
          activeBox: {
            x: nextItem.xNorm ?? nextItem.x,
            y: nextItem.yNorm ?? nextItem.y,
            width: nextItem.wNorm ?? nextItem.width,
            height: nextItem.hNorm ?? nextItem.height,
          },
          siblings: session.cachedSiblings || [],
          pageWidth: width,
          pageHeight: height,
          mode: 'drag',
          snapThresholdPx: 7,
          enabled: snapEnabled,
        });

        const snapDx = snapRes.box.x - (nextItem.xNorm ?? nextItem.x);
        const snapDy = snapRes.box.y - (nextItem.yNorm ?? nextItem.y);
        nextItem = {
          ...nextItem,
          x: snapRes.box.x,
          y: snapRes.box.y,
          width: snapRes.box.width,
          height: snapRes.box.height,
          xNorm: snapRes.box.x,
          yNorm: snapRes.box.y,
          wNorm: snapRes.box.width,
          hNorm: snapRes.box.height,
          ...(nextItem.type === 'shape' && nextItem.shapeKind === 'callout'
            ? {
                pointerX: clamp01((nextItem.pointerX ?? snapRes.box.x) + snapDx),
                pointerY: clamp01((nextItem.pointerY ?? snapRes.box.y) + snapDy),
              }
            : {}),
        };

        if (
          (!session.wasSnappedX && snapRes.snappedX) ||
          (!session.wasSnappedY && snapRes.snappedY)
        ) {
          try {
            navigator.vibrate?.(10);
          } catch {
            // ignore haptic errors
          }
        }
        session.wasSnappedX = snapRes.snappedX;
        session.wasSnappedY = snapRes.snappedY;
        setActiveGuides(snapRes.guides);
      }

      session.latestItem = nextItem;
      setLiveTransform({ id: nextItem.id, item: nextItem });
      return;
    }

    if (session.mode === 'crop') {
      const dx = pt.x - session.startPt.x;
      const dy = pt.y - session.startPt.y;
      if (Math.hypot(dx, dy) > 0.002) session.moved = true;
      const nextItem = computeImageEdgeCrop(session.item, session.handle, dx, dy);
      session.latestItem = nextItem;
      setLiveTransform({ id: nextItem.id, item: nextItem });
      return;
    }

    if (session.mode === 'resize') {
      const dx = pt.x - session.startPt.x;
      const dy = pt.y - session.startPt.y;
      if (Math.hypot(dx, dy) > 0.002) session.moved = true;
      const lockAspect =
        session.item.type === 'signature'
          ? true
          : session.item.type === 'image' || session.item.type === 'stamp'
            ? session.item.aspectLocked !== false
            : Boolean(e.shiftKey || angleSnap);
      let nextItem = resizeObjectWith8Handles(session.item, session.handle, dx, dy, {
        lockAspect,
        pageRatio,
      });

      if (isBoxBasedObject(nextItem)) {
        const snapRes = computeSmartSnapAndGuides({
          activeBox: {
            x: nextItem.xNorm ?? nextItem.x,
            y: nextItem.yNorm ?? nextItem.y,
            width: nextItem.wNorm ?? nextItem.width,
            height: nextItem.hNorm ?? nextItem.height,
          },
          siblings: session.cachedSiblings || [],
          pageWidth: width,
          pageHeight: height,
          mode: 'resize',
          handle: session.handle,
          snapThresholdPx: 7,
          enabled: snapEnabled,
        });

        if (!lockAspect) {
          nextItem = {
            ...nextItem,
            x: snapRes.box.x,
            y: snapRes.box.y,
            width: snapRes.box.width,
            height: snapRes.box.height,
            xNorm: snapRes.box.x,
            yNorm: snapRes.box.y,
            wNorm: snapRes.box.width,
            hNorm: snapRes.box.height,
          };
        }

        if (
          (!session.wasSnappedX && snapRes.snappedX) ||
          (!session.wasSnappedY && snapRes.snappedY)
        ) {
          try {
            navigator.vibrate?.(10);
          } catch {
            // ignore haptic errors
          }
        }
        session.wasSnappedX = snapRes.snappedX;
        session.wasSnappedY = snapRes.snappedY;
        setActiveGuides(snapRes.guides);
      }

      session.latestItem = nextItem;
      setLiveTransform({ id: nextItem.id, item: nextItem });
      return;
    }

    if (session.mode === 'rotate') {
      const angleRad = Math.atan2(
        e.clientY - session.centerClientY,
        e.clientX - session.centerClientX
      );
      // Handle sits at top (-90deg), so +90deg maps top to 0°
      const rawDeg = (angleRad * 180) / Math.PI + 90;
      const snappedDeg = snapRotationDegrees(rawDeg, 5);
      session.moved = true;
      const nextItem = { ...session.item, rotation: snappedDeg };
      session.latestItem = nextItem;
      setLiveTransform({ id: nextItem.id, item: nextItem });
      setLiveRotationBadge(snappedDeg);
      return;
    }

    if (session.mode === 'line-end') {
      session.moved = true;
      const anchor =
        session.endpointKey === 'start'
          ? { x: session.item.x2, y: session.item.y2 }
          : { x: session.item.x1, y: session.item.y1 };
      const targetPt = shouldSnap
        ? snapAngleEndpoint(anchor.x, anchor.y, pt.x, pt.y, pageRatio)
        : pt;
      const nextItem =
        session.endpointKey === 'start'
          ? { ...session.item, x1: targetPt.x, y1: targetPt.y }
          : { ...session.item, x2: targetPt.x, y2: targetPt.y };
      session.latestItem = nextItem;
      setLiveTransform({ id: nextItem.id, item: nextItem });
      return;
    }

    if (session.mode === 'callout-ptr') {
      session.moved = true;
      const nextItem = { ...session.item, pointerX: pt.x, pointerY: pt.y };
      session.latestItem = nextItem;
      setLiveTransform({ id: nextItem.id, item: nextItem });
    }
  };

  const handleSurfacePointerUp = (e) => {
    activePointersRef.current.delete(e.pointerId);
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== e.pointerId) return;

    // Synchronously capture cross-page drag destination BEFORE clearing any refs
    const ds = dragStateRef.current;
    const destPage = dragTargetPageRef.current || ds?.targetPage || crossPageDragRef.current?.targetPage || pageNumber;
    const originPage = ds?.originPage ?? pageNumber;
    const hasCrossTransfer =
      session.mode === 'move' &&
      Number.isFinite(destPage) &&
      destPage >= 1 &&
      destPage !== originPage;

    dragSessionRef.current = null;
    dragStateRef.current = null;
    dragTargetPageRef.current = pageNumber;
    crossPageDragRef.current = null;
    setCrossPageDrag(null);
    setLiveRotationBadge(null);
    setActiveGuides(null);

    if (session.mode === 'draw') {
      const finished = session.stroke;
      setDraftStroke(null);
      if (finished && finished.points.length > 0) {
        onAddAnnotation?.(normalizeAnnotationCoordinates(finished));
      }
      return;
    }

    if (session.mode === 'shape-draw') {
      let finished = session.shape;
      setDraftShape(null);
      if (finished) {
        // Give single-tap a sensible default size so users can also tap-to-place a shape
        if (isLinearShapeKind(finished.shapeKind)) {
          if (Math.hypot(finished.x2 - finished.x1, finished.y2 - finished.y1) < 0.015) {
            finished = {
              ...finished,
              x2: clamp01(finished.x1 + 0.22),
              y2: finished.y1,
            };
          }
        } else if (finished.width < 0.035 && finished.height < 0.035) {
          const defW = finished.shapeKind === 'callout' ? 0.3 : 0.22;
          const defH = finished.shapeKind === 'callout' ? 0.12 : 0.14;
          finished = {
            ...finished,
            x: Math.max(0.02, Math.min(1 - defW - 0.02, finished.x)),
            y: Math.max(0.02, Math.min(1 - defH - 0.02, finished.y)),
            width: defW,
            height: defH,
            ...(finished.shapeKind === 'callout'
              ? {
                  pointerX: clamp01(finished.x + defW * 0.25),
                  pointerY: clamp01(finished.y + defH + 0.07),
                }
              : {}),
          };
        }
        const normalizedShape = normalizeAnnotationCoordinates(finished);
        onAddAnnotation?.(normalizedShape);
        onSelectAnnotation?.(normalizedShape.id);
      }
      return;
    }

    if (hasCrossTransfer) {
      onDraggingStateChange?.(false);
      setLiveTransform(null);

      const destEl =
        typeof document !== 'undefined'
          ? document.querySelector(`[data-page-number="${destPage}"]`)
          : null;
      const destRect = destEl?.getBoundingClientRect?.() || null;

      let localCx = 0.5;
      let localCy = 0.5;
      if (destRect && destRect.width > 0 && destRect.height > 0 && ds) {
        const dropClientX = Number.isFinite(e.clientX) && (e.clientX !== 0 || e.clientY !== 0)
          ? e.clientX
          : ds.lastClientX;
        const dropClientY = Number.isFinite(e.clientY) && (e.clientX !== 0 || e.clientY !== 0)
          ? e.clientY
          : ds.lastClientY;
        const dx = dropClientX - ds.startClientX;
        const dy = dropClientY - ds.startClientY;
        const elLeft = ds.elLeftAtStart + dx;
        const elTop = ds.elTopAtStart + dy;
        const localW = Math.min(1, Math.max(0, ds.elWidthPx / destRect.width));
        const localH = Math.min(1, Math.max(0, ds.elHeightPx / destRect.height));
        const rawLeft = (elLeft - destRect.left) / destRect.width;
        const rawTop = (elTop - destRect.top) / destRect.height;
        const clampedLeft = Math.max(0, Math.min(1 - localW, rawLeft));
        const clampedTop = Math.max(0, Math.min(1 - localH, rawTop));
        localCx = clamp01(clampedLeft + localW / 2);
        localCy = clamp01(clampedTop + localH / 2);
      }

      const transferred = transferAnnotationToPage(
        session.item,
        destPage,
        localCx,
        localCy
      );
      if (transferred) {
        try {
          navigator.vibrate?.(12);
        } catch {
          // ignore
        }
        onUpdateAnnotation?.(transferred);
        onSelectAnnotation?.(transferred.id);
      }
      return;
    }

    onDraggingStateChange?.(false);

    if (
      (session.mode === 'move' ||
        session.mode === 'resize' ||
        session.mode === 'crop' ||
        session.mode === 'rotate' ||
        session.mode === 'line-end' ||
        session.mode === 'callout-ptr') &&
      session.moved &&
      session.latestItem
    ) {
      onUpdateAnnotation?.(normalizeAnnotationCoordinates(session.latestItem));
    }
    setLiveTransform(null);
  };

  // Sort all visible annotations strictly by ascending zIndex (stable tie-break on insertion order)
  const resolvedAnnotations = useMemo(() => {
    const mapped = annotations
      .filter((item) => item && item.visible !== false)
      .map((item, idx) => ({
        item: liveTransform && liveTransform.id === item.id ? liveTransform.item : item,
        idx,
      }));
    mapped.sort((a, b) => {
      const za = typeof a.item.zIndex === 'number' ? a.item.zIndex : a.idx;
      const zb = typeof b.item.zIndex === 'number' ? b.item.zIndex : b.idx;
      return za - zb || a.idx - b.idx;
    });
    return mapped.map((m) => m.item);
  }, [annotations, liveTransform]);

  // Unified CSS stacking order map so ink strokes, linear shapes, boxes, and notes obey identical zIndex ordering
  const zOrderMap = useMemo(() => {
    const map = new Map();
    resolvedAnnotations.forEach((item, idx) => {
      map.set(item.id, 10 + idx);
    });
    return map;
  }, [resolvedAnnotations]);

  const markups = resolvedAnnotations.filter((a) => a.type === 'markup');
  const strokes = resolvedAnnotations.filter((a) => a.type === 'stroke');
  const linearShapes = resolvedAnnotations.filter(
    (a) => a.type === 'shape' && isLinearShapeKind(a.shapeKind)
  );
  const calloutShapes = resolvedAnnotations.filter(
    (a) => a.type === 'shape' && a.shapeKind === 'callout'
  );
  // All box-based objects rendered in exact zIndex order
  const layeredBoxObjects = resolvedAnnotations.filter(
    (a) =>
      a.type === 'text' ||
      a.type === 'image' ||
      a.type === 'stamp' ||
      a.type === 'signature' ||
      (a.type === 'shape' && !isLinearShapeKind(a.shapeKind))
  );
  const notes = resolvedAnnotations.filter((a) => a.type === 'note');
  const inkGroupCssZ =
    strokes.length > 0
      ? Math.max(...strokes.map((s) => zOrderMap.get(s.id) || 10))
      : 10;

  const selectedItem =
    editMode && selectedId
      ? resolvedAnnotations.find((a) => a.id === selectedId && !a.locked) || null
      : null;
  const selectedBounds = selectedItem ? getAnnotationBounds(selectedItem) : null;
  const openNote = openNoteId
    ? resolvedAnnotations.find((a) => a.id === openNoteId && a.type === 'note') || null
    : null;

  const openNoteEditor = (note) => {
    setOpenNoteId(note.id);
    setNoteDraftText(note.text || '');
  };

  const saveOpenNote = (e) => {
    e?.preventDefault?.();
    if (!openNote) return;
    onUpdateAnnotation?.({
      ...openNote,
      text: noteDraftText.trim(),
      updatedAt: Date.now(),
    });
    setOpenNoteId(null);
  };

  const surfaceCapturesPointers =
    isDrawOrEraseTool || isShapeTool || isTextTool || isNoteTool || isSelectTool;
  const activelyTransforming = Boolean(dragSessionRef.current);

  const renderSelectionChrome = (item) => {
    if (!editMode || selectedId !== item.id) return null;
    if (item.locked) {
      return (
        <div
          data-testid={`locked-badge-${item.id}`}
          className="absolute -top-2.5 -right-2.5 w-6 h-6 rounded-full bg-[#141418] border border-[#E52521] text-[#E52521] flex items-center justify-center shadow-md pointer-events-none"
        >
          <Lock className="w-3 h-3" />
        </div>
      );
    }
    return (
      <>
        {/* Top Rotation Handle Stem + Circular Button */}
        <div
          className="absolute left-1/2 -translate-x-1/2 -top-8 flex flex-col items-center pointer-events-auto"
          onPointerDown={(e) => startObjectRotate(e, item)}
        >
          <button
            type="button"
            data-testid={`rotate-handle-${item.id}`}
            aria-label="Rotate"
            title={t('editRotateHandleHint')}
            className="w-6 h-6 rounded-full bg-[#141418] border-2 border-[#E52521] text-white hover:bg-[#E52521] flex items-center justify-center shadow-md cursor-grab active:cursor-grabbing"
          >
            <RotateCw className="w-3 h-3" />
          </button>
          <div className="w-0.5 h-2.5 bg-[#E52521]" />
          {liveRotationBadge !== null && liveTransform?.id === item.id && (
            <span
              data-testid="live-rotation-badge"
              dir="ltr"
              className="absolute -top-7 px-2 py-0.5 rounded-full bg-[#111114]/95 border border-[#E52521]/70 text-white text-[10px] font-mono font-extrabold tabular-nums shadow-lg whitespace-nowrap"
            >
              {liveRotationBadge}°
            </span>
          )}
        </div>

        {/* 8 Precision Handles: 4 corners resize; for images/stamps, 4 edge midpoint bars perform live non-destructive crop */}
        {EIGHT_HANDLES.map((handle) => {
          const isImageEdgeCrop =
            (item.type === 'image' || (item.type === 'stamp' && Boolean(item.dataUrl))) &&
            (handle.id === 'n' || handle.id === 's' || handle.id === 'e' || handle.id === 'w');
          const isHorizBar = isImageEdgeCrop && (handle.id === 'n' || handle.id === 's');
          const isVertBar = isImageEdgeCrop && (handle.id === 'e' || handle.id === 'w');
          return (
            <button
              key={handle.id}
              type="button"
              data-testid={isImageEdgeCrop ? `crop-handle-${handle.id}` : `resize-handle-${handle.id}`}
              onPointerDown={(e) => start8HandleResize(e, item, handle.id)}
              aria-label={isImageEdgeCrop ? `Crop ${handle.id}` : `Resize ${handle.id}`}
              title={isImageEdgeCrop ? (lang === 'ar' ? 'اسحب للقص المباشر' : 'Drag to crop edge') : undefined}
              className={`absolute ${handle.cls} ${
                isHorizBar
                  ? 'w-7 h-2 rounded-full bg-[#E52521] border border-white'
                  : isVertBar
                    ? 'w-2 h-7 rounded-full bg-[#E52521] border border-white'
                    : 'w-3.5 h-3.5 rounded-full bg-white border-2 border-[#E52521]'
              } shadow-md pointer-events-auto`}
            />
          );
        })}
      </>
    );
  };

  return (
    <div
      ref={overlayRef}
      data-testid={`annotation-overlay-${pageNumber}`}
      data-edit-active={editMode ? 'true' : 'false'}
      onPointerDown={handleSurfacePointerDown}
      onPointerMove={handleSurfacePointerMove}
      onPointerUp={handleSurfacePointerUp}
      onPointerCancel={handleSurfacePointerUp}
      onLostPointerCapture={handleSurfacePointerUp}
      style={{
        touchAction: isDrawOrEraseTool || isShapeTool || activelyTransforming ? 'none' : 'auto',
      }}
      className={`absolute inset-0 ${
        isDrawOrEraseTool || isShapeTool || isNoteTool
          ? 'z-30 cursor-crosshair'
          : isTextTool
            ? 'z-30 cursor-text'
            : isSelectTool
              ? 'z-30'
              : 'z-[25] pointer-events-none'
      } ${surfaceCapturesPointers ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      {/* 1. Markup Layer (Highlights, Underlines, Strikethroughs) */}
      <div className="absolute inset-0 pointer-events-none">
        {markups.map((mk) => {
          const hex = resolveAnnotationHex(mk.color, '#FACC15');
          const style = mk.style || 'highlight';
          const op = Math.max(0.18, Math.min(0.95, Number(mk.opacity) || 0.36));
          const isSel = editMode && selectedId === mk.id;
          const canTapMarkup = !mk.locked && (isSelectTool || (!editMode && Boolean(mk.note || mk.text)));

          return (
            <React.Fragment key={mk.id}>
              {(mk.rects || []).map((rect, idx) => {
                if (style === 'underline') {
                  return (
                    <button
                      key={`${mk.id}-${idx}`}
                      type="button"
                      data-reader-highlight="true"
                      data-testid={`annotation-markup-${mk.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (editMode) onSelectAnnotation?.(mk.id);
                        else onInspectMarkupNote?.(mk);
                      }}
                      style={{
                        left: `${rect.x * 100}%`,
                        top: `${(rect.y + rect.height) * 100}%`,
                        width: `${Math.max(rect.width * 100, 1.5)}%`,
                        height: '3px',
                        backgroundColor: hex,
                        opacity: Math.min(1, op + 0.4),
                      }}
                      className={`absolute rounded-full -translate-y-1/2 ${
                        canTapMarkup ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                      } ${isSel ? 'ring-2 ring-[#E52521]' : ''}`}
                      aria-label={mk.text || 'Underline'}
                    />
                  );
                }

                if (style === 'strikethrough') {
                  return (
                    <button
                      key={`${mk.id}-${idx}`}
                      type="button"
                      data-reader-highlight="true"
                      data-testid={`annotation-markup-${mk.id}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (editMode) onSelectAnnotation?.(mk.id);
                        else onInspectMarkupNote?.(mk);
                      }}
                      style={{
                        left: `${rect.x * 100}%`,
                        top: `${(rect.y + rect.height * 0.52) * 100}%`,
                        width: `${Math.max(rect.width * 100, 1.5)}%`,
                        height: '2.5px',
                        backgroundColor: hex,
                        opacity: Math.min(1, op + 0.4),
                      }}
                      className={`absolute rounded-full -translate-y-1/2 ${
                        canTapMarkup ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                      } ${isSel ? 'ring-2 ring-[#E52521]' : ''}`}
                      aria-label={mk.text || 'Strikethrough'}
                    />
                  );
                }

                return (
                  <button
                    key={`${mk.id}-${idx}`}
                    type="button"
                    data-reader-highlight="true"
                    data-testid={`annotation-markup-${mk.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (editMode) onSelectAnnotation?.(mk.id);
                      else onInspectMarkupNote?.(mk);
                    }}
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      width: `${Math.max(rect.width * 100, 1.5)}%`,
                      height: `${Math.max(rect.height * 100, 1.2)}%`,
                      backgroundColor: hex,
                      opacity: isOledTone ? Math.min(0.45, op) : op,
                      borderBottom: mk.note ? `2px solid ${hex}` : undefined,
                    }}
                    className={`absolute rounded-[2px] ${
                      canTapMarkup ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
                    } ${isOledTone ? '' : 'mix-blend-multiply'} ${
                      isSel ? 'ring-2 ring-[#E52521]' : ''
                    }`}
                    aria-label={mk.note || mk.text || 'Highlight'}
                  />
                );
              })}
            </React.Fragment>
          );
        })}
      </div>

      {/* 2A. Freehand Ink/Marker SVG Layer (strictly obeys inkGroupCssZ so "طبقة الرسم الحر" stacks above/below images & boxes) */}
      <svg
        viewBox={`0 0 ${Math.max(1, width)} ${Math.max(1, height)}`}
        style={{ zIndex: inkGroupCssZ }}
        className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
      >
        {/* Freehand Strokes (with stylus pressure-weighted stroke thickness) */}
        {strokes.map((stroke) => {
          const d = pointsToSmoothSvgPath(stroke.points, width, height);
          const pts = Array.isArray(stroke.points) ? stroke.points : [];
          let avgPressure = 0.5;
          let pCount = 0;
          let pSum = 0;
          for (let i = 0; i < pts.length; i += 1) {
            if (Number.isFinite(pts[i]?.p)) {
              pSum += pts[i].p;
              pCount += 1;
            }
          }
          if (pCount > 0) avgPressure = pSum / pCount;
          const pressureFactor = stroke.mode === 'marker' ? 1 : 0.65 + avgPressure * 0.7;
          const strokePx = Math.max(1.5, (Number(stroke.widthNorm) || 0.004) * width * pressureFactor);
          const isMarker = stroke.mode === 'marker';
          const isErasing = erasingId === stroke.id;
          const isSel = editMode && selectedId === stroke.id;
          const isCrossStroke = crossPageDrag && crossPageDrag.itemId === stroke.id;

          return (
            <path
              key={stroke.id}
              data-testid={`annotation-stroke-${stroke.id}`}
              d={d}
              fill="none"
              stroke={isErasing || isCrossStroke ? '#DC2626' : resolveAnnotationHex(stroke.color, '#E11D48')}
              strokeWidth={isCrossStroke ? strokePx + 2.5 : isSel ? strokePx + 1.5 : strokePx}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity={isErasing ? 0.35 : Number(stroke.opacity) || (isMarker ? 0.36 : 0.95)}
              transform={
                isCrossStroke
                  ? `translate(${crossPageDrag.dxPx.toFixed(1)}, ${crossPageDrag.dyPx.toFixed(1)})`
                  : undefined
              }
              style={{
                mixBlendMode: isMarker && !isOledTone && !isCrossStroke ? 'multiply' : 'normal',
                filter: isCrossStroke ? 'drop-shadow(0 0 12px rgba(220,38,38,0.85))' : undefined,
              }}
            />
          );
        })}
      </svg>

      {/* Active Draft Stroke always renders above all layers while drawing */}
      {draftStroke && (
        <svg
          viewBox={`0 0 ${Math.max(1, width)} ${Math.max(1, height)}`}
          style={{ zIndex: 500 }}
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
        >
          <path
            data-testid="annotation-draft-stroke"
            d={pointsToSmoothSvgPath(draftStroke.points, width, height)}
            fill="none"
            stroke={draftStroke.color}
            strokeWidth={Math.max(1.5, (Number(draftStroke.widthNorm) || 0.004) * width)}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity={draftStroke.opacity}
            style={{
              mixBlendMode: draftStroke.mode === 'marker' && !isOledTone ? 'multiply' : 'normal',
            }}
          />
        </svg>
      )}

      {/* 2B. Linear Vector Shapes & Callout Pointer Arrows (each positioned in its exact zIndex slot) */}
      <svg
        viewBox={`0 0 ${Math.max(1, width)} ${Math.max(1, height)}`}
        style={{
          zIndex:
            linearShapes.length > 0 || calloutShapes.length > 0
              ? Math.max(
                  10,
                  ...linearShapes.map((l) => zOrderMap.get(l.id) || 10),
                  ...calloutShapes.map((c) => zOrderMap.get(c.id) || 10)
                )
              : 10,
        }}
        className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
      >

        {/* Linear Vector Shapes (Line, Arrow, Double-Arrow) */}
        {[...linearShapes, ...(draftShape && isLinearShapeKind(draftShape.shapeKind) ? [draftShape] : [])].map(
          (ln) => {
            const x1 = (Number.isFinite(ln.x1) ? ln.x1 : 0.2) * width;
            const y1 = (Number.isFinite(ln.y1) ? ln.y1 : 0.2) * height;
            const x2 = (Number.isFinite(ln.x2) ? ln.x2 : 0.5) * width;
            const y2 = (Number.isFinite(ln.y2) ? ln.y2 : 0.3) * height;
            const strokePx = Math.max(1.5, Number(ln.strokeWidth) || 3);
            const color = resolveAnnotationHex(ln.strokeColor || ln.color, '#E52521');
            const op = Math.max(0.1, Math.min(1, Number(ln.opacity) ?? 1));
            const dash = getSvgDashArray(ln.strokeStyle, strokePx);
            const headLen = Math.max(10, strokePx * 3.8);
            const isSel = editMode && selectedId === ln.id;

            return (
              <g key={ln.id} data-testid={`annotation-shape-${ln.id}`} opacity={op}>
                {isSel && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#E52521"
                    strokeWidth={strokePx + 5}
                    strokeOpacity={0.22}
                    strokeLinecap="round"
                  />
                )}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={color}
                  strokeWidth={strokePx}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                />
                {(ln.shapeKind === 'arrow' || ln.shapeKind === 'double-arrow') && (
                  <polygon points={renderArrowheadPoints(x2, y2, x1, y1, headLen)} fill={color} />
                )}
                {ln.shapeKind === 'double-arrow' && (
                  <polygon points={renderArrowheadPoints(x1, y1, x2, y2, headLen)} fill={color} />
                )}
              </g>
            );
          }
        )}

        {/* Callout Pointer Arrows */}
        {[...calloutShapes, ...(draftShape && draftShape.shapeKind === 'callout' ? [draftShape] : [])].map(
          (co) => {
            const safeX = Number.isFinite(co.x) ? co.x : 0.1;
            const safeY = Number.isFinite(co.y) ? co.y : 0.1;
            const safeW = Number.isFinite(co.width) ? co.width : 0.25;
            const safeH = Number.isFinite(co.height) ? co.height : 0.12;
            const bx = safeX * width;
            const by = safeY * height;
            const bw = safeW * width;
            const bh = safeH * height;
            const px = (Number.isFinite(co.pointerX) ? co.pointerX : safeX + safeW * 0.25) * width;
            const py = (Number.isFinite(co.pointerY) ? co.pointerY : safeY + safeH + 0.08) * height;
            const anchorX = Math.max(bx + 12, Math.min(bx + bw - 12, px));
            const anchorY = py < by ? by : py > by + bh ? by + bh : by + bh / 2;
            const strokePx = Math.max(1.5, Number(co.strokeWidth) || 2.5);
            const color = resolveAnnotationHex(co.strokeColor || co.color, '#E52521');
            const op = Math.max(0.1, Math.min(1, Number(co.opacity) ?? 1));
            const dash = getSvgDashArray(co.strokeStyle, strokePx);
            const headLen = Math.max(10, strokePx * 3.6);

            return (
              <g key={`ptr-${co.id}`} opacity={op}>
                <line
                  x1={anchorX}
                  y1={anchorY}
                  x2={px}
                  y2={py}
                  stroke={color}
                  strokeWidth={strokePx}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                />
                <polygon points={renderArrowheadPoints(px, py, anchorX, anchorY, headLen)} fill={color} />
              </g>
            );
          }
        )}
      </svg>

      {/* Endpoint Handles for Selected Linear Shape */}
      {editMode &&
        selectedItem &&
        selectedItem.type === 'shape' &&
        isLinearShapeKind(selectedItem.shapeKind) &&
        !selectedItem.locked && (
          <>
            <button
              type="button"
              data-testid="line-handle-start"
              onPointerDown={(e) => startLinearEndpointDrag(e, selectedItem, 'start')}
              style={{
                left: `${(selectedItem.x1 ?? 0.2) * 100}%`,
                top: `${(selectedItem.y1 ?? 0.2) * 100}%`,
              }}
              aria-label="Move line start"
              className="absolute -translate-x-1/2 -translate-y-1/2 z-30 w-4 h-4 rounded-full bg-white border-2 border-[#E52521] shadow-md cursor-move pointer-events-auto"
            />
            <button
              type="button"
              data-testid="line-handle-end"
              onPointerDown={(e) => startLinearEndpointDrag(e, selectedItem, 'end')}
              style={{
                left: `${(selectedItem.x2 ?? 0.5) * 100}%`,
                top: `${(selectedItem.y2 ?? 0.3) * 100}%`,
              }}
              aria-label="Move line end"
              className="absolute -translate-x-1/2 -translate-y-1/2 z-30 w-4 h-4 rounded-full bg-white border-2 border-[#E52521] shadow-md cursor-move pointer-events-auto"
            />
          </>
        )}

      {/* Draggable Crimson Diamond Anchor Handle for Selected Callout Pointer Tip */}
      {editMode &&
        selectedItem &&
        selectedItem.type === 'shape' &&
        selectedItem.shapeKind === 'callout' &&
        !selectedItem.locked && (
          <button
            type="button"
            data-testid="callout-pointer-handle"
            onPointerDown={(e) => startCalloutPointerDrag(e, selectedItem)}
            style={{
              left: `${(selectedItem.pointerX ?? selectedItem.x + selectedItem.width * 0.25) * 100}%`,
              top: `${(selectedItem.pointerY ?? selectedItem.y + selectedItem.height + 0.08) * 100}%`,
            }}
            aria-label="Move callout arrow tip"
            className="absolute -translate-x-1/2 -translate-y-1/2 rotate-45 z-30 w-4 h-4 rounded-[3px] bg-[#E52521] border-2 border-white shadow-lg cursor-grab active:cursor-grabbing pointer-events-auto"
          />
        )}

      {/* 3. Layered Box-Based Studio Objects (Rich Text, Closed Vector Shapes, Callouts, Images, Stamps, Signatures) */}
      {[
        ...layeredBoxObjects,
        ...(draftShape && !isLinearShapeKind(draftShape.shapeKind) ? [draftShape] : []),
      ].map((item, layerIdx) => {
        const isSel = editMode && selectedId === item.id && !item.locked;
        const rot = Number(item.rotation) || 0;
        const boxOpacity = Math.max(0.1, Math.min(1, Number(item.opacity) ?? 1));
        const xNorm = clamp01(item.xNorm ?? item.x ?? 0.1);
        const yNorm = clamp01(item.yNorm ?? item.y ?? 0.1);
        const wNorm = Math.max(0.02, Math.min(1, Number(item.wNorm ?? item.width) || 0.2));
        const hNorm = Math.max(0.02, Math.min(1, Number(item.hNorm ?? item.height) || 0.1));
        const boxPointerClass = item.locked || isDrawOrEraseTool ? 'pointer-events-none' : 'pointer-events-auto';

        const isCrossTarget = crossPageDrag && crossPageDrag.itemId === item.id;
        const crossTransform = isCrossTarget
          ? `translate3d(${crossPageDrag.dxPx.toFixed(1)}px, ${crossPageDrag.dyPx.toFixed(1)}px, 0)${rot ? ` rotate(${rot}deg)` : ''}`
          : rot
            ? `rotate(${rot}deg)`
            : undefined;
        const crossHaloClass = isCrossTarget
          ? 'ring-2 ring-[#DC2626] shadow-[0_0_24px_rgba(220,38,38,0.8)] rounded-lg'
          : '';
        const commonBoxStyle = {
          left: `${xNorm * width}px`,
          top: `${yNorm * height}px`,
          width: `${wNorm * width}px`,
          height: `${hNorm * height}px`,
          transform: crossTransform,
          transformOrigin: 'center center',
          zIndex: isCrossTarget ? 999 : (zOrderMap.get(item.id) ?? 10 + layerIdx),
          touchAction: editMode && !item.locked && !isDrawOrEraseTool ? 'none' : 'auto',
          pointerEvents: item.locked || isDrawOrEraseTool ? 'none' : undefined,
        };
        const crossTransferBadge = isCrossTarget ? (
          <div
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            data-testid="cross-page-transfer-pill"
            className="pointer-events-none select-none absolute -top-9 left-1/2 -translate-x-1/2 z-[1000] px-2.5 py-1 rounded-full bg-[#DC2626] text-white text-[11px] font-extrabold whitespace-nowrap shadow-[0_4px_16px_rgba(220,38,38,0.65)] border border-white/25"
          >
            {lang === 'en'
              ? `Move to Page ${crossPageDrag.targetPage}`
              : `نقل إلى صفحة ${crossPageDrag.targetPage}`}
          </div>
        ) : null;

        const handleObjectPointerDown = (e) => {
          if (!editMode || item.locked) return;
          if (editingTextId === item.id) {
            e.stopPropagation();
            return;
          }
          e.stopPropagation();
          onSelectAnnotation?.(item.id);
          if (activeTool === 'select' || activeTool === 'image' || activeTool === 'text' || activeTool === 'shape') {
            startObjectMove(e, item);
          }
        };

        // --- A. RICH TEXT BOX ---
        if (item.type === 'text') {
          const isEditing = editingTextId === item.id;
          const scaledFontPx = Math.max(9, (Number(item.fontSize) || 18) * (width / 800));
          const hasBg = item.backgroundColor && item.backgroundColor !== 'transparent';

          return (
            <div
              key={item.id}
              data-testid={`annotation-text-${item.id}`}
              data-reader-floating-ui="true"
              onPointerDown={handleObjectPointerDown}
              onDoubleClick={(e) => {
                if (item.locked) return;
                e.stopPropagation();
                onSelectAnnotation?.(item.id);
                startInlineTextEdit(item);
              }}
              style={commonBoxStyle}
              className={`absolute ${boxPointerClass} rounded-lg transition-shadow ${
                crossHaloClass ||
                (isSel
                  ? 'ring-2 ring-[#E52521] shadow-sm'
                  : editMode && !item.locked
                    ? 'hover:ring-1 hover:ring-[#E52521]/60'
                    : '')
              } ${item.locked ? 'cursor-default' : isEditing ? 'cursor-text' : 'cursor-move'}`}
            >
              {crossTransferBadge}
              <div
                style={{
                  opacity: boxOpacity,
                  backgroundColor: hasBg ? item.backgroundColor : 'transparent',
                  border: item.borderEnabled
                    ? `1.5px solid ${item.borderColor || item.color || '#E52521'}`
                    : undefined,
                  fontFamily: resolveFontCss(item.fontFamily, customFonts),
                  fontSize: `${scaledFontPx}px`,
                  fontWeight: item.bold ? 700 : 500,
                  fontStyle: item.italic ? 'italic' : 'normal',
                  textDecoration: item.underline ? 'underline' : 'none',
                  textAlign: item.align || 'right',
                  color: resolveAnnotationHex(item.color, '#111827'),
                }}
                className="w-full h-full rounded-lg px-2 py-1 overflow-hidden leading-[1.32]"
              >
                {isEditing ? (
                  <textarea
                    autoFocus
                    dir="auto"
                    value={editingTextDraft}
                    onChange={(e) => setEditingTextDraft(e.target.value)}
                    onBlur={() => commitInlineTextEdit(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        commitInlineTextEdit(item);
                      }
                    }}
                    placeholder={t('editTextPlaceholder')}
                    data-testid="rich-text-inline-textarea"
                    style={{
                      fontFamily: 'inherit',
                      fontSize: 'inherit',
                      fontWeight: 'inherit',
                      fontStyle: 'inherit',
                      textDecoration: 'inherit',
                      textAlign: 'inherit',
                      color: 'inherit',
                    }}
                    className="w-full h-full bg-transparent resize-none focus:outline-none leading-[1.32]"
                  />
                ) : (
                  <div dir="auto" className="w-full h-full whitespace-pre-wrap break-words select-none">
                    {item.text ? (
                      item.text
                    ) : editMode ? (
                      <span className="opacity-45 italic">{t('editTextPlaceholder')}</span>
                    ) : null}
                  </div>
                )}
              </div>
              {renderSelectionChrome(item)}
            </div>
          );
        }

        // --- B. CLOSED VECTOR SHAPES & CALLOUT BOXES ---
        if (item.type === 'shape') {
          const strokePx = Math.max(1.5, Number(item.strokeWidth) || 3);
          const strokeColor = resolveAnnotationHex(item.strokeColor || item.color, '#E52521');
          const fillColor =
            item.fillColor && item.fillColor !== 'transparent' ? item.fillColor : 'none';
          const dash = getSvgDashArray(item.strokeStyle, strokePx);
          const parsedCr = Number(item.cornerRadius);
          const cr = Math.max(0, Number.isFinite(parsedCr) ? parsedCr : 8);
          const isEditingCallout = item.shapeKind === 'callout' && editingTextId === item.id;

          return (
            <div
              key={item.id}
              data-testid={`annotation-shape-${item.id}`}
              data-reader-floating-ui="true"
              onPointerDown={handleObjectPointerDown}
              onDoubleClick={(e) => {
                if (item.shapeKind === 'callout') {
                  e.stopPropagation();
                  onSelectAnnotation?.(item.id);
                  startInlineTextEdit(item);
                }
              }}
              style={commonBoxStyle}
              className={`absolute ${boxPointerClass} ${
                crossHaloClass ||
                (isSel ? 'ring-2 ring-[#E52521] ring-offset-1 ring-offset-transparent rounded-md' : '')
              } ${item.locked ? 'cursor-default' : 'cursor-move'}`}
            >
              {crossTransferBadge}
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="w-full h-full overflow-visible pointer-events-none"
                style={{ opacity: boxOpacity }}
              >
                {(item.shapeKind === 'rect' || item.shapeKind === 'callout') && (
                  <rect
                    x="2"
                    y="2"
                    width="96"
                    height="96"
                    rx={Math.min(30, cr * 0.6)}
                    ry={Math.min(30, cr * 0.6)}
                    fill={
                      item.shapeKind === 'callout' && fillColor === 'none' ? '#FFFDF5' : fillColor
                    }
                    stroke={strokeColor}
                    strokeWidth={strokePx}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray={dash}
                  />
                )}
                {item.shapeKind === 'ellipse' && (
                  <ellipse
                    cx="50"
                    cy="50"
                    rx="48"
                    ry="48"
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={strokePx}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray={dash}
                  />
                )}
                {item.shapeKind === 'triangle' && (
                  <polygon
                    points="50,4 96,96 4,96"
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={strokePx}
                    vectorEffect="non-scaling-stroke"
                    strokeDasharray={dash}
                    strokeLinejoin="round"
                  />
                )}
              </svg>

              {/* Inline Editable Arabic/English Text inside Callout Box */}
              {item.shapeKind === 'callout' && (
                <div
                  style={{
                    fontFamily: resolveFontCss(item.fontFamily || 'Cairo', customFonts),
                    color: item.textColor || '#18181B',
                    opacity: boxOpacity,
                  }}
                  className="absolute inset-0 p-2 overflow-hidden flex items-start"
                >
                  {isEditingCallout ? (
                    <textarea
                      autoFocus
                      dir="auto"
                      value={editingTextDraft}
                      onChange={(e) => setEditingTextDraft(e.target.value)}
                      onBlur={() => commitInlineTextEdit(item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          commitInlineTextEdit(item);
                        }
                      }}
                      data-testid="callout-inline-textarea"
                      className="w-full h-full bg-transparent text-xs font-semibold resize-none focus:outline-none leading-snug"
                    />
                  ) : (
                    <div
                      dir="auto"
                      className="w-full h-full text-xs font-semibold whitespace-pre-wrap break-words leading-snug select-none"
                    >
                      {item.text || ''}
                    </div>
                  )}
                </div>
              )}

              {renderSelectionChrome(item)}
            </div>
          );
        }

        // --- C. BUILT-IN VECTOR STAMPS (معتمد / APPROVED, etc.) ---
        if (item.type === 'stamp' && !item.dataUrl) {
          const preset =
            BUILTIN_STAMPS.find((s) => s.id === item.stampPresetId) || BUILTIN_STAMPS[0];
          const color = item.color || preset.color || '#E52521';
          const labelAr = item.labelAr || preset.labelAr;
          const labelEn = item.labelEn || preset.labelEn;

          return (
            <div
              key={item.id}
              data-testid={`annotation-stamp-${item.id}`}
              data-reader-floating-ui="true"
              onPointerDown={handleObjectPointerDown}
              style={commonBoxStyle}
              className={`absolute ${boxPointerClass} select-none ${
                crossHaloClass || (isSel ? 'ring-2 ring-[#E52521] rounded-lg' : '')
              } ${item.locked ? 'cursor-default' : 'cursor-move'}`}
            >
              {crossTransferBadge}
              <div
                style={{
                  opacity: boxOpacity,
                  borderColor: color,
                  color,
                  backgroundColor: `${color}16`,
                }}
                className="w-full h-full rounded-lg border-[3px] p-1 flex flex-col items-center justify-center text-center"
              >
                <div
                  style={{ borderColor: color }}
                  className="w-full h-full rounded-[4px] border flex flex-col items-center justify-center px-1 overflow-hidden"
                >
                  <span className="text-xs sm:text-sm font-extrabold leading-tight truncate max-w-full">
                    {labelAr}
                  </span>
                  <span className="text-[9px] sm:text-[10px] font-extrabold tracking-widest uppercase leading-tight truncate max-w-full opacity-90">
                    {labelEn}
                  </span>
                </div>
              </div>
              {renderSelectionChrome(item)}
            </div>
          );
        }

        // --- D. IMAGES, UPLOADED STAMPS & SIGNATURES (with non-destructive live edge crop) ---
        const cropInsets = normalizeCropInsets(item.crop);
        const hasLiveCrop =
          cropInsets.top > 0 ||
          cropInsets.right > 0 ||
          cropInsets.bottom > 0 ||
          cropInsets.left > 0;
        const visW = Math.max(0.15, 1 - cropInsets.left - cropInsets.right);
        const visH = Math.max(0.15, 1 - cropInsets.top - cropInsets.bottom);

        return (
          <div
            key={item.id}
            data-testid={
              item.type === 'signature'
                ? `annotation-signature-${item.id}`
                : `annotation-image-${item.id}`
            }
            data-cropped={hasLiveCrop ? 'true' : 'false'}
            data-reader-floating-ui="true"
            onPointerDown={handleObjectPointerDown}
            style={commonBoxStyle}
            className={`absolute ${boxPointerClass} select-none ${
              crossHaloClass ||
              (isSel
                ? 'ring-2 ring-[#E52521] rounded-md bg-[#E52521]/[0.04]'
                : editMode && !item.locked
                  ? 'hover:ring-1 hover:ring-[#E52521]/60 rounded-md'
                  : '')
            } ${item.locked ? 'cursor-default' : 'cursor-move'}`}
          >
            {crossTransferBadge}
            <div className="relative w-full h-full overflow-hidden rounded-[3px]">
              <img
                src={item.dataUrl}
                alt={item.label || item.type}
                draggable={false}
                style={
                  hasLiveCrop
                    ? {
                        opacity: boxOpacity,
                        position: 'absolute',
                        left: `${-(cropInsets.left / visW) * 100}%`,
                        top: `${-(cropInsets.top / visH) * 100}%`,
                        width: `${(1 / visW) * 100}%`,
                        height: `${(1 / visH) * 100}%`,
                        maxWidth: 'none',
                        maxHeight: 'none',
                      }
                    : { opacity: boxOpacity }
                }
                className={
                  hasLiveCrop
                    ? 'object-fill pointer-events-none select-none'
                    : 'w-full h-full object-contain pointer-events-none select-none'
                }
              />
            </div>
            {renderSelectionChrome(item)}
          </div>
        );
      })}

      {/* 4. Sticky Note Pins */}
      {notes.map((note) => {
        const isSel = editMode && selectedId === note.id;
        const isCrossNote = crossPageDrag && crossPageDrag.itemId === note.id;
        const pinColor = resolveAnnotationHex(note.color, '#FACC15');
        return (
          <button
            key={note.id}
            type="button"
            data-testid={`annotation-note-pin-${note.id}`}
            data-reader-floating-ui="true"
            onPointerDown={(e) => {
              if (!editMode) return;
              if (isSelectTool && !note.locked) {
                e.stopPropagation();
                onSelectAnnotation?.(note.id);
                startObjectMove(e, note);
              } else if (activeTool !== 'eraser') {
                e.stopPropagation();
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (dragSessionRef.current?.moved) return;
              if (editMode) onSelectAnnotation?.(note.id);
              openNoteEditor(note);
            }}
            style={{
              left: `${clamp01(note.xNorm ?? note.x ?? 0.5) * width}px`,
              top: `${clamp01(note.yNorm ?? note.y ?? 0.5) * height}px`,
              transform: isCrossNote
                ? `translate(-50%, -50%) translate3d(${crossPageDrag.dxPx.toFixed(1)}px, ${crossPageDrag.dyPx.toFixed(1)}px, 0)`
                : undefined,
              backgroundColor: pinColor,
              touchAction: isSelectTool && !note.locked ? 'none' : 'auto',
              zIndex: isCrossNote ? 999 : (zOrderMap.get(note.id) ?? 35),
              pointerEvents: note.locked || isDrawOrEraseTool ? 'none' : undefined,
            }}
            aria-label={note.text || t('editNoteTitle')}
            className={`absolute ${!isCrossNote ? '-translate-x-1/2 -translate-y-1/2' : ''} ${
              note.locked || isDrawOrEraseTool ? 'pointer-events-none' : 'pointer-events-auto'
            } w-8 h-8 rounded-full border-2 border-white shadow-[0_6px_18px_rgba(0,0,0,0.45)] flex items-center justify-center text-[#09090B] transition-transform hover:scale-110 ${
              isCrossNote
                ? 'ring-2 ring-[#DC2626] shadow-[0_0_24px_rgba(220,38,38,0.7)] scale-115'
                : isSel
                  ? 'ring-2 ring-[#E52521] ring-offset-1 ring-offset-black/40 scale-110'
                  : ''
            }`}
          >
            {isCrossNote && (
              <span
                dir={lang === 'ar' ? 'rtl' : 'ltr'}
                data-testid="cross-page-transfer-pill"
                className="pointer-events-none select-none absolute -top-9 left-1/2 -translate-x-1/2 z-[1000] px-2.5 py-1 rounded-full bg-[#DC2626] text-white text-[11px] font-extrabold whitespace-nowrap shadow-[0_4px_16px_rgba(220,38,38,0.65)] border border-white/25"
              >
                {lang === 'en'
                  ? `Move to Page ${crossPageDrag.targetPage}`
                  : `نقل إلى صفحة ${crossPageDrag.targetPage}`}
              </span>
            )}
            <StickyNote className="w-4 h-4" strokeWidth={2.4} />
          </button>
        );
      })}

      {/* 5. Floating Glassmorphic Sticky Note Card */}
      {openNote && (() => {
        const cardW = Math.min(280, Math.max(210, width - 16));
        const rawLeftPx = (openNote.x ?? 0.5) * width - cardW / 2;
        const leftEdgePx = Math.max(8, Math.min(Math.max(8, width - cardW - 8), rawLeftPx));
        const rawTopPx = (openNote.y ?? 0.5) * height + 20;
        const clampedTopPx = Math.max(12, Math.min(Math.max(12, height - 190), rawTopPx));
        return (
          <div
            data-reader-floating-ui="true"
            data-testid="sticky-note-card"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: `${leftEdgePx}px`,
              top: `${clampedTopPx}px`,
              width: `${cardW}px`,
            }}
            className="absolute z-40 pointer-events-auto rounded-2xl bg-[#141418]/96 border border-white/16 p-3 text-white shadow-[0_18px_48px_rgba(0,0,0,0.7)] backdrop-blur-xl space-y-2.5 animate-tab-fade"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: resolveAnnotationHex(openNote.color, '#FACC15') }}
                />
                <span className="text-xs font-extrabold text-white truncate">
                  {t('editNoteTitle')}
                </span>
                <span className="text-[10px] text-white/45 shrink-0">
                  {formatArabicRelativeTime(
                    new Date(openNote.updatedAt || openNote.createdAt || Date.now()).toISOString(),
                    lang
                  )}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpenNoteId(null)}
                aria-label={t('close')}
                className="w-6 h-6 rounded-lg text-white/55 hover:text-white hover:bg-white/10 flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <textarea
              dir="auto"
              rows={3}
              value={noteDraftText}
              onChange={(e) => setNoteDraftText(e.target.value)}
              placeholder={t('editNoteBodyPlaceholder')}
              data-testid="sticky-note-textarea"
              readOnly={!editMode}
              className="w-full rounded-xl bg-white/[0.07] border border-white/12 px-2.5 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#E52521] resize-none leading-relaxed"
            />

            {editMode && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="sticky-note-delete-btn"
                  onClick={() => {
                    onDeleteAnnotation?.(openNote.id);
                    setOpenNoteId(null);
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[#E52521]/18 text-[#F87171] hover:bg-[#E52521] hover:text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('editDelete')}</span>
                </button>
                <button
                  type="button"
                  data-testid="sticky-note-save-btn"
                  onClick={saveOpenNote}
                  className="h-8 px-3 rounded-lg bg-[#E52521] hover:bg-[#C81E1A] text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{t('editNoteSave')}</span>
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* 6. Floating Mini Action Bar Above Any Selected Object (Layers, Duplicate, Copy, Lock/Unlock, Delete) */}
      {editMode && selectedItem && selectedBounds && !openNote && !editingTextId && (() => {
        const centerPx = (selectedBounds.x + selectedBounds.width / 2) * width;
        const barHalfW = Math.min(138, width / 2 - 8);
        const clampedLeftPx = Math.max(barHalfW, Math.min(Math.max(barHalfW, width - barHalfW), centerPx));
        const topPx = selectedBounds.y * height;
        const showBelow = topPx < 84;
        const anchorTopPx = showBelow
          ? (selectedBounds.y + selectedBounds.height) * height + 14
          : topPx - 40;

        return (
          <div
            data-reader-floating-ui="true"
            data-testid="selected-item-pill"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: `${clampedLeftPx}px`,
              top: `${anchorTopPx}px`,
              transform: showBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
            }}
            className="absolute z-40 pointer-events-auto rounded-full bg-[#141418]/96 border border-white/18 px-1.5 py-1 shadow-2xl backdrop-blur-xl flex items-center gap-0.5 text-white whitespace-nowrap max-w-[95%]"
          >
            {/* Bring Forward */}
            <button
              type="button"
              data-testid="selected-bring-forward-btn"
              onClick={() => onReorderLayer?.(selectedItem.id, 'forward')}
              title={t('editBringForward')}
              aria-label={t('editBringForward')}
              className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center text-white/90"
            >
              <ArrowUpToLine className="w-3.5 h-3.5" />
            </button>

            {/* Send Backward */}
            <button
              type="button"
              data-testid="selected-send-backward-btn"
              onClick={() => onReorderLayer?.(selectedItem.id, 'backward')}
              title={t('editSendBackward')}
              aria-label={t('editSendBackward')}
              className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center text-white/90"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Duplicate */}
            <button
              type="button"
              data-testid="selected-duplicate-btn"
              onClick={() => onDuplicateAnnotation?.(selectedItem)}
              title={t('editDuplicate')}
              aria-label={t('editDuplicate')}
              className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center text-white/90"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>

            {/* Cross-Page Copy */}
            <button
              type="button"
              data-testid="selected-copy-btn"
              onClick={() => onCopyAnnotation?.(selectedItem)}
              title={`${t('editCopyObject')} (Ctrl+C)`}
              aria-label={t('editCopyObject')}
              className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center text-white/90"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
            </button>

            {/* Lock / Unlock (temporary canvas lock) */}
            <button
              type="button"
              data-testid="selected-lock-btn"
              onClick={() => onToggleLock?.(selectedItem.id)}
              title={selectedItem.locked ? t('editUnlockObject') : t('editLockObject')}
              aria-label={selectedItem.locked ? t('editUnlockObject') : t('editLockObject')}
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                selectedItem.locked
                  ? 'bg-[#E52521]/25 text-[#FCA5A5]'
                  : 'hover:bg-white/14 text-white/90'
              }`}
            >
              {selectedItem.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            </button>

            {/* Reset Non-Destructive Edge Crop (shown when image/stamp has live crop insets) */}
            {selectedItem.crop &&
              (selectedItem.crop.top > 0 ||
                selectedItem.crop.right > 0 ||
                selectedItem.crop.bottom > 0 ||
                selectedItem.crop.left > 0) && (
                <button
                  type="button"
                  data-testid="selected-reset-crop-btn"
                  onClick={() => {
                    const c = normalizeCropInsets(selectedItem.crop);
                    const visW = Math.max(0.15, 1 - c.left - c.right);
                    const visH = Math.max(0.15, 1 - c.top - c.bottom);
                    const fullW = Math.min(0.96, (selectedItem.width || 0.24) / visW);
                    const fullH = Math.min(0.96, (selectedItem.height || 0.16) / visH);
                    onUpdateAnnotation?.({
                      ...selectedItem,
                      x: clamp01((selectedItem.x || 0.1) - c.left * fullW),
                      y: clamp01((selectedItem.y || 0.1) - c.top * fullH),
                      width: fullW,
                      height: fullH,
                      crop: { top: 0, right: 0, bottom: 0, left: 0 },
                      updatedAt: Date.now(),
                    });
                  }}
                  title={lang === 'ar' ? 'إعادة ضبط القص' : 'Reset Crop'}
                  aria-label={lang === 'ar' ? 'إعادة ضبط القص' : 'Reset Crop'}
                  className="w-7 h-7 rounded-full hover:bg-white/14 flex items-center justify-center text-white/90"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}

            {/* V3.0 Selective Permanent Flatten (distinct from temporary Lock) */}
            <button
              type="button"
              data-testid="selected-flatten-btn"
              onClick={() => onFlattenAnnotation?.(selectedItem)}
              title={t('editFlattenBtn')}
              aria-label={t('editFlattenBtn')}
              className="h-7 px-2 rounded-full bg-amber-500/20 hover:bg-amber-500 text-amber-200 hover:text-black text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{t('editFlattenBtn')}</span>
            </button>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Delete */}
            <button
              type="button"
              data-testid="selected-delete-btn"
              disabled={Boolean(selectedItem.locked)}
              onClick={() => {
                if (selectedItem.locked) return;
                onDeleteAnnotation?.(selectedItem.id);
                onSelectAnnotation?.(null);
              }}
              title={t('editDelete')}
              aria-label={t('editDelete')}
              className="h-7 px-2 rounded-full bg-[#E52521]/20 hover:bg-[#E52521] disabled:opacity-35 text-[11px] font-bold inline-flex items-center gap-1 text-[#FCA5A5] hover:text-white transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('editDelete')}</span>
            </button>
          </div>
        );
      })()}

      {/* 7. Smart Guides & Alignment Lines Overlay (rendered ONLY during active drag/resize; never persisted) */}
      {activeGuides && (
        <SmartGuidesOverlay width={width} height={height} guides={activeGuides} />
      )}
    </div>
  );
}
