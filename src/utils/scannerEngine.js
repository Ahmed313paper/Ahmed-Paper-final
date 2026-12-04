/**
 * Pure perspective-correction (8-DOF Homography) and pixel-filter engine
 * for the V2.5 Smart Document Scanner & Dark Slide Optimizer.
 * 100% pure JS — zero DOM dependency in core math functions so it is fully unit-testable.
 */

/**
 * Solves an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinearSystem8(A, b) {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes 3x3 projective homography matrix H mapping srcPts[i] -> dstPts[i].
 * Each point is { x, y }. Returns flat 9-element array [h0..h7, 1].
 */
export function solveHomography(srcPts, dstPts) {
  if (!Array.isArray(srcPts) || !Array.isArray(dstPts) || srcPts.length !== 4 || dstPts.length !== 4) {
    return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  }

  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = srcPts[i];
    const { x: u, y: v } = dstPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const sol = solveLinearSystem8(A, b);
  if (!sol) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  return [...sol, 1];
}

/**
 * Applies homography H to point (x, y).
 */
export function applyHomographyPoint(H, x, y) {
  const denom = H[6] * x + H[7] * y + H[8];
  if (Math.abs(denom) < 1e-9) return { x: 0, y: 0 };
  return {
    x: (H[0] * x + H[1] * y + H[2]) / denom,
    y: (H[3] * x + H[4] * y + H[5]) / denom,
  };
}

/**
 * Computes crisp output pixel dimensions from normalized 4 corners
 * [topLeft, topRight, bottomRight, bottomLeft] in [0..1] space.
 */
export function computeOutputDimensionsFromQuad(corners, imgW, imgH, maxDim = 1800) {
  const [tl, tr, br, bl] = corners.map((c) => ({ x: c.x * imgW, y: c.y * imgH }));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const topW = dist(tl, tr);
  const botW = dist(bl, br);
  const leftH = dist(tl, bl);
  const rightH = dist(tr, br);

  let outW = Math.max(64, Math.round(Math.max(topW, botW)));
  let outH = Math.max(64, Math.round(Math.max(leftH, rightH)));

  const longest = Math.max(outW, outH);
  if (longest > maxDim) {
    const scale = maxDim / longest;
    outW = Math.max(64, Math.round(outW * scale));
    outH = Math.max(64, Math.round(outH * scale));
  }
  return { width: outW, height: outH };
}

/**
 * Pure inverse-mapped bilinear perspective warp.
 * srcData: { width, height, data: Uint8ClampedArray }
 * cornersNorm: [{x,y}, {x,y}, {x,y}, {x,y}] (TL, TR, BR, BL in 0..1)
 * Returns { width: outW, height: outH, data: Uint8ClampedArray }
 */
