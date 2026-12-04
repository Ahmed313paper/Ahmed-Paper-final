/**
 * Ahmed's Paper V3.0 — Shared White-Margin Auto-Crop Detector
 * Reused between the Focus PDF Reader (one-tap visual margin trim) and
 * the Actions "القص والشيتات" Margin Trimmer tool (auto-detect margins).
 * Pure, deterministic pixel luminance scanner with safety padding and blank-page guards.
 */

const PT_TO_MM = 25.4 / 72;

export const ZERO_MARGIN_INSETS = Object.freeze({
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  hasSignificantMargins: false,
});

/**
 * Scans an RGBA pixel buffer (width × height) to locate the bounding box of
 * non-white ink/content pixels, returning normalized margin insets in [0, 0.28].
 */
export function detectWhiteMarginInsets(
  rgbaData,
  width,
  height,
  {
    luminanceThreshold = 240,
    safetyPadRatio = 0.02,
    minContentRatio = 0.55,
    maxInsetPerEdge = 0.28,
    minInkPixelsPerLine = 2,
  } = {}
) {
  if (!rgbaData || !width || !height || width < 8 || height < 8) {
    return { ...ZERO_MARGIN_INSETS };
  }

  // Subsample stride so even high-res canvases scan in < 2ms on mobile
  const stepX = Math.max(1, Math.floor(width / 220));
  const stepY = Math.max(1, Math.floor(height / 300));
  const minLineHits = Math.max(1, minInkPixelsPerLine);

  const isInkPixel = (x, y) => {
    const idx = (y * width + x) * 4;
    const a = rgbaData[idx + 3];
    if (a < 18) return false;
    const r = rgbaData[idx];
    const g = rgbaData[idx + 1];
    const b = rgbaData[idx + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    return lum < luminanceThreshold;
  };

  let topRow = -1;
  for (let y = 0; y < height; y += stepY) {
    let hits = 0;
    for (let x = 0; x < width; x += stepX) {
      if (isInkPixel(x, y)) {
        hits += 1;
        if (hits >= minLineHits) break;
      }
    }
    if (hits >= minLineHits) {
      topRow = y;
      break;
    }
  }

  // Blank or near-blank page guard — never crop an empty page
  if (topRow === -1) {
    return { ...ZERO_MARGIN_INSETS };
  }

  let bottomRow = height - 1;
  for (let y = height - 1; y >= topRow; y -= stepY) {
    let hits = 0;
    for (let x = 0; x < width; x += stepX) {
      if (isInkPixel(x, y)) {
        hits += 1;
        if (hits >= minLineHits) break;
      }
    }
    if (hits >= minLineHits) {
      bottomRow = y;
      break;
    }
  }

  let leftCol = 0;
  for (let x = 0; x < width; x += stepX) {
    let hits = 0;
    for (let y = topRow; y <= bottomRow; y += stepY) {
      if (isInkPixel(x, y)) {
        hits += 1;
        if (hits >= minLineHits) break;
      }
    }
    if (hits >= minLineHits) {
      leftCol = x;
      break;
    }
  }

  let rightCol = width - 1;
  for (let x = width - 1; x >= leftCol; x -= stepX) {
    let hits = 0;
    for (let y = topRow; y <= bottomRow; y += stepY) {
      if (isInkPixel(x, y)) {
        hits += 1;
        if (hits >= minLineHits) break;
      }
    }
    if (hits >= minLineHits) {
      rightCol = x;
      break;
    }
  }

  const clampEdge = (val) => Math.max(0, Math.min(maxInsetPerEdge, val));
  let top = clampEdge(topRow / height - safetyPadRatio);
  let bottom = clampEdge((height - 1 - bottomRow) / height - safetyPadRatio);
  let left = clampEdge(leftCol / width - safetyPadRatio);
  let right = clampEdge((width - 1 - rightCol) / width - safetyPadRatio);

  // Enforce minimum visible content ratio so headers/tiny pages are never over-cropped
  const maxHorizontalSum = Math.max(0, 1 - minContentRatio);
  const maxVerticalSum = Math.max(0, 1 - minContentRatio);

  if (left + right > maxHorizontalSum) {
    const scale = maxHorizontalSum / (left + right);
    left *= scale;
    right *= scale;
  }
  if (top + bottom > maxVerticalSum) {
    const scale = maxVerticalSum / (top + bottom);
    top *= scale;
    bottom *= scale;
  }

  // Round neatly to 4 decimals
  top = Math.round(top * 10000) / 10000;
  right = Math.round(right * 10000) / 10000;
  bottom = Math.round(bottom * 10000) / 10000;
  left = Math.round(left * 10000) / 10000;

  const hasSignificantMargins = left + right >= 0.03 || top + bottom >= 0.03;

  return {
    top,
    right,
    bottom,
    left,
    hasSignificantMargins,
  };
}

/**
 * Convenience browser wrapper that samples a rendered HTMLCanvasElement safely.
 */
export function detectCanvasWhiteMargins(canvas, options = {}) {
  if (!canvas || !canvas.width || !canvas.height) {
    return { ...ZERO_MARGIN_INSETS };
  }
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { ...ZERO_MARGIN_INSETS };
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return detectWhiteMarginInsets(imageData.data, canvas.width, canvas.height, options);
  } catch {
    return { ...ZERO_MARGIN_INSETS };
  }
}

