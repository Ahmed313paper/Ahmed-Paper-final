/**
 * Ahmed's Paper V2.8 — Pure PDF Viewport Math Engine
 * Handles 60fps Hybrid Two-Finger Pinch-to-Zoom transforms, focal-point scroll preservation,
 * Double-Tap Fit-Width <-> 175% toggling, High-DPI canvas scale budgeting, and Vertical Fast-Scroller math.
 */

export const MIN_READER_ZOOM = 0.75;
export const MAX_READER_ZOOM = 4.0;
export const DOUBLE_TAP_ZOOM = 1.75;
export const FAST_SCROLLER_IDLE_MS = 1300;
export const ZOOM_BADGE_IDLE_MS = 1000;
export const PINCH_RERENDER_DEBOUNCE_MS = 180;

export const MOBILE_MAX_CANVAS_EDGE = 2048;
export const MOBILE_MAX_CANVAS_AREA = 3_000_000; // <= 3,000,000 px prevents silent GPU blank wipes on mobile
export const DESKTOP_MAX_CANVAS_EDGE = 4096;
export const DESKTOP_MAX_CANVAS_AREA = 12_000_000; // <= 12,000,000 px safe desktop texture budget

export const PDF_ZOOM_MODE_KEY = 'mivra_pdf_zoom_mode';
export const PDF_ZOOM_MODES = {
  XODO_SMOOTH: 'xodo_smooth',
  CLASSIC_COMMIT: 'classic_commit',
};
export const DEFAULT_PDF_ZOOM_MODE = PDF_ZOOM_MODES.XODO_SMOOTH;
export const PDF_ZOOM_MODE_EVENT = 'mivra-pdf-zoom-mode-changed';

export const XODO_MIN_ZOOM = 1.0;
export const XODO_MAX_ZOOM = 4.5;
export const XODO_DOUBLE_TAP_ZOOM = 2.2;
export const XODO_TILE_IDLE_MS = 100;
export const XODO_MAX_TILE_PIXELS = 9_500_000; // Strictly < 10,000,000 px so iPhone/iPad Safari never runs out of memory

export function isMobileViewport() {
  if (typeof navigator !== 'undefined') {
    const ua = String(navigator.userAgent || '');
    if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua)) {
      return true;
    }
    if (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1) {
      return true;
    }
  }
  if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
    return window.innerWidth <= 820;
  }
  return false;
}

export function clampZoom(scale) {
  const n = Number(scale);
  if (!Number.isFinite(n)) return 1;
  return Math.max(MIN_READER_ZOOM, Math.min(MAX_READER_ZOOM, Number(n.toFixed(3))));
}

/**
 * V3.0 Part 3B — Adaptive Page Virtualization Buffer.
 * Low-RAM mobile devices (<= 4 GB) render strictly ±1 page around the current viewport
 * so 100+ page PDFs never hit browser GPU/RAM ceilings. Higher-RAM devices render ±2.
 */
export function getAdaptiveRenderBuffer(deviceMemoryGb) {
  const mem = Number(deviceMemoryGb);
  if (Number.isFinite(mem) && mem > 0 && mem <= 4) {
    return 1;
  }
  return 2;
}

/**
 * V3.0 Part 3B — Adaptive Device Pixel Ratio Cap.
 * Prevents runaway high-DPI canvas allocation on 3x–4x mobile screens.
 */
export function getAdaptiveDevicePixelRatio(rawDpr = 1, deviceMemoryGb) {
  const safeDpr = Math.max(1, Number(rawDpr) || 1);
  const mem = Number(deviceMemoryGb);
  const cap = Number.isFinite(mem) && mem > 0 && mem <= 4 ? 1.5 : 2.0;
  return Math.min(safeDpr, cap);
}

/**
 * Computes exact safe canvas pixel dimensions and clamped renderScale BEFORE allocating canvas backing store.
 * Dynamically adapts to scanned 300-600 DPI pages, CAD sheets, and high-zoom levels without exceeding
 * mobile (<= 3,000,000 px, <= 2048px edge) or desktop (<= 12,000,000 px, <= 4096px edge) GPU ceilings.
 */