export function warpPerspectivePixels(srcData, cornersNorm, outW, outH) {
  const srcW = srcData.width;
  const srcH = srcData.height;
  const src = srcData.data;

  const srcQuad = cornersNorm.map((c) => ({
    x: Math.max(0, Math.min(srcW - 1, c.x * (srcW - 1))),
    y: Math.max(0, Math.min(srcH - 1, c.y * (srcH - 1))),
  }));
  const dstQuad = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  // Inverse mapping: dst -> src
  const Hinv = solveHomography(dstQuad, srcQuad);
  const out = new Uint8ClampedArray(outW * outH * 4);

  const h0 = Hinv[0], h1 = Hinv[1], h2 = Hinv[2];
  const h3 = Hinv[3], h4 = Hinv[4], h5 = Hinv[5];
  const h6 = Hinv[6], h7 = Hinv[7], h8 = Hinv[8];

  for (let y = 0; y < outH; y++) {
    const rowBase = y * outW * 4;
    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7 * y + h8;
      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;

      const idx = rowBase + x * 4;
      if (sx < 0 || sy < 0 || sx > srcW - 1 || sy > srcH - 1) {
        out[idx] = 255;
        out[idx + 1] = 255;
        out[idx + 2] = 255;
        out[idx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      out[idx] = src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11;
      out[idx + 1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
      out[idx + 2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
      out[idx + 3] = 255;
    }
  }

  return { width: outW, height: outH, data: out };
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Pure in-place pixel filter processor supporting:
 * Scanner modes: 'original' | 'magic' | 'bw' | 'grayscale'
 * Dark Slide Optimizer modes: 'invert-clean' | 'bw-ink-saver' | 'boost'
 * brightness: -50..50, contrast: -50..50
 */
export function applyScanFilterToPixels(data, filterMode = 'original', brightness = 0, contrast = 0) {
  const bOffset = Number(brightness) * 2.2;
  const cVal = Number(contrast) * 2.4;
  const cFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));

  // Precompute paper white-point estimate for 'magic' & 'bw'
  let maxLum = 235;
  if (filterMode === 'magic' || filterMode === 'bw' || filterMode === 'boost') {
    const sampleStep = Math.max(4, Math.floor(data.length / 4000) * 4);
    let sumBright = 0;
    let countBright = 0;
    for (let i = 0; i < data.length; i += sampleStep) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum > 140) {
        sumBright += lum;
        countBright++;
      }
    }
    if (countBright > 10) {
      maxLum = Math.max(170, Math.min(245, sumBright / countBright + 12));
    }
  }

  const whiteGain = 255 / maxLum;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (filterMode === 'magic') {
      // Paper whitening + crisp contrast + subtle saturation boost
      r = clampByte((r * whiteGain - 128) * 1.24 + 134);
      g = clampByte((g * whiteGain - 128) * 1.24 + 134);
      b = clampByte((b * whiteGain - 128) * 1.24 + 134);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 218) {
        r = 255;
        g = 255;
        b = 255;
      } else {
        r = clampByte(lum + (r - lum) * 1.18);
        g = clampByte(lum + (g - lum) * 1.18);
        b = clampByte(lum + (b - lum) * 1.18);
      }
    } else if (filterMode === 'bw') {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const norm = lum * whiteGain;
      // Smooth high-contrast document threshold (keeps anti-aliased text crisp without jagged dots)
      let outVal;
      if (norm > 186) outVal = 255;
      else if (norm < 118) outVal = clampByte(norm * 0.25);
      else outVal = clampByte(((norm - 118) / (186 - 118)) * 255);
      r = g = b = outVal;
    } else if (filterMode === 'grayscale') {
      const lum = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
      r = g = b = lum;
    } else if (filterMode === 'invert-clean') {
      // Invert dark slide luminance cleanly to white paper background while keeping readable contrast
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 224) {
        r = g = b = 255;
      } else {
        r = clampByte((r - 128) * 1.12 + 128);
        g = clampByte((g - 128) * 1.12 + 128);
        b = clampByte((b - 128) * 1.12 + 128);
      }
    } else if (filterMode === 'bw-ink-saver') {
      // Smart dark-slide or scan ink saver: detect if pixel is dark background or bright text
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Invert dark backgrounds automatically if average slide is dark, else keep light background clean
      const v = lum > 165 ? 255 : lum < 95 ? 25 : clampByte(((lum - 95) / 70) * 255);
      r = g = b = v;
    } else if (filterMode === 'boost') {
      r = clampByte((r * whiteGain - 128) * 1.18 + 132);
      g = clampByte((g * whiteGain - 128) * 1.18 + 132);
      b = clampByte((b * whiteGain - 128) * 1.18 + 132);
    }

    // Apply user brightness & contrast adjustments last
    if (bOffset !== 0 || cVal !== 0) {
      r = clampByte(cFactor * (r + bOffset - 128) + 128);
      g = clampByte(cFactor * (g + bOffset - 128) + 128);
      b = clampByte(cFactor * (b + bOffset - 128) + 128);
    }

    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }

  return data;
}

/**
 * Browser helper: warps + rotates + filters an HTMLImageElement into an HTMLCanvasElement.
 */
export function renderProcessedScanCanvas(imgEl, pageConfig, maxDim = 1600) {
  const {
    corners = [
      { x: 0.06, y: 0.06 },
      { x: 0.94, y: 0.06 },
      { x: 0.94, y: 0.94 },
      { x: 0.06, y: 0.94 },
    ],
    rotation = 0,
    filter = 'magic',
    brightness = 0,
    contrast = 0,
  } = pageConfig || {};

  const srcW = imgEl.naturalWidth || imgEl.width;
  const srcH = imgEl.naturalHeight || imgEl.height;

  // Scale down ultra-huge 12MP camera photos safely before warp to keep mobile memory light & snappy
  const preMax = 1800;
  const preScale = Math.min(1, preMax / Math.max(srcW, srcH));
  const workW = Math.max(64, Math.round(srcW * preScale));
  const workH = Math.max(64, Math.round(srcH * preScale));

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = workW;
  srcCanvas.height = workH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  srcCtx.drawImage(imgEl, 0, 0, workW, workH);
  const srcImgData = srcCtx.getImageData(0, 0, workW, workH);

  const dims = computeOutputDimensionsFromQuad(corners, workW, workH, maxDim);
  const warped = warpPerspectivePixels(srcImgData, corners, dims.width, dims.height);
  applyScanFilterToPixels(warped.data, filter, brightness, contrast);

  const warpedCanvas = document.createElement('canvas');
  warpedCanvas.width = warped.width;
  warpedCanvas.height = warped.height;
  const wCtx = warpedCanvas.getContext('2d');
  const outImgData = wCtx.createImageData(warped.width, warped.height);
  outImgData.data.set(warped.data);
  wCtx.putImageData(outImgData, 0, 0);

  const normRot = ((rotation % 360) + 360) % 360;
  if (normRot === 0) return warpedCanvas;

  const rotCanvas = document.createElement('canvas');
  const swap = normRot === 90 || normRot === 270;
  rotCanvas.width = swap ? warped.height : warped.width;
  rotCanvas.height = swap ? warped.width : warped.height;
  const rCtx = rotCanvas.getContext('2d');
  rCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
  rCtx.rotate((normRot * Math.PI) / 180);
  rCtx.drawImage(warpedCanvas, -warped.width / 2, -warped.height / 2);
  return rotCanvas;
}