/**
 * Computes visual viewport scale & origin translation for rendering a PDF page
 * filled cleanly to the container width while trimming excess white borders.
 * Never alters underlying PDF bytes or detaches annotations/text overlays.
 */
export function computeVisualAutoCropLayout(insets, baseWidth, baseHeight) {
  const safeW = Math.max(1, Number(baseWidth) || 1);
  const safeH = Math.max(1, Number(baseHeight) || 1);
  if (!insets || !insets.hasSignificantMargins) {
    return {
      active: false,
      viewportWidth: safeW,
      viewportHeight: safeH,
      scale: 1,
      translateX: 0,
      translateY: 0,
    };
  }

  const contentRatioW = Math.max(0.55, 1 - (insets.left || 0) - (insets.right || 0));
  const contentRatioH = Math.max(0.55, 1 - (insets.top || 0) - (insets.bottom || 0));

  // Scale page horizontally so detected ink fills full container width
  const scale = Math.min(1.85, 1 / contentRatioW);
  const viewportWidth = safeW;
  const viewportHeight = Math.round(safeH * contentRatioH * scale);
  const translateX = -Math.round((insets.left || 0) * safeW * scale);
  const translateY = -Math.round((insets.top || 0) * safeH * scale);

  return {
    active: true,
    viewportWidth,
    viewportHeight,
    scale,
    translateX,
    translateY,
  };
}

/**
 * Converts normalized insets into rounded millimeters (or percentages) for TrimMarginsTool.
 */
export function insetsToMarginValues(insets, pageWidthPt, pageHeightPt, unit = 'mm') {
  const safe = insets || ZERO_MARGIN_INSETS;
  if (unit === 'percent') {
    return {
      top: Math.round((safe.top || 0) * 100),
      bottom: Math.round((safe.bottom || 0) * 100),
      left: Math.round((safe.left || 0) * 100),
      right: Math.round((safe.right || 0) * 100),
    };
  }
  const widthMm = Math.max(1, (Number(pageWidthPt) || 595) * PT_TO_MM);
  const heightMm = Math.max(1, (Number(pageHeightPt) || 842) * PT_TO_MM);
  return {
    top: Math.max(0, Math.round((safe.top || 0) * heightMm)),
    bottom: Math.max(0, Math.round((safe.bottom || 0) * heightMm)),
    left: Math.max(0, Math.round((safe.left || 0) * widthMm)),
    right: Math.max(0, Math.round((safe.right || 0) * widthMm)),
  };
}
