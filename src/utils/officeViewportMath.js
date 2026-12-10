/**
 * Pure Xodo-Style Office Document Viewport & A4 Pagination Math
 * Shared by PPTX & DOCX viewers and A4 visual PDF export.
 */

export const OFFICE_MIN_ZOOM = 1.0;
export const OFFICE_MAX_ZOOM = 3.5;
export const OFFICE_DOUBLE_TAP_ZOOM = 2.0;
export const OFFICE_SIDE_PAD_PX = 10;
export const OFFICE_PAGE_GAP_PX = 12;
export const VIRTUAL_A4_WIDTH_PX = 794;
export const VIRTUAL_A4_HEIGHT_PX = 1123;

/**
 * Strictly clamps Office viewer zoom to [1.0, 3.5].
 * Never allows zooming out below 1.0x (Fit-to-Width floor).
 */
export function clampOfficeZoom(scale) {
  const n = Number(scale);
  if (!Number.isFinite(n)) return OFFICE_MIN_ZOOM;
  return Math.max(OFFICE_MIN_ZOOM, Math.min(OFFICE_MAX_ZOOM, Number(n.toFixed(3))));
}

/**
 * Toggles cleanly between Fit-to-Width (1.0x = 100%) and 2.0x (200%).
 */
export function computeOfficeDoubleTapZoom(currentZoom) {
  const z = clampOfficeZoom(currentZoom);
  return Math.abs(z - OFFICE_MIN_ZOOM) < 0.08 ? OFFICE_DOUBLE_TAP_ZOOM : OFFICE_MIN_ZOOM;
}

/**
 * Computes responsive Fit-to-Width metrics for a virtual page/slide canvas
 * inside the available viewport width (with clean 10px side padding).
 */
export function computeOfficeFitMetrics({
  viewportWidth,
  virtualWidth = VIRTUAL_A4_WIDTH_PX,
  zoom = OFFICE_MIN_ZOOM,
  sidePad = OFFICE_SIDE_PAD_PX,
} = {}) {
  const safeViewportW = Math.max(260, Number(viewportWidth) || 360);
  const availableWidth = Math.max(240, safeViewportW - Math.max(0, Number(sidePad) || 0) * 2);
  const safeVirtualW = Math.max(1, Number(virtualWidth) || VIRTUAL_A4_WIDTH_PX);
  const clampedZoom = clampOfficeZoom(zoom);
  const fitScale = availableWidth / safeVirtualW;
  const displayWidth = availableWidth * clampedZoom;
  const effectiveScale = fitScale * clampedZoom;

  return {
    availableWidth,
    zoom: clampedZoom,
    fitScale,
    displayWidth,
    effectiveScale,
  };
}

/**
 * Computes hardware-accelerated CSS transform (tx, ty, relScale) during an active
 * two-finger pinch gesture so content under the midpoint stays locked under the fingers.
 * Assumes transform-origin: 0 0 on the pinch stage inside the scroll container.
 */
export function computeOfficePinchCamera({
  startDist,
  currentDist,
  startZoom,
  startMidX,
  startMidY,
  currentMidX,
  currentMidY,
  containerLeft = 0,
  containerTop = 0,
  scrollLeft = 0,
  scrollTop = 0,
}) {
  const safeStartDist = Math.max(1, Number(startDist) || 1);
  const safeCurrentDist = Math.max(1, Number(currentDist) || safeStartDist);
  const safeStartZoom = clampOfficeZoom(startZoom);

  const rawTargetZoom = safeStartZoom * (safeCurrentDist / safeStartDist);
  const targetZoom = clampOfficeZoom(rawTargetZoom);
  const relScale = targetZoom / safeStartZoom;

  const contentX = startMidX - containerLeft + scrollLeft;
  const contentY = startMidY - containerTop + scrollTop;

  const desiredContentX = currentMidX - containerLeft + scrollLeft;
  const desiredContentY = currentMidY - containerTop + scrollTop;

  const tx = desiredContentX - contentX * relScale;
  const ty = desiredContentY - contentY * relScale;

  return {
    targetZoom,
    relScale,
    tx: Number(tx.toFixed(2)),
    ty: Number(ty.toFixed(2)),
  };
}

/**
 * Computes exact scrollLeft and scrollTop after committing a zoom transition
 * so the focal point remains anchored with zero jump.
 */
export function computeOfficeFocalScroll({
  prevZoom,
  nextZoom,
  focalClientX,
  focalClientY,
  containerLeft = 0,
  containerTop = 0,
  scrollLeft = 0,
  scrollTop = 0,
  extraPanX = 0,
  extraPanY = 0,
  sidePad = OFFICE_SIDE_PAD_PX,
}) {
  const safePrev = Math.max(OFFICE_MIN_ZOOM, Number(prevZoom) || OFFICE_MIN_ZOOM);
  const safeNext = clampOfficeZoom(nextZoom);
  const ratio = safeNext / safePrev;

  const viewportX = focalClientX - containerLeft;
  const viewportY = focalClientY - containerTop;

  const contentX = Math.max(0, scrollLeft + viewportX - sidePad);
  const contentY = Math.max(0, scrollTop + viewportY - OFFICE_PAGE_GAP_PX);

  const nextScrollLeft = Math.max(
    0,
    Math.round(contentX * ratio + sidePad - viewportX - extraPanX)
  );
  const nextScrollTop = Math.max(
    0,
    Math.round(contentY * ratio + OFFICE_PAGE_GAP_PX - viewportY - extraPanY)
  );

  return {
    scrollLeft: nextScrollLeft,
    scrollTop: nextScrollTop,
  };
}

/**
 * Paginates a tall rendered virtual A4 container (width 794px) into clean A4 page slices
 * of height <= pageHeight (1123px), snapping breaks before straddling table rows or blocks
 * so rows/lines are never sliced in half across PDF pages.
 */
export function computeA4SliceBounds({
  totalHeight,
  pageHeight = VIRTUAL_A4_HEIGHT_PX,
  avoidBoxes = [],
  minSliceHeight = 140,
} = {}) {
  const total = Math.max(1, Math.ceil(Number(totalHeight) || 0));
  const maxPageH = Math.max(200, Math.round(Number(pageHeight) || VIRTUAL_A4_HEIGHT_PX));
  const minSlice = Math.max(60, Math.min(maxPageH * 0.5, Number(minSliceHeight) || 140));

  if (total <= maxPageH + 4) {
    return [{ start: 0, end: total, height: total }];
  }

  const normalizedBoxes = (Array.isArray(avoidBoxes) ? avoidBoxes : [])
    .map((b) => ({
      top: Math.max(0, Number(b?.top) || 0),
      bottom: Math.max(0, Number(b?.bottom) || 0),
    }))
    .filter((b) => b.bottom > b.top && b.bottom - b.top < maxPageH * 0.88);

  const slices = [];
  let cursor = 0;
  let guard = 0;

  while (cursor < total && guard < 500) {
    guard += 1;
    const idealEnd = Math.min(total, cursor + maxPageH);
    if (idealEnd >= total) {
      slices.push({ start: cursor, end: total, height: total - cursor });
      break;
    }

    let bestBreak = idealEnd;
    for (const box of normalizedBoxes) {
      if (box.top < idealEnd - 1 && box.bottom > idealEnd + 1) {
        if (box.top >= cursor + minSlice) {
          bestBreak = Math.min(bestBreak, Math.floor(box.top));
        }
      }
    }

    const end = Math.max(cursor + minSlice, Math.min(idealEnd, bestBreak));
    slices.push({ start: cursor, end, height: end - cursor });
    cursor = end;
  }

  return slices;
}