export function computeSafeCanvasBudget({
  baseWidth = 595,
  baseHeight = 842,
  desiredScale = 1,
  isMobile = false,
}) {
  const w = Math.max(1, Number(baseWidth) || 595);
  const h = Math.max(1, Number(baseHeight) || 842);
  let renderScale = Math.max(0.1, Number(desiredScale) || 1);

  const maxEdge = isMobile ? MOBILE_MAX_CANVAS_EDGE : DESKTOP_MAX_CANVAS_EDGE;
  const maxArea = isMobile ? MOBILE_MAX_CANVAS_AREA : DESKTOP_MAX_CANVAS_AREA;

  const maxEdgeScale = maxEdge / Math.max(w, h);
  if (renderScale > maxEdgeScale) {
    renderScale = maxEdgeScale;
  }

  const areaAtScale = w * renderScale * (h * renderScale);
  if (areaAtScale > maxArea) {
    renderScale *= Math.sqrt(maxArea / areaAtScale);
  }

  const pixelWidth = Math.max(1, Math.floor(w * renderScale));
  const pixelHeight = Math.max(1, Math.floor(h * renderScale));

  return {
    renderScale,
    pixelWidth,
    pixelHeight,
    totalPixels: pixelWidth * pixelHeight,
  };
}

/**
 * Toggles cleanly between Fit-Width (100% / 1.0) and 175% (1.75).
 */
export function computeDoubleTapTargetZoom(currentZoom) {
  const z = clampZoom(currentZoom);
  return Math.abs(z - 1.0) < 0.08 ? DOUBLE_TAP_ZOOM : 1.0;
}

/**
 * Computes hardware-accelerated CSS transform (tx, ty, relScale) during an active
 * two-finger pinch gesture so the content beneath the midpoint stays locked under the fingers.
 * Assumes transform-origin: 0 0 on the pages wrapper inside the scroll container.
 */
