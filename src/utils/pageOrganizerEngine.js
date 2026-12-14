/**
 * Ahmed's Paper V3.0 — Pro Page Organizer Engine with Stable `pageId` Annotation Integrity
 * Assigns every PDF page a stable internal `pageId` so reordering, duplicating, deleting,
 * or rotating single/multiple pages NEVER detaches or misaligns user annotations.
 */

import { PDFDocument, degrees } from 'pdf-lib';
import { clamp01, makeAnnotationId } from './annotationEngine.js';

export function makePageId() {
  return `pg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Creates initial stable page descriptors for a loaded PDF of `pageCount` pages.
 */
export function createInitialPageDescriptors(pageCount = 1) {
  const total = Math.max(1, Math.floor(Number(pageCount) || 1));
  return Array.from({ length: total }, (_, idx) => ({
    pageId: makePageId(),
    sourcePageIndex: idx, // 0-based index into current PDF bytes
    rotationDelta: 0, // 0 | 90 | 180 | 270
  }));
}

export function normalizeRotationDelta(deg = 0) {
  const n = Number(deg) || 0;
  return ((n % 360) + 360) % 360;
}

/**
 * Ensures every annotation has a stable `pageId` matching its canonical `pageNumber`.
 * `pageNumber` is authoritative during normal editing, cross-page drag transfer, and paste;
 * `syncAnnotationPageNumbers` handles remapping `pageId -> pageNumber` during Page Organizer mutations.
 */
export function bindAnnotationsToPageIds(annotations = [], pageDescriptors = []) {
  if (!Array.isArray(annotations) || !Array.isArray(pageDescriptors) || pageDescriptors.length === 0) {
    return Array.isArray(annotations) ? annotations : [];
  }

  const pageIdToNum = new Map();
  pageDescriptors.forEach((desc, idx) => {
    pageIdToNum.set(desc.pageId, idx + 1);
  });

  return annotations.map((ann) => {
    if (!ann) return ann;
    const explicitPage = Number(ann.pageNumber);
    if (Number.isFinite(explicitPage) && explicitPage >= 1) {
      const idx = Math.max(0, Math.min(pageDescriptors.length - 1, Math.floor(explicitPage) - 1));
      const desc = pageDescriptors[idx];
      if (ann.pageId === desc.pageId && ann.pageNumber === idx + 1) {
        return ann;
      }
      return {
        ...ann,
        pageId: desc.pageId,
        pageNumber: idx + 1,
      };
    }
    if (ann.pageId && pageIdToNum.has(ann.pageId)) {
      return {
        ...ann,
        pageNumber: pageIdToNum.get(ann.pageId),
      };
    }
    const desc = pageDescriptors[0];
    return {
      ...ann,
      pageId: desc.pageId,
      pageNumber: 1,
    };
  });
}

/**
 * Re-syncs annotation 1-based `pageNumber` values from current `pageDescriptors` order,
 * automatically removing annotations whose `pageId` no longer exists.
 */
export function syncAnnotationPageNumbers(annotations = [], pageDescriptors = []) {
  const pageIdToNum = new Map();
  (pageDescriptors || []).forEach((desc, idx) => {
    pageIdToNum.set(desc.pageId, idx + 1);
  });

  const out = [];
  for (const ann of annotations || []) {
    if (!ann) continue;
    if (ann.pageId) {
      const nextNum = pageIdToNum.get(ann.pageId);
      if (nextNum) {
        out.push({ ...ann, pageNumber: nextNum });
      }
    } else if (ann.pageNumber && ann.pageNumber >= 1 && ann.pageNumber <= pageDescriptors.length) {
      const desc = pageDescriptors[ann.pageNumber - 1];
      out.push({ ...ann, pageId: desc.pageId, pageNumber: ann.pageNumber });
    }
  }
  return out;
}

/**
 * Transforms a normalized top-left point (x, y) in [0..1] when the page rotates by deltaDeg
 * (+90 CW or -90 / 270 CCW or 180).
 */
export function transformPointForPageRotation(x, y, deltaDeg = 0) {
  const rot = normalizeRotationDelta(deltaDeg);
  const nx = clamp01(x);
  const ny = clamp01(y);
  if (rot === 90) {
    return { x: clamp01(1 - ny), y: nx };
  }
  if (rot === 180) {
    return { x: clamp01(1 - nx), y: clamp01(1 - ny) };
  }
  if (rot === 270) {
    return { x: ny, y: clamp01(1 - nx) };
  }
  return { x: nx, y: ny };
}

function transformRectForPageRotation(rect, deltaDeg) {
  const x1 = clamp01(rect.x);
  const y1 = clamp01(rect.y);
  const x2 = clamp01(x1 + (Number(rect.width) || 0));
  const y2 = clamp01(y1 + (Number(rect.height) || 0));

  const corners = [
    transformPointForPageRotation(x1, y1, deltaDeg),
    transformPointForPageRotation(x2, y1, deltaDeg),
    transformPointForPageRotation(x2, y2, deltaDeg),
    transformPointForPageRotation(x1, y2, deltaDeg),
  ];

  const minX = Math.min(...corners.map((c) => c.x));
  const maxX = Math.max(...corners.map((c) => c.x));
  const minY = Math.min(...corners.map((c) => c.y));
  const maxY = Math.max(...corners.map((c) => c.y));
  return {
    x: clamp01(minX),
    y: clamp01(minY),
    width: Math.max(0.01, Math.min(1 - minX, maxX - minX)),
    height: Math.max(0.01, Math.min(1 - minY, maxY - minY)),
  };
}

/**
 * Transforms any annotation cleanly when its host page rotates by `deltaDeg` (+90 or -90).
 */
export function transformAnnotationForPageRotation(ann, deltaDeg = 0) {
  const rot = normalizeRotationDelta(deltaDeg);
  if (!ann || rot === 0) return ann;

  if (ann.type === 'stroke' && Array.isArray(ann.points)) {
    return {
      ...ann,
      points: ann.points.map((pt) => transformPointForPageRotation(pt.x, pt.y, rot)),
    };
  }

  if (ann.type === 'markup' && Array.isArray(ann.rects)) {
    return {
      ...ann,
      rects: ann.rects.map((r) => transformRectForPageRotation(r, rot)),
    };
  }

  if (ann.type === 'note') {
    const p = transformPointForPageRotation(ann.x, ann.y, rot);
    return { ...ann, x: p.x, y: p.y };
  }

  if (
    ann.type === 'shape' &&
    (ann.shapeKind === 'line' || ann.shapeKind === 'arrow' || ann.shapeKind === 'double-arrow')
  ) {
    const p1 = transformPointForPageRotation(ann.x1, ann.y1, rot);
    const p2 = transformPointForPageRotation(ann.x2, ann.y2, rot);
    return { ...ann, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  }

  // Box-based objects: text, closed shapes, callout, image, stamp, signature
  if (typeof ann.x === 'number' && typeof ann.y === 'number') {
    const cx = ann.x + (Number(ann.width) || 0.2) / 2;
    const cy = ann.y + (Number(ann.height) || 0.1) / 2;
    const newCenter = transformPointForPageRotation(cx, cy, rot);
    const nextW = Number(ann.width) || 0.2;
    const nextH = Number(ann.height) || 0.1;
    const nextBox = {
      x: clamp01(Math.min(1 - nextW, newCenter.x - nextW / 2)),
      y: clamp01(Math.min(1 - nextH, newCenter.y - nextH / 2)),
      width: nextW,
      height: nextH,
      rotation: normalizeRotationDelta((Number(ann.rotation) || 0) + rot),
    };
    if (ann.type === 'shape' && ann.shapeKind === 'callout') {
      const ptr = transformPointForPageRotation(
        ann.pointerX ?? ann.x + nextW * 0.25,
        ann.pointerY ?? ann.y + nextH + 0.08,
        rot
      );
      return { ...ann, ...nextBox, pointerX: ptr.x, pointerY: ptr.y };
    }
    return { ...ann, ...nextBox };
  }

  return ann;
}

/**
 * Rotates one or more selected pages by `deltaDeg` (+90 CW or -90 CCW)
 * and rotates all annotations bound to those `pageId`s cleanly.
 */
export function rotateSelectedPages(descriptors = [], annotations = [], selectedPageIds = [], deltaDeg = 90) {
  const selectedSet = new Set(selectedPageIds);
  if (selectedSet.size === 0) return { descriptors, annotations };

  const nextDescriptors = descriptors.map((d) =>
    selectedSet.has(d.pageId)
      ? { ...d, rotationDelta: normalizeRotationDelta((d.rotationDelta || 0) + deltaDeg) }
      : d
  );

  const bound = bindAnnotationsToPageIds(annotations, descriptors);
  const nextAnnotations = bound.map((ann) =>
    selectedSet.has(ann.pageId) ? transformAnnotationForPageRotation(ann, deltaDeg) : ann
  );

  return {
    descriptors: nextDescriptors,
    annotations: syncAnnotationPageNumbers(nextAnnotations, nextDescriptors),
  };
}

/**
 * Duplicates one or more selected pages right after each selected page,
 * cloning all bound annotations with fresh IDs onto the duplicated `pageId`s.
 */
export function duplicateSelectedPages(descriptors = [], annotations = [], selectedPageIds = []) {
  const selectedSet = new Set(selectedPageIds);
  if (selectedSet.size === 0) return { descriptors, annotations, newPageIds: [] };

  const bound = bindAnnotationsToPageIds(annotations, descriptors);
  const nextDescriptors = [];
  const clonedAnnotations = [];
  const newPageIds = [];

  for (const desc of descriptors) {
    nextDescriptors.push(desc);
    if (selectedSet.has(desc.pageId)) {
      const dupPageId = makePageId();
      newPageIds.push(dupPageId);
      nextDescriptors.push({
        ...desc,
        pageId: dupPageId,
      });
      const pageAnns = bound.filter((a) => a.pageId === desc.pageId);
      for (const ann of pageAnns) {
        clonedAnnotations.push({
          ...ann,
          id: makeAnnotationId(ann.type || 'ann'),
          pageId: dupPageId,
          createdAt: Date.now(),
        });
      }
    }
  }

  return {
    descriptors: nextDescriptors,
    annotations: syncAnnotationPageNumbers([...bound, ...clonedAnnotations], nextDescriptors),
    newPageIds,
  };
}

/**
 * Deletes selected pages while strictly enforcing that at least 1 page remains.
 */
export function deleteSelectedPages(descriptors = [], annotations = [], selectedPageIds = []) {
  const selectedSet = new Set(selectedPageIds);
  if (selectedSet.size === 0) {
    return { ok: false, reason: 'none-selected', descriptors, annotations };
  }

  const remaining = descriptors.filter((d) => !selectedSet.has(d.pageId));
  if (remaining.length < 1) {
    return { ok: false, reason: 'cannot-delete-all', descriptors, annotations };
  }

  const bound = bindAnnotationsToPageIds(annotations, descriptors);
  return {
    ok: true,
    descriptors: remaining,
    annotations: syncAnnotationPageNumbers(bound, remaining),
  };
}

/**
 * Batch Drag-and-Drop Reordering:
 * Lifts ALL `selectedPageIds` (preserving their relative visual order) and inserts them
 * together at `targetIndex` in a single atomic move, re-syncing all annotation `pageNumber`s.
 */
export function reorderSelectedPagesBatch(
  descriptors = [],
  annotations = [],
  selectedPageIds = [],
  targetIndex = 0
) {
  const selectedSet = new Set(selectedPageIds);
  if (selectedSet.size === 0 || descriptors.length <= 1) {
    return { descriptors, annotations };
  }

  const bound = bindAnnotationsToPageIds(annotations, descriptors);
  const clampedTarget = Math.max(0, Math.min(descriptors.length, Math.floor(Number(targetIndex) || 0)));

  // Count how many non-selected items precede `clampedTarget` in the original array
  let insertPosInRemaining = 0;
  for (let i = 0; i < clampedTarget; i += 1) {
    if (!selectedSet.has(descriptors[i].pageId)) {
      insertPosInRemaining += 1;
    }
  }

  const movedItems = descriptors.filter((d) => selectedSet.has(d.pageId));
  const remaining = descriptors.filter((d) => !selectedSet.has(d.pageId));

  const nextDescriptors = [
    ...remaining.slice(0, insertPosInRemaining),
    ...movedItems,
    ...remaining.slice(insertPosInRemaining),
  ];

  return {
    descriptors: nextDescriptors,
    annotations: syncAnnotationPageNumbers(bound, nextDescriptors),
  };
}

/**
 * Rebuilds a clean standard PDF from `sourceBytes` according to `descriptors`
 * (applying page reordering, duplication, deletion, and rotation deltas cleanly via pdf-lib).
 */
export async function rebuildPdfBytesFromDescriptors(sourceBytes, descriptors = []) {
  if (!sourceBytes || !Array.isArray(descriptors) || descriptors.length === 0) {
    return sourceBytes;
  }

  const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const srcCount = srcDoc.getPageCount();
  const outDoc = await PDFDocument.create();

  for (const desc of descriptors) {
    const srcIdx = Math.max(0, Math.min(srcCount - 1, Math.floor(Number(desc.sourcePageIndex) || 0)));
    const [copiedPage] = await outDoc.copyPages(srcDoc, [srcIdx]);
    const baseRot = copiedPage.getRotation()?.angle || 0;
    const delta = normalizeRotationDelta(desc.rotationDelta || 0);
    if (delta !== 0) {
      copiedPage.setRotation(degrees(normalizeRotationDelta(baseRot + delta)));
    }
    outDoc.addPage(copiedPage);
  }

  const saved = await outDoc.save();
  return new Uint8Array(saved);
}

/**
 * After committing `rebuildPdfBytesFromDescriptors`, resets every descriptor's
 * `sourcePageIndex` to its new sequential 0..N-1 index and `rotationDelta` to 0
 * while keeping every page's stable `pageId` intact!
 */
export function normalizeDescriptorsAfterCommit(descriptors = []) {
  return descriptors.map((desc, idx) => ({
    pageId: desc.pageId,
    sourcePageIndex: idx,
    rotationDelta: 0,
  }));
}