export function computePinchTransform({
  startDist,
  currentDist,
  startScale,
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
  const safeStartScale = clampZoom(startScale);

  const rawTargetScale = safeStartScale * (safeCurrentDist / safeStartDist);
  const targetScale = clampZoom(rawTargetScale);
  const relScale = targetScale / safeStartScale;

  // Content-space coordinates of the starting midpoint (in scroll content coordinates)
  const contentX = startMidX - containerLeft + scrollLeft;
  const contentY = startMidY - containerTop + scrollTop;

  // Desired screen-space position of that same content point under currentMid
  const desiredContentX = currentMidX - containerLeft + scrollLeft;
  const desiredContentY = currentMidY - containerTop + scrollTop;

  // Under transform: translate3d(tx, ty, 0) scale(relScale) with origin 0 0:
  // renderedPos = contentPos * relScale + translate
  const tx = desiredContentX - contentX * relScale;
  const ty = desiredContentY - contentY * relScale;

  return {
    targetScale,
    relScale,
    tx: Number(tx.toFixed(2)),
    ty: Number(ty.toFixed(2)),
  };
}

/**
 * Computes the exact scrollLeft and scrollTop after committing a zoom change from prevScale -> nextScale
 * so the point under (focalClientX, focalClientY) remains anchored with zero jump.
 */
export function computeFocalScrollAfterZoom({
  prevScale,
  nextScale,
  focalClientX,
  focalClientY,
  containerLeft = 0,
  containerTop = 0,
  scrollLeft = 0,
  scrollTop = 0,
  extraPanX = 0,
  extraPanY = 0,
}) {
  const safePrev = Math.max(0.1, Number(prevScale) || 1);
  const safeNext = clampZoom(nextScale);
  const ratio = safeNext / safePrev;

  const viewportX = focalClientX - containerLeft;
  const viewportY = focalClientY - containerTop;

  const contentX = scrollLeft + viewportX;
  const contentY = scrollTop + viewportY;

  const nextScrollLeft = Math.max(0, Math.round(contentX * ratio - viewportX - extraPanX));
  const nextScrollTop = Math.max(0, Math.round(contentY * ratio - viewportY - extraPanY));

  return {
    scrollLeft: nextScrollLeft,
    scrollTop: nextScrollTop,
  };
}

/**
 * Computes crisp High-DPI render scale for PDF.js canvas after gesture release.
 * Targets `devicePixelRatio * currentZoomScale` (effective DPR scaling with zoom)
 * while clamping strictly to safe mobile/desktop browser GPU texture budgets so
 * 300-600 DPI scanned pages and 4x zoom stay fast and never blank-wipe.
 */
export function computeHighDpiRenderScale({
  displayScale,
  zoomScale = 1,
  devicePixelRatio = 1,
  baseWidth = 595,
  baseHeight = 842,
  isMobile = false,
}) {
  const safeDisplay = Math.max(0.1, Number(displayScale) || 1);
  const safeDpr = Math.max(1, Math.min(3, Number(devicePixelRatio) || 1));
  const safeZoom = clampZoom(zoomScale);

  const desiredPixelRatio = Math.min(3, Math.max(safeDpr, Math.min(safeDpr * safeZoom, safeDpr * 1.35)));
  const desiredScale = safeDisplay * desiredPixelRatio;

  const budget = computeSafeCanvasBudget({
    baseWidth,
    baseHeight,
    desiredScale,
    isMobile,
  });

  return Math.max(0.1, budget.renderScale);
}

/**
 * Computes normalized [0..1] Vertical Fast-Scroller thumb progress.
 */
export function computeScrubberRatio({
  scrollTop = 0,
  scrollHeight = 1,
  clientHeight = 1,
  currentPage = 1,
  pageCount = 1,
  viewMode = 'continuous',
}) {
  if (viewMode === 'single') {
    if (pageCount <= 1) return 0;
    return Math.max(0, Math.min(1, (currentPage - 1) / Math.max(1, pageCount - 1)));
  }
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  if (maxScroll <= 1) {
    if (pageCount <= 1) return 0;
    return Math.max(0, Math.min(1, (currentPage - 1) / Math.max(1, pageCount - 1)));
  }
  return Math.max(0, Math.min(1, scrollTop / maxScroll));
}

/**
 * Maps a normalized [0..1] vertical scrubber ratio to a 1-indexed page number [1..pageCount].
 */
export function computePageFromScrubRatio(ratio, pageCount = 1) {
  const total = Math.max(1, Math.floor(Number(pageCount) || 1));
  if (total <= 1) return 1;
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  return Math.max(1, Math.min(total, Math.round(clamped * (total - 1)) + 1));
}

/**
 * Maps a normalized [0..1] vertical scrubber ratio to container scrollTop.
 */
export function computeScrollTopFromRatio(ratio, scrollHeight = 1, clientHeight = 1) {
  const maxScroll = Math.max(0, scrollHeight - clientHeight);
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  return Math.round(clamped * maxScroll);
}

/**
 * Resolves the accurate 1-indexed page number at the viewport center in O(log N)
 * for both 'xodo_smooth' (from panY/scale + page offsets) and 'classic_commit' (from scrollTop + page offsets).
 */
export function resolveReaderPageAtViewport({
  pageRefsMap,
  pageCount = 1,
  viewMode = 'continuous',
  currentPage = 1,
  isVirtualScroll = false,
  scrollTop = 0,
  scrollHeight = 1,
  clientHeight = 1,
  scale = 1,
  panY = 0,
  fallbackRatio = 0,
}) {
  const total = Math.max(1, Math.floor(Number(pageCount) || 1));
  if (total <= 1) return 1;

  if (viewMode === 'single') {
    return Math.max(1, Math.min(total, Math.floor(Number(currentPage) || 1)));
  }

  const vh = Math.max(1, Number(clientHeight) || 1);
  const maxScroll = Math.max(0, (Number(scrollHeight) || 0) - vh);
  const effectiveScrollTop = isVirtualScroll
    ? Math.max(0, -(Number(panY) || 0))
    : Math.max(0, Number(scrollTop) || 0);

  if (maxScroll > 4 && effectiveScrollTop <= 2) {
    return 1;
  }
  if (maxScroll > 4 && effectiveScrollTop >= maxScroll - 2) {
    return total;
  }

  if (pageRefsMap && typeof pageRefsMap.get === 'function' && pageRefsMap.size > 0) {
    const safeScale = Math.max(0.1, Number(scale) || 1);
    const contentCenterY = isVirtualScroll
      ? (vh / 2 - (Number(panY) || 0)) / safeScale
      : effectiveScrollTop + vh / 2;

    let lo = 1;
    let hi = total;
    let bestPage = null;
    let bestDist = Infinity;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const el = pageRefsMap.get(mid);
      if (!el) {
        bestPage = null;
        break;
      }
      const top = el.offsetTop;
      const bottom = top + el.offsetHeight;
      if (contentCenterY >= top && contentCenterY <= bottom) {
        return mid;
      }
      const dist = contentCenterY < top ? top - contentCenterY : contentCenterY - bottom;
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = mid;
      }
      if (contentCenterY < top) {
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    if (bestPage !== null) {
      return bestPage;
    }
  }

  return computePageFromScrubRatio(fallbackRatio, total);
}

export const WIDTH_CHANGE_THRESHOLD_PX = 2;

/**
 * Returns true ONLY for real container width / orientation changes (> 2px),
 * ignoring height-only mobile browser URL bar show/hide resizes.
 */
export function shouldRelayoutForWidthChange(
  lastWidth,
  nextWidth,
  threshold = WIDTH_CHANGE_THRESHOLD_PX
) {
  const prev = Number(lastWidth);
  const next = Number(nextWidth);
  if (!Number.isFinite(next) || next <= 0) return false;
  if (!Number.isFinite(prev) || prev <= 0) return true;
  return Math.abs(next - prev) > threshold;
}

/**
 * Computes responsive fit-width page target width in CSS px from the reader viewport width.
 */
export function computeFitWidthTarget(containerWidth) {
  const w = Math.max(280, Math.floor(Number(containerWidth) || 360));
  const horizontalPadding = w < 640 ? 20 : 48;
  return Math.min(820, Math.max(280, w - horizontalPadding));
}

/**
 * Captures the current page and relative vertical offset inside that page before a width/orientation relayout.
 */
export function captureScrollPageAnchor(container, pageElement, currentPage = 1) {
  if (!container) {
    return { pageNumber: currentPage, offsetRatio: 0, fallbackScrollRatio: 0 };
  }
  const maxScroll = Math.max(1, container.scrollHeight - container.clientHeight);
  const fallbackScrollRatio = Math.max(0, Math.min(1, container.scrollTop / maxScroll));

  if (!pageElement) {
    return { pageNumber: currentPage, offsetRatio: 0, fallbackScrollRatio };
  }
  const containerRect = container.getBoundingClientRect();
  const pageRect = pageElement.getBoundingClientRect();
  const pageHeight = Math.max(1, pageRect.height);
  const offsetInsidePage = containerRect.top - pageRect.top;
  const offsetRatio = Math.max(0, Math.min(1, offsetInsidePage / pageHeight));

  return {
    pageNumber: currentPage,
    offsetRatio,
    fallbackScrollRatio,
  };
}

/**
 * Restores scroll position cleanly to the captured page anchor after a width/orientation relayout.
 */
export function restoreScrollPageAnchor(container, pageElement, anchor) {
  if (!container || !anchor) return;
  if (pageElement) {
    const containerRect = container.getBoundingClientRect();
    const pageRect = pageElement.getBoundingClientRect();
    const pageTopInScroll = container.scrollTop + (pageRect.top - containerRect.top);
    const targetTop = Math.round(pageTopInScroll + (anchor.offsetRatio || 0) * pageRect.height);
    container.scrollTop = Math.max(0, targetTop);
    return;
  }
  if (anchor.fallbackScrollRatio > 0.005) {
    const nextMax = Math.max(0, container.scrollHeight - container.clientHeight);
    container.scrollTop = Math.round(anchor.fallbackScrollRatio * nextMax);
  }
}

export function normalizePdfZoomMode(raw) {
  return raw === PDF_ZOOM_MODES.CLASSIC_COMMIT
    ? PDF_ZOOM_MODES.CLASSIC_COMMIT
    : PDF_ZOOM_MODES.XODO_SMOOTH;
}

export function loadPdfZoomMode(storage) {
  try {
    const store =
      storage || (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
    if (!store) return DEFAULT_PDF_ZOOM_MODE;
    return normalizePdfZoomMode(store.getItem(PDF_ZOOM_MODE_KEY));
  } catch {
    return DEFAULT_PDF_ZOOM_MODE;
  }
}

export function savePdfZoomMode(mode, storage) {
  const normalized = normalizePdfZoomMode(mode);
  try {
    const store =
      storage || (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
    store?.setItem(PDF_ZOOM_MODE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent(PDF_ZOOM_MODE_EVENT, { detail: { mode: normalized } })
      );
    }
  } catch {
    // ignore event errors
  }
  return normalized;
}

export function clampXodoZoom(scale) {
  const n = Number(scale);
  if (!Number.isFinite(n)) return XODO_MIN_ZOOM;
  return Math.max(XODO_MIN_ZOOM, Math.min(XODO_MAX_ZOOM, n));
}

export function clampXodoCamera({
  scale = 1,
  panX = 0,
  panY = 0,
  viewportWidth = 1,
  viewportHeight = 1,
  contentWidth = 1,
  contentHeight = 1,
}) {
  const clampedScale = clampXodoZoom(scale);
  const vw = Math.max(1, Number(viewportWidth) || 1);
  const vh = Math.max(1, Number(viewportHeight) || 1);
  const cw = Math.max(1, Number(contentWidth) || vw);
  const ch = Math.max(1, Number(contentHeight) || vh);

  const scaledW = cw * clampedScale;
  const scaledH = ch * clampedScale;

  let nextPanX;
  if (scaledW <= vw + 0.5) {
    nextPanX = (vw - scaledW) / 2;
  } else {
    const minPanX = vw - scaledW;
    nextPanX = Math.max(minPanX, Math.min(0, Number(panX) || 0));
  }

  let nextPanY;
  if (scaledH <= vh + 0.5) {
    nextPanY = 0;
  } else {
    const minPanY = vh - scaledH;
    nextPanY = Math.max(minPanY, Math.min(0, Number(panY) || 0));
  }

  return {
    scale: clampedScale,
    panX: nextPanX,
    panY: nextPanY,
    scaledW,
    scaledH,
    maxScrollY: Math.max(0, scaledH - vh),
  };
}

export function computeXodoFocalCamera({
  scale = 1,
  panX = 0,
  panY = 0,
  nextScale = 1,
  focalLocalX = 0,
  focalLocalY = 0,
  nextFocalLocalX,
  nextFocalLocalY,
  viewportWidth = 1,
  viewportHeight = 1,
  contentWidth = 1,
  contentHeight = 1,
}) {
  const safePrevScale = Math.max(0.1, Number(scale) || 1);
  const clampedNextScale = clampXodoZoom(nextScale);
  const fx = Number.isFinite(focalLocalX) ? focalLocalX : viewportWidth / 2;
  const fy = Number.isFinite(focalLocalY) ? focalLocalY : viewportHeight / 2;
  const nfx = Number.isFinite(nextFocalLocalX) ? nextFocalLocalX : fx;
  const nfy = Number.isFinite(nextFocalLocalY) ? nextFocalLocalY : fy;

  const contentX = (fx - (Number(panX) || 0)) / safePrevScale;
  const contentY = (fy - (Number(panY) || 0)) / safePrevScale;

  const rawPanX = nfx - contentX * clampedNextScale;
  const rawPanY = nfy - contentY * clampedNextScale;

  return clampXodoCamera({
    scale: clampedNextScale,
    panX: rawPanX,
    panY: rawPanY,
    viewportWidth,
    viewportHeight,
    contentWidth,
    contentHeight,
  });
}

export function computeXodoTileCrop({
  surfaceRect,
  viewportRect,
  pageWidth = 1,
  pageHeight = 1,
  scale = 1,
  dpr = 1,
  isMobile = false,
  overscanPx = 24,
}) {
  if (!surfaceRect || !viewportRect) return null;
  if (surfaceRect.width <= 1 || surfaceRect.height <= 1) return null;

  const pad = Math.max(0, Number(overscanPx) || 0);
  const visLeft = Math.max(surfaceRect.left, viewportRect.left - pad);
  const visTop = Math.max(surfaceRect.top, viewportRect.top - pad);
  const visRight = Math.min(surfaceRect.right, viewportRect.right + pad);
  const visBottom = Math.min(surfaceRect.bottom, viewportRect.bottom + pad);

  if (visRight <= visLeft + 2 || visBottom <= visTop + 2) {
    return null;
  }

  const u0 = Math.max(0, Math.min(1, (visLeft - surfaceRect.left) / surfaceRect.width));
  const v0 = Math.max(0, Math.min(1, (visTop - surfaceRect.top) / surfaceRect.height));
  const u1 = Math.max(0, Math.min(1, (visRight - surfaceRect.left) / surfaceRect.width));
  const v1 = Math.max(0, Math.min(1, (visBottom - surfaceRect.top) / surfaceRect.height));

  const pw = Math.max(1, Number(pageWidth) || 1);
  const ph = Math.max(1, Number(pageHeight) || 1);

  const cropX = u0 * pw;
  const cropY = v0 * ph;
  const cropW = Math.max(1, (u1 - u0) * pw);
  const cropH = Math.max(1, (v1 - v0) * ph);

  const safeDpr = Math.max(1, Math.min(3, Number(dpr) || 1));
  const safeScale = clampXodoZoom(scale);
  const maxTileArea = isMobile ? 4_500_000 : XODO_MAX_TILE_PIXELS; // Strictly < 10,000,000 px
  const maxTileEdge = isMobile ? 2560 : 4096;

  let effectiveZoomRatio = safeScale * safeDpr;
  const maxEdgeRatio = maxTileEdge / Math.max(cropW, cropH);
  if (effectiveZoomRatio > maxEdgeRatio) {
    effectiveZoomRatio = maxEdgeRatio;
  }
  const totalPx = cropW * effectiveZoomRatio * (cropH * effectiveZoomRatio);
  if (totalPx > maxTileArea) {
    effectiveZoomRatio *= Math.sqrt(maxTileArea / totalPx);
  }
  effectiveZoomRatio = Math.max(1, effectiveZoomRatio);

  const pixelWidth = Math.max(1, Math.floor(cropW * effectiveZoomRatio));
  const pixelHeight = Math.max(1, Math.floor(cropH * effectiveZoomRatio));

  return {
    cropX,
    cropY,
    cropW,
    cropH,
    pixelWidth,
    pixelHeight,
    totalPixels: pixelWidth * pixelHeight,
    effectiveZoomRatio,
  };
}

export const BOTTOM_PAGE_PILL_IDLE_MS = 2000;
export const READER_SCROLL_SETTLE_MS = 120;
export const READER_PAGE_RENDER_DEBOUNCE_MS = 120;

/**
 * Computes the virtualized page window [visibleStart - buffer .. visibleEnd + buffer]
 * in O(log N + visible) from measured DOM page offsets so rapid flick-scrolls only render
 * the visible viewport pages plus a small ±2 buffer.
 */
export function computeVisiblePageWindow({
  pageRefsMap,
  pageCount = 1,
  scrollTop = 0,
  clientHeight = 1,
  buffer = 2,
}) {
  const total = Math.max(1, Math.floor(Number(pageCount) || 1));
  const buf = Math.max(0, Math.floor(Number(buffer) || 0));
  const viewTop = Math.max(0, Number(scrollTop) || 0);
  const viewBottom = viewTop + Math.max(1, Number(clientHeight) || 1);

  if (!pageRefsMap || typeof pageRefsMap.get !== 'function' || pageRefsMap.size === 0) {
    const pages = new Set();
    const maxInit = Math.min(total, 1 + buf);
    for (let p = 1; p <= maxInit; p += 1) pages.add(p);
    return { startPage: 1, endPage: maxInit, pages };
  }

  let lo = 1;
  let hi = total;
  let firstIntersecting = total;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const el = pageRefsMap.get(mid);
    if (!el) {
      firstIntersecting = 1;
      break;
    }
    const bottom = el.offsetTop + el.offsetHeight;
    if (bottom >= viewTop) {
      firstIntersecting = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  let visibleEnd = firstIntersecting;
  for (let p = firstIntersecting; p <= total; p += 1) {
    const el = pageRefsMap.get(p);
    if (!el) break;
    if (el.offsetTop > viewBottom) break;
    visibleEnd = p;
  }

  const startPage = Math.max(1, firstIntersecting - buf);
  const endPage = Math.min(total, visibleEnd + buf);
  const pages = new Set();
  for (let p = startPage; p <= endPage; p += 1) {
    pages.add(p);
  }
  const currentPage = resolveReaderPageAtViewport({
    pageRefsMap,
    pageCount: total,
    viewMode: 'continuous',
    currentPage: firstIntersecting,
    isVirtualScroll: false,
    scrollTop: viewTop,
    scrollHeight: (pageRefsMap.get(total)?.offsetTop || 0) + (pageRefsMap.get(total)?.offsetHeight || 1),
    clientHeight: Math.max(1, Number(clientHeight) || 1),
  });
  return { startPage, endPage, pages, currentPage };
}

/**
 * Computes the GPU translateY offset (px) for the Xodo-style bottom-right floating page pill
 * relative to its resting bottom edge (`16px + safe-area-inset-bottom`), keeping it 12px above
 * the bottom toolbar when visible and returning to 0px in full-screen reading mode.
 */
export function computeBottomPillOffsetPx({
  isToolbarVisible = false,
  toolbarHeight = 64,
  baseEdgePx = 16,
  gapAboveToolbarPx = 12,
}) {
  if (!isToolbarVisible) return 0;
  const barH = Math.max(0, Number(toolbarHeight) || 64);
  const base = Math.max(0, Number(baseEdgePx) || 0);
  const gap = Math.max(0, Number(gapAboveToolbarPx) || 0);
  return -Math.max(0, Math.round(barH + gap - base));
}

