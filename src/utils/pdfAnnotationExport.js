import { PDFDocument, rgb, degrees, LineCapStyle, BlendMode } from 'pdf-lib';
import {
  clamp01,
  hexToRgbNormalized,
  sampleSmoothStrokePoints,
  resolveAnnotationHex,
  resolveFontCss,
  BUILTIN_STAMPS,
  isLinearShapeKind,
  normalizeCropInsets,
  normalizeAnnotationCoordinates,
} from './annotationEngine.js';
import { waitForDocumentFontsReady } from './fontVaultEngine.js';

/**
 * Converts a normalized visual top-left point (nx, ny in [0..1]) into PDF user-space (x, y)
 * while respecting page /Rotate (0, 90, 180, 270).
 */
export function normToPdfPoint(nx, ny, pageWidth, pageHeight, rotationDeg = 0) {
  const u = clamp01(nx);
  const v = clamp01(ny);
  const rot = (((Number(rotationDeg) || 0) % 360) + 360) % 360;

  switch (rot) {
    case 90:
      return {
        x: (1 - v) * pageWidth,
        y: (1 - u) * pageHeight,
      };
    case 180:
      return {
        x: (1 - u) * pageWidth,
        y: v * pageHeight,
      };
    case 270:
      return {
        x: v * pageWidth,
        y: u * pageHeight,
      };
    default:
      return {
        x: u * pageWidth,
        y: (1 - v) * pageHeight,
      };
  }
}

function dataUrlToUint8Array(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const b64 = dataUrl.slice(commaIdx + 1);
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function isJpegDataUrl(dataUrl) {
  return typeof dataUrl === 'string' && /^data:image\/jpe?g/i.test(dataUrl);
}

function isPngDataUrl(dataUrl) {
  return typeof dataUrl === 'string' && /^data:image\/png/i.test(dataUrl);
}

/**
 * Draws an embedded image centered at (rx + rw/2, ry + rh/2) with visual clockwise rotationDeg.
 */
function drawImageCenteredRotated(page, embeddedImg, rx, ry, rw, rh, rotationDeg = 0, opacity = 1) {
  const cleanRot = (((Number(rotationDeg) || 0) % 360) + 360) % 360;
  const alpha = Math.max(0.05, Math.min(1, Number(opacity) || 1));

  if (cleanRot === 0) {
    page.drawImage(embeddedImg, {
      x: rx,
      y: ry,
      width: rw,
      height: rh,
      opacity: alpha,
    });
    return;
  }

  const cx = rx + rw / 2;
  const cy = ry + rh / 2;
  const thetaDeg = -cleanRot;
  const thetaRad = (thetaDeg * Math.PI) / 180;
  const cos = Math.cos(thetaRad);
  const sin = Math.sin(thetaRad);
  const x = cx + (-rw / 2) * cos - (-rh / 2) * sin;
  const y = cy + (-rw / 2) * sin + (-rh / 2) * cos;

  page.drawImage(embeddedImg, {
    x,
    y,
    width: rw,
    height: rh,
    rotate: degrees(thetaDeg),
    opacity: alpha,
  });
}

function resolveBoxRectInPdf(ann, pageW, pageH, rot) {
  const pTL = normToPdfPoint(ann.x ?? 0.1, ann.y ?? 0.1, pageW, pageH, rot);
  const pBR = normToPdfPoint(
    (ann.x ?? 0.1) + (ann.width ?? 0.2),
    (ann.y ?? 0.1) + (ann.height ?? 0.1),
    pageW,
    pageH,
    rot
  );
  return {
    rx: Math.min(pTL.x, pBR.x),
    ry: Math.min(pTL.y, pBR.y),
    rw: Math.max(8, Math.abs(pBR.x - pTL.x)),
    rh: Math.max(6, Math.abs(pBR.y - pTL.y)),
  };
}

function wrapCanvasTextLines(ctx, rawText, maxWidth) {
  const paragraphs = String(rawText || '').split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (ctx.measureText(candidate).width > maxWidth && current) {
        lines.push(current);
        current = w;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

/**
 * Browser-side 300-DPI (3x) Rich Text box rasterizer with full Arabic RTL shaping,
 * custom web font, Bold/Italic/Underline, alignment, background fill, and border.
 */
function renderRichTextPng300Dpi(ann, rwPt, rhPt, customFonts = []) {
  if (typeof document === 'undefined') return null;
  try {
    const scale = 3; // 300-DPI equivalent crispness
    const wPx = Math.max(24, Math.round(rwPt * 1.333));
    const hPx = Math.max(20, Math.round(rhPt * 1.333));
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(3600, wPx * scale);
    canvas.height = Math.min(3600, hPx * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(canvas.width / wPx, canvas.height / hPx);

    const opacity = Math.max(0.1, Math.min(1, Number(ann.opacity) ?? 1));
    ctx.globalAlpha = opacity;

    const radius = 8;
    const bgColor = ann.backgroundColor && ann.backgroundColor !== 'transparent'
      ? ann.backgroundColor
      : null;

    if (bgColor) {
      ctx.fillStyle = bgColor;
      ctx.beginPath();
      ctx.roundRect(1, 1, wPx - 2, hPx - 2, radius);
      ctx.fill();
    }

    if (ann.borderEnabled) {
      ctx.strokeStyle = ann.borderColor || ann.color || '#E52521';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(1, 1, wPx - 2, hPx - 2, radius);
      ctx.stroke();
    }

    const text = String(ann.text || '');
    if (text.trim()) {
      const paddingX = 10;
      const paddingY = 8;
      // Scale font size proportionally from normalized fontSize (based on 800px ref width)
      const baseFontPx = Math.max(8, Math.min(96, Number(ann.fontSize) || 18));
      const scaledFontPx = Math.max(8, baseFontPx * ((wPx / Math.max(0.05, ann.width || 0.3)) / 800));
      const fontStyle = ann.italic ? 'italic' : 'normal';
      const fontWeight = ann.bold ? '700' : '500';
      const fontFamily = resolveFontCss(ann.fontFamily, customFonts);
      ctx.font = `${fontStyle} ${fontWeight} ${scaledFontPx}px ${fontFamily}`;
      ctx.fillStyle = resolveAnnotationHex(ann.color, '#111827');
      ctx.textBaseline = 'top';

      const isRtlText = /[\u0600-\u06FF]/.test(text);
      ctx.direction = isRtlText ? 'rtl' : 'ltr';

      const align = ann.align || (isRtlText ? 'right' : 'left');
      ctx.textAlign = align;

      const maxTextW = Math.max(12, wPx - paddingX * 2);
      const lines = wrapCanvasTextLines(ctx, text, maxTextW);
      const lineHeight = scaledFontPx * 1.32;

      const drawX =
        align === 'center'
          ? wPx / 2
          : align === 'right'
            ? wPx - paddingX
            : paddingX;

      lines.forEach((line, idx) => {
        const y = paddingY + idx * lineHeight;
        if (y + scaledFontPx * 0.4 > hPx) return;
        ctx.fillText(line, drawX, y, maxTextW);

        if (ann.underline && line.trim()) {
          const metrics = ctx.measureText(line);
          const lineW = Math.min(maxTextW, metrics.width);
          const ulY = y + scaledFontPx * 1.08;
          let ulStart = drawX;
          if (align === 'center') ulStart = drawX - lineW / 2;
          else if (align === 'right') ulStart = drawX - lineW;
          ctx.strokeStyle = resolveAnnotationHex(ann.color, '#111827');
          ctx.lineWidth = Math.max(1, scaledFontPx * 0.07);
          ctx.beginPath();
          ctx.moveTo(ulStart, ulY);
          ctx.lineTo(ulStart + lineW, ulY);
          ctx.stroke();
        }
      });
    }

    return dataUrlToUint8Array(canvas.toDataURL('image/png'));
  } catch {
    return null;
  }
}

/**
 * Browser-side 300-DPI (3x) rasterizer for built-in bilingual stamps (معتمد / APPROVED, etc.).
 */
function renderBuiltinStampPng300Dpi(ann, rwPt, rhPt) {
  if (typeof document === 'undefined') return null;
  try {
    const preset =
      BUILTIN_STAMPS.find((s) => s.id === ann.stampPresetId) || BUILTIN_STAMPS[0];
    const color = ann.color || preset.color || '#E52521';
    const labelAr = ann.labelAr || preset.labelAr;
    const labelEn = ann.labelEn || preset.labelEn;

    const scale = 3;
    const wPx = Math.max(96, Math.round(rwPt * 1.333));
    const hPx = Math.max(44, Math.round(rhPt * 1.333));
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(2400, wPx * scale);
    canvas.height = Math.min(2400, hPx * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(canvas.width / wPx, canvas.height / hPx);

    const alpha = Math.max(0.1, Math.min(1, Number(ann.opacity) ?? 0.9));
    ctx.globalAlpha = alpha;

    // Outer double border stamp look
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.5, hPx * 0.065);
    ctx.beginPath();
    ctx.roundRect(3, 3, wPx - 6, hPx - 6, 10);
    ctx.stroke();

    ctx.lineWidth = Math.max(1.2, hPx * 0.025);
    ctx.beginPath();
    ctx.roundRect(8, 8, wPx - 16, hPx - 16, 6);
    ctx.stroke();

    // Subtle translucent wash
    const c = hexToRgbNormalized(color);
    ctx.fillStyle = `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, 0.08)`;
    ctx.beginPath();
    ctx.roundRect(8, 8, wPx - 16, hPx - 16, 6);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const arFontSize = Math.max(12, Math.min(34, hPx * 0.34));
    ctx.direction = 'rtl';
    ctx.font = `800 ${arFontSize}px "Cairo", "Tajawal", sans-serif`;
    ctx.fillText(labelAr, wPx / 2, hPx * 0.38, wPx - 24);

    const enFontSize = Math.max(9, Math.min(20, hPx * 0.21));
    ctx.direction = 'ltr';
    ctx.font = `800 ${enFontSize}px "Inter", system-ui, sans-serif`;
    ctx.fillText(labelEn, wPx / 2, hPx * 0.72, wPx - 24);

    return dataUrlToUint8Array(canvas.toDataURL('image/png'));
  } catch {
    return null;
  }
}

/**
 * Browser-side 300-DPI (3x) rasterizer for Callout Box (box + pointer arrow + Arabic/English text)
 * or complex rounded/rotated vector shapes.
 */
function renderCalloutOrShapePng300Dpi(ann, pageW, pageH, customFonts = []) {
  if (typeof document === 'undefined') return null;
  try {
    const scale = 3;
    const padNorm = 0.02;
    const x = ann.x ?? 0.1;
    const y = ann.y ?? 0.1;
    const w = ann.width ?? 0.25;
    const h = ann.height ?? 0.14;
    const ptrX = ann.pointerX ?? x + w * 0.25;
    const ptrY = ann.pointerY ?? y + h + 0.08;

    const minX = Math.max(0, Math.min(x, ptrX) - padNorm);
    const minY = Math.max(0, Math.min(y, ptrY) - padNorm);
    const maxX = Math.min(1, Math.max(x + w, ptrX) + padNorm);
    const maxY = Math.min(1, Math.max(y + h, ptrY) + padNorm);
    const bboxW = Math.max(0.04, maxX - minX);
    const bboxH = Math.max(0.04, maxY - minY);

    const wPx = Math.max(32, Math.round(bboxW * pageW * 1.333));
    const hPx = Math.max(32, Math.round(bboxH * pageH * 1.333));
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(3600, wPx * scale);
    canvas.height = Math.min(3600, hPx * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(canvas.width / wPx, canvas.height / hPx);

    const toLocalX = (nx) => ((nx - minX) / bboxW) * wPx;
    const toLocalY = (ny) => ((ny - minY) / bboxH) * hPx;

    const bx = toLocalX(x);
    const by = toLocalY(y);
    const bw = (w / bboxW) * wPx;
    const bh = (h / bboxH) * hPx;
    const px = toLocalX(ptrX);
    const py = toLocalY(ptrY);

    const alpha = Math.max(0.1, Math.min(1, Number(ann.opacity) ?? 1));
    ctx.globalAlpha = alpha;

    const strokeColor = resolveAnnotationHex(ann.strokeColor || ann.color, '#E52521');
    const fillColor =
      ann.fillColor && ann.fillColor !== 'transparent' ? ann.fillColor : null;
    const strokePx = Math.max(1.2, (Number(ann.strokeWidth) || 2.5) * 1.15);
    const dashStyle = ann.strokeStyle || 'solid';

    if (dashStyle === 'dashed') ctx.setLineDash([strokePx * 3.2, strokePx * 2.2]);
    else if (dashStyle === 'dotted') ctx.setLineDash([strokePx * 0.8, strokePx * 2.2]);

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokePx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Pointer line from box edge nearest to pointer tip
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    const anchorX = Math.max(bx + 12, Math.min(bx + bw - 12, px));
    const anchorY = py < by ? by : py > by + bh ? by + bh : cy;

    ctx.beginPath();
    ctx.moveTo(anchorX, anchorY);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Arrowhead at pointer tip
    const angle = Math.atan2(py - anchorY, px - anchorX);
    const headLen = Math.max(9, strokePx * 3.6);
    ctx.setLineDash([]);
    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - headLen * Math.cos(angle - Math.PI / 6), py - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(px - headLen * Math.cos(angle + Math.PI / 6), py - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    // Callout Box
    const cr = Math.max(0, Math.min(24, Number(ann.cornerRadius) ?? 10));
    if (dashStyle === 'dashed') ctx.setLineDash([strokePx * 3.2, strokePx * 2.2]);
    else if (dashStyle === 'dotted') ctx.setLineDash([strokePx * 0.8, strokePx * 2.2]);

    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, cr);
    if (fillColor) {
      ctx.fillStyle = fillColor;
      ctx.fill();
    } else {
      ctx.fillStyle = '#FFFDF5';
      ctx.fill();
    }
    ctx.stroke();

    // Callout Text (Arabic RTL & English LTR)
    const text = String(ann.text || '').trim();
    if (text) {
      ctx.setLineDash([]);
      const pad = 10;
      const baseFontPx = Math.max(10, Math.min(48, Number(ann.fontSize) || 14));
      const fontFamily = resolveFontCss(ann.fontFamily || 'Cairo', customFonts);
      ctx.font = `600 ${baseFontPx}px ${fontFamily}`;
      ctx.fillStyle = resolveAnnotationHex(ann.textColor, '#18181B');
      ctx.textBaseline = 'top';
      const isRtlText = /[\u0600-\u06FF]/.test(text);
      ctx.direction = isRtlText ? 'rtl' : 'ltr';
      const align = ann.align || (isRtlText ? 'right' : 'left');
      ctx.textAlign = align;

      const maxTW = Math.max(16, bw - pad * 2);
      const lines = wrapCanvasTextLines(ctx, text, maxTW);
      const lh = baseFontPx * 1.3;
      const tx = align === 'center' ? bx + bw / 2 : align === 'right' ? bx + bw - pad : bx + pad;
      lines.forEach((line, idx) => {
        const ty = by + pad + idx * lh;
        if (ty + baseFontPx * 0.4 <= by + bh) {
          ctx.fillText(line, tx, ty, maxTW);
        }
      });
    }

    return {
      bytes: dataUrlToUint8Array(canvas.toDataURL('image/png')),
      minX,
      minY,
      bboxW,
      bboxH,
    };
  } catch {
    return null;
  }
}

/**
 * Browser-side helper to convert WEBP or other image dataUrls into PNG bytes for pdf-lib.
 */
async function convertDataUrlToPngBytesBrowser(dataUrl) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || 512;
        canvas.height = img.naturalHeight || 512;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0);
        resolve(dataUrlToUint8Array(canvas.toDataURL('image/png')));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Browser-side Arabic & English Sticky Note callout rasterizer.
 */
function renderStickyNoteCalloutPng(note) {
  if (typeof document === 'undefined') return null;
  const text = String(note?.text || '').trim();
  if (!text) return null;

  try {
    const dpr = 3;
    const cardW = 220;
    const padding = 12;
    const lineH = 18;
    const font = '600 13px "Cairo", "Inter", system-ui, sans-serif';

    const measureCanvas = document.createElement('canvas');
    const mCtx = measureCanvas.getContext('2d');
    if (!mCtx) return null;
    mCtx.font = font;

    const maxTextW = cardW - padding * 2;
    const lines = wrapCanvasTextLines(mCtx, text, maxTextW).slice(0, 6);
    const cardH = Math.max(44, padding * 2 + lines.length * lineH + 6);

    const canvas = document.createElement('canvas');
    canvas.width = cardW * dpr;
    canvas.height = cardH * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.scale(dpr, dpr);

    const accent = resolveAnnotationHex(note.color, '#FACC15');
    const isRtlText = /[\u0600-\u06FF]/.test(text);

    ctx.fillStyle = '#FFFDF5';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(1, 1, cardW - 2, cardH - 2, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.fillRect(isRtlText ? cardW - 7 : 3, 8, 4, cardH - 16);

    ctx.font = font;
    ctx.fillStyle = '#18181B';
    ctx.direction = isRtlText ? 'rtl' : 'ltr';
    ctx.textAlign = isRtlText ? 'right' : 'left';
    ctx.textBaseline = 'top';

    const tx = isRtlText ? cardW - padding - 4 : padding + 4;
    lines.forEach((line, idx) => {
      ctx.fillText(line, tx, padding + idx * lineH, maxTextW - 6);
    });

    const dataUrl = canvas.toDataURL('image/png');
    return {
      bytes: dataUrlToUint8Array(dataUrl),
      widthPt: cardW * 0.68,
      heightPt: cardH * 0.68,
    };
  } catch {
    return null;
  }
}

function drawVectorArrowheadPdf(page, tipX, tipY, fromX, fromY, headLen, color, opacity) {
  const angle = Math.atan2(tipY - fromY, tipX - fromX);
  const p1x = tipX - headLen * Math.cos(angle - Math.PI / 6);
  const p1y = tipY - headLen * Math.sin(angle - Math.PI / 6);
  const p2x = tipX - headLen * Math.cos(angle + Math.PI / 6);
  const p2y = tipY - headLen * Math.sin(angle + Math.PI / 6);
  const { height: pageH } = page.getSize();

  const toSvgY = (py) => Number((pageH - py).toFixed(2));
  const path = `M ${tipX.toFixed(2)} ${toSvgY(tipY)} L ${p1x.toFixed(2)} ${toSvgY(p1y)} L ${p2x.toFixed(2)} ${toSvgY(p2y)} Z`;
  page.drawSvgPath(path, {
    x: 0,
    y: pageH,
    color,
    opacity,
  });
}

function getPdfDashArray(strokeStyle, thickness) {
  if (strokeStyle === 'dashed') return [Math.max(4, thickness * 3.2), Math.max(3, thickness * 2.2)];
  if (strokeStyle === 'dotted') return [Math.max(1, thickness * 0.9), Math.max(3, thickness * 2.4)];
  return undefined;
}

/**
 * Permanently embeds all V2.7/V2.9 annotations (markups, smooth vector ink/marker strokes,
 * rich Arabic/English text boxes, precision vector shapes & callouts, images & stamps,
 * transparent PNG signatures, and sticky notes) into a standard PDF using pdf-lib,
 * respecting per-page zIndex layering.
 */
export async function exportAnnotatedPdf(sourceBytes, annotations = [], options = {}) {
  const customFonts = Array.isArray(options?.customFonts) ? options.customFonts : [];
  await waitForDocumentFontsReady();
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const byPage = new Map();

  for (let idx = 0; idx < (annotations || []).length; idx += 1) {
    const rawAnn = annotations[idx];
    if (!rawAnn || !rawAnn.pageNumber) continue;
    if (rawAnn.visible === false) continue;
    const ann = normalizeAnnotationCoordinates(rawAnn, { fallbackZIndex: idx });
    const p = Number(ann.pageNumber);
    if (!byPage.has(p)) byPage.set(p, []);
    byPage.get(p).push({ ann, order: idx });
  }

  const embeddedImageCache = new Map();

  /**
   * Crops a dataUrl image on an offscreen canvas using normalized crop insets
   * `{ top, right, bottom, left }` so the exported PDF strictly matches the live cropped view.
   */
  async function cropDataUrlImageBrowser(dataUrl, crop) {
    const c = normalizeCropInsets(crop);
    if (c.top === 0 && c.right === 0 && c.bottom === 0 && c.left === 0) {
      return null;
    }
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      return null;
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const nw = img.naturalWidth || 0;
          const nh = img.naturalHeight || 0;
          if (nw <= 0 || nh <= 0) return resolve(null);
          const sx = Math.round(c.left * nw);
          const sy = Math.round(c.top * nh);
          const sw = Math.max(2, Math.round((1 - c.left - c.right) * nw));
          const sh = Math.max(2, Math.round((1 - c.top - c.bottom) * nh));
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(3600, sw);
          canvas.height = Math.min(3600, sh);
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const pngBytes = dataUrlToUint8Array(canvas.toDataURL('image/png'));
          canvas.width = 0;
          canvas.height = 0;
          resolve(pngBytes);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  async function embedDataUrlImage(dataUrl, crop = null) {
    if (!dataUrl) return null;
    const c = normalizeCropInsets(crop);
    const hasCrop = c.top > 0 || c.right > 0 || c.bottom > 0 || c.left > 0;
    const cacheKey = hasCrop
      ? `${dataUrl}::crop:${c.top},${c.right},${c.bottom},${c.left}`
      : dataUrl;
    if (embeddedImageCache.has(cacheKey)) return embeddedImageCache.get(cacheKey);
    let embedded = null;
    if (hasCrop) {
      const croppedPngBytes = await cropDataUrlImageBrowser(dataUrl, c);
      if (croppedPngBytes) {
        embedded = await pdfDoc.embedPng(croppedPngBytes);
      }
    }
    if (!embedded) {
      if (isPngDataUrl(dataUrl)) {
        const bytes = dataUrlToUint8Array(dataUrl);
        if (bytes) embedded = await pdfDoc.embedPng(bytes);
      } else if (isJpegDataUrl(dataUrl)) {
        const bytes = dataUrlToUint8Array(dataUrl);
        if (bytes) embedded = await pdfDoc.embedJpg(bytes);
      } else {
        const pngBytes = await convertDataUrlToPngBytesBrowser(dataUrl);
        if (pngBytes) embedded = await pdfDoc.embedPng(pngBytes);
      }
    }
    if (embedded) embeddedImageCache.set(cacheKey, embedded);
    return embedded;
  }

  for (let i = 0; i < pages.length; i += 1) {
    const pageNumber = i + 1;
    const rawItems = byPage.get(pageNumber);
    if (!rawItems || rawItems.length === 0) continue;

    // Sort strictly by zIndex (falling back to insertion order)
    const sorted = [...rawItems]
      .sort((a, b) => {
        const za = typeof a.ann.zIndex === 'number' ? a.ann.zIndex : a.order;
        const zb = typeof b.ann.zIndex === 'number' ? b.ann.zIndex : b.order;
        return za - zb || a.order - b.order;
      })
      .map((item) => item.ann);

    const page = pages[i];
    const { width: pageW, height: pageH } = page.getSize();
    const rot = page.getRotation()?.angle || 0;
    const visualWidth = rot === 90 || rot === 270 ? pageH : pageW;

    for (const ann of sorted) {
      // 1. Markups (Highlights, Underlines, Strikethroughs)
      if (ann.type === 'markup' && Array.isArray(ann.rects)) {
        const c = hexToRgbNormalized(ann.color || '#FACC15');
        const color = rgb(c.r, c.g, c.b);
        const style = ann.style || 'highlight';
        const opacity = Math.max(0.12, Math.min(0.95, Number(ann.opacity) || 0.36));

        for (const rect of ann.rects) {
          const pTL = normToPdfPoint(rect.x, rect.y, pageW, pageH, rot);
          const pBR = normToPdfPoint(
            rect.x + rect.width,
            rect.y + rect.height,
            pageW,
            pageH,
            rot
          );
          const rx = Math.min(pTL.x, pBR.x);
          const ry = Math.min(pTL.y, pBR.y);
          const rw = Math.max(1, Math.abs(pBR.x - pTL.x));
          const rh = Math.max(1, Math.abs(pBR.y - pTL.y));

          if (style === 'highlight') {
            page.drawRectangle({
              x: rx,
              y: ry,
              width: rw,
              height: rh,
              color,
              opacity,
              blendMode: BlendMode.Multiply,
            });
          } else if (style === 'underline') {
            const lineY = normToPdfPoint(rect.x, rect.y + rect.height, pageW, pageH, rot);
            const lineEnd = normToPdfPoint(
              rect.x + rect.width,
              rect.y + rect.height,
              pageW,
              pageH,
              rot
            );
            page.drawLine({
              start: lineY,
              end: lineEnd,
              thickness: Math.max(1.2, rh * 0.14),
              color,
              opacity: Math.min(1, opacity + 0.45),
              lineCap: LineCapStyle.Round,
            });
          } else if (style === 'strikethrough') {
            const midNy = rect.y + rect.height * 0.52;
            const sPt = normToPdfPoint(rect.x, midNy, pageW, pageH, rot);
            const ePt = normToPdfPoint(rect.x + rect.width, midNy, pageW, pageH, rot);
            page.drawLine({
              start: sPt,
              end: ePt,
              thickness: Math.max(1.2, rh * 0.13),
              color,
              opacity: Math.min(1, opacity + 0.45),
              lineCap: LineCapStyle.Round,
            });
          }
        }
        continue;
      }

      // 2. Smooth Freehand Ink & Marker Strokes (with optional stylus pressure modulation)
      if (ann.type === 'stroke' && Array.isArray(ann.points) && ann.points.length > 0) {
        const c = hexToRgbNormalized(ann.color || '#E11D48');
        const color = rgb(c.r, c.g, c.b);
        const isMarker = ann.mode === 'marker';
        const opacity = Math.max(
          0.1,
          Math.min(1, Number(ann.opacity) || (isMarker ? 0.35 : 0.95))
        );
        const baseThickness = Math.max(0.8, (Number(ann.widthNorm) || 0.004) * visualWidth);
        const pressureVals = ann.points
          .map((pt) => Number(pt?.p))
          .filter((v) => Number.isFinite(v) && v > 0);
        const avgPressure =
          pressureVals.length > 0
            ? pressureVals.reduce((s, v) => s + v, 0) / pressureVals.length
            : 0.5;
        const pressureFactor =
          pressureVals.length > 0 ? Math.max(0.55, Math.min(1.6, 0.55 + avgPressure * 0.9)) : 1;
        const thickness = baseThickness * pressureFactor;
        const sampled = sampleSmoothStrokePoints(ann.points, 3);

        if (sampled.length === 1) {
          const pt = normToPdfPoint(sampled[0].x, sampled[0].y, pageW, pageH, rot);
          page.drawCircle({
            x: pt.x,
            y: pt.y,
            size: thickness / 2,
            color,
            opacity,
            blendMode: isMarker ? BlendMode.Multiply : BlendMode.Normal,
          });
        } else {
          const svgPts = sampled.map((sp) => {
            const pdfPt = normToPdfPoint(sp.x, sp.y, pageW, pageH, rot);
            return {
              x: Number(pdfPt.x.toFixed(2)),
              y: Number((pageH - pdfPt.y).toFixed(2)),
            };
          });
          let svgPath = `M ${svgPts[0].x} ${svgPts[0].y}`;
          for (let s = 1; s < svgPts.length; s += 1) {
            svgPath += ` L ${svgPts[s].x} ${svgPts[s].y}`;
          }
          page.drawSvgPath(svgPath, {
            x: 0,
            y: pageH,
            borderColor: color,
            borderWidth: thickness,
            borderOpacity: opacity,
            borderLineCap: LineCapStyle.Round,
          });
        }
        continue;
      }

      // 3. V2.9 Rich Text Boxes (300-DPI Arabic-safe transparent PNG in browser + vector fallback in Node)
      if (ann.type === 'text') {
        const { rx, ry, rw, rh } = resolveBoxRectInPdf(ann, pageW, pageH, rot);
        const pngBytes = renderRichTextPng300Dpi(ann, rw, rh, customFonts);
        if (pngBytes) {
          try {
            const img = await pdfDoc.embedPng(pngBytes);
            drawImageCenteredRotated(page, img, rx, ry, rw, rh, ann.rotation || 0, 1);
            continue;
          } catch {
            // Fall through to vector fallback
          }
        }
        // Headless/Node fallback so exported PDF always carries valid geometry
        const c = hexToRgbNormalized(ann.color || '#111827');
        const alpha = Math.max(0.1, Math.min(1, Number(ann.opacity) ?? 1));
        if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
          const bg = hexToRgbNormalized(ann.backgroundColor);
          page.drawRectangle({
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            color: rgb(bg.r, bg.g, bg.b),
            opacity: alpha,
          });
        }
        if (ann.borderEnabled) {
          page.drawRectangle({
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            borderColor: rgb(c.r, c.g, c.b),
            borderWidth: 1.2,
            borderOpacity: alpha,
          });
        } else {
          page.drawLine({
            start: { x: rx + 4, y: ry + rh / 2 },
            end: { x: rx + Math.max(12, rw - 4), y: ry + rh / 2 },
            thickness: 1.5,
            color: rgb(c.r, c.g, c.b),
            opacity: alpha,
          });
        }
        continue;
      }

      // 4. V2.9 Precision Vector Shapes & Callouts
      if (ann.type === 'shape') {
        const kind = ann.shapeKind || 'rect';
        const strokeHex = resolveAnnotationHex(ann.strokeColor || ann.color, '#E52521');
        const sc = hexToRgbNormalized(strokeHex);
        const strokeRgb = rgb(sc.r, sc.g, sc.b);
        const hasFill = Boolean(ann.fillColor && ann.fillColor !== 'transparent');
        const fc = hasFill ? hexToRgbNormalized(ann.fillColor) : null;
        const fillRgb = fc ? rgb(fc.r, fc.g, fc.b) : undefined;
        const opacity = Math.max(0.1, Math.min(1, Number(ann.opacity) ?? 1));
        const thickness = Math.max(0.8, (Number(ann.strokeWidth) || 2.5) * 0.85);
        const dashArray = getPdfDashArray(ann.strokeStyle, thickness);

        if (kind === 'callout') {
          const raster = renderCalloutOrShapePng300Dpi(ann, pageW, pageH, customFonts);
          if (raster?.bytes) {
            try {
              const img = await pdfDoc.embedPng(raster.bytes);
              const box = resolveBoxRectInPdf(
                { x: raster.minX, y: raster.minY, width: raster.bboxW, height: raster.bboxH },
                pageW,
                pageH,
                rot
              );
              drawImageCenteredRotated(page, img, box.rx, box.ry, box.rw, box.rh, 0, 1);
              continue;
            } catch {
              // Fallback to vector callout
            }
          }
          const { rx, ry, rw, rh } = resolveBoxRectInPdf(ann, pageW, pageH, rot);
          page.drawRectangle({
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            color: fillRgb || rgb(1, 0.99, 0.96),
            opacity,
            borderColor: strokeRgb,
            borderWidth: thickness,
            borderOpacity: opacity,
            borderDashArray: dashArray,
          });
          const tipPt = normToPdfPoint(
            ann.pointerX ?? (ann.x ?? 0.1) + (ann.width ?? 0.25) * 0.25,
            ann.pointerY ?? (ann.y ?? 0.1) + (ann.height ?? 0.14) + 0.08,
            pageW,
            pageH,
            rot
          );
          const anchorPt = {
            x: Math.max(rx + 8, Math.min(rx + rw - 8, tipPt.x)),
            y: tipPt.y < ry ? ry : tipPt.y > ry + rh ? ry + rh : ry + rh / 2,
          };
          page.drawLine({
            start: anchorPt,
            end: tipPt,
            thickness,
            color: strokeRgb,
            opacity,
            dashArray,
            lineCap: LineCapStyle.Round,
          });
          drawVectorArrowheadPdf(
            page,
            tipPt.x,
            tipPt.y,
            anchorPt.x,
            anchorPt.y,
            Math.max(8, thickness * 3.8),
            strokeRgb,
            opacity
          );
          continue;
        }

        if (isLinearShapeKind(kind)) {
          const p1 = normToPdfPoint(ann.x1 ?? 0.2, ann.y1 ?? 0.2, pageW, pageH, rot);
          const p2 = normToPdfPoint(ann.x2 ?? 0.5, ann.y2 ?? 0.3, pageW, pageH, rot);
          page.drawLine({
            start: p1,
            end: p2,
            thickness,
            color: strokeRgb,
            opacity,
            dashArray,
            lineCap: LineCapStyle.Round,
          });
          const headLen = Math.max(8, thickness * 3.8);
          if (kind === 'arrow' || kind === 'double-arrow') {
            drawVectorArrowheadPdf(page, p2.x, p2.y, p1.x, p1.y, headLen, strokeRgb, opacity);
          }
          if (kind === 'double-arrow') {
            drawVectorArrowheadPdf(page, p1.x, p1.y, p2.x, p2.y, headLen, strokeRgb, opacity);
          }
          continue;
        }

        const { rx, ry, rw, rh } = resolveBoxRectInPdf(ann, pageW, pageH, rot);
        const rotDeg = (((Number(ann.rotation) || 0) % 360) + 360) % 360;
        const cx = rx + rw / 2;
        const cy = ry + rh / 2;

        if (kind === 'rect') {
          const thetaDeg = -rotDeg;
          const thetaRad = (thetaDeg * Math.PI) / 180;
          const cos = Math.cos(thetaRad);
          const sin = Math.sin(thetaRad);
          const bx = rotDeg === 0 ? rx : cx + (-rw / 2) * cos - (-rh / 2) * sin;
          const by = rotDeg === 0 ? ry : cy + (-rw / 2) * sin + (-rh / 2) * cos;
          page.drawRectangle({
            x: bx,
            y: by,
            width: rw,
            height: rh,
            rotate: rotDeg === 0 ? undefined : degrees(thetaDeg),
            color: fillRgb,
            opacity: fillRgb ? opacity : undefined,
            borderColor: strokeRgb,
            borderWidth: thickness,
            borderOpacity: opacity,
            borderDashArray: dashArray,
          });
        } else if (kind === 'ellipse') {
          page.drawEllipse({
            x: cx,
            y: cy,
            xScale: rw / 2,
            yScale: rh / 2,
            color: fillRgb,
            opacity: fillRgb ? opacity : undefined,
            borderColor: strokeRgb,
            borderWidth: thickness,
            borderOpacity: opacity,
            borderDashArray: dashArray,
          });
        } else if (kind === 'triangle') {
          const rad = (-rotDeg * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const rotPt = (px, py) => {
            const dx = px - cx;
            const dy = py - cy;
            return {
              x: cx + dx * cos - dy * sin,
              y: cy + dx * sin + dy * cos,
            };
          };
          const tTop = rotPt(cx, ry + rh);
          const tBL = rotPt(rx, ry);
          const tBR = rotPt(rx + rw, ry);
          const toSvgY = (py) => Number((pageH - py).toFixed(2));
          const svgPath = `M ${tTop.x.toFixed(2)} ${toSvgY(tTop.y)} L ${tBR.x.toFixed(2)} ${toSvgY(tBR.y)} L ${tBL.x.toFixed(2)} ${toSvgY(tBL.y)} Z`;
          page.drawSvgPath(svgPath, {
            x: 0,
            y: pageH,
            color: fillRgb,
            opacity: fillRgb ? opacity : undefined,
            borderColor: strokeRgb,
            borderWidth: thickness,
            borderOpacity: opacity,
            borderDashArray: dashArray,
          });
        }
        continue;
      }

      // 5. V2.9 Images, Saved Stamps & Built-In Stamps (with live non-destructive crop export)
      if (ann.type === 'image' || ann.type === 'stamp') {
        const { rx, ry, rw, rh } = resolveBoxRectInPdf(ann, pageW, pageH, rot);
        const alpha = Math.max(0.1, Math.min(1, Number(ann.opacity) ?? 1));

        if (ann.dataUrl) {
          try {
            const embedded = await embedDataUrlImage(ann.dataUrl, ann.crop);
            if (embedded) {
              drawImageCenteredRotated(page, embedded, rx, ry, rw, rh, ann.rotation || 0, alpha);
              continue;
            }
          } catch {
            // Skip invalid image safely
          }
        }

        if (ann.type === 'stamp') {
          const pngBytes = renderBuiltinStampPng300Dpi(ann, rw, rh);
          if (pngBytes) {
            try {
              const img = await pdfDoc.embedPng(pngBytes);
              drawImageCenteredRotated(page, img, rx, ry, rw, rh, ann.rotation || 0, 1);
              continue;
            } catch {
              // Fall through to vector badge fallback
            }
          }
          // Node fallback for built-in stamp
          const preset =
            BUILTIN_STAMPS.find((s) => s.id === ann.stampPresetId) || BUILTIN_STAMPS[0];
          const sc = hexToRgbNormalized(ann.color || preset.color || '#E52521');
          page.drawRectangle({
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            borderColor: rgb(sc.r, sc.g, sc.b),
            borderWidth: 2,
            borderOpacity: alpha,
          });
        }
        continue;
      }

      // 6. Embedded Transparent PNG Signatures (supports V2.9 rotation & opacity)
      if (ann.type === 'signature' && ann.dataUrl) {
        try {
          const embedded = await embedDataUrlImage(ann.dataUrl);
          if (!embedded) continue;
          const { rx, ry, rw, rh } = resolveBoxRectInPdf(ann, pageW, pageH, rot);
          drawImageCenteredRotated(
            page,
            embedded,
            rx,
            ry,
            rw,
            rh,
            ann.rotation || 0,
            ann.opacity ?? 1
          );
        } catch {
          // Skip invalid signature safely
        }
        continue;
      }

      // 7. Sticky Notes (Arabic-safe rasterized callout badge + crisp pin indicator on top)
      if (ann.type === 'note') {
        const c = hexToRgbNormalized(ann.color || '#FACC15');
        const color = rgb(c.r, c.g, c.b);
        const pinPt = normToPdfPoint(ann.x ?? 0.5, ann.y ?? 0.5, pageW, pageH, rot);

        const callout = renderStickyNoteCalloutPng(ann);
        if (callout?.bytes) {
          try {
            const calloutImg = await pdfDoc.embedPng(callout.bytes);
            const cx = Math.max(
              8,
              Math.min(pageW - callout.widthPt - 8, pinPt.x - callout.widthPt / 2)
            );
            const cy = Math.max(
              8,
              Math.min(pageH - callout.heightPt - 8, pinPt.y - callout.heightPt - 12)
            );
            page.drawImage(calloutImg, {
              x: cx,
              y: cy,
              width: callout.widthPt,
              height: callout.heightPt,
            });
          } catch {
            // Pin remains embedded even if callout fails
          }
        }

        page.drawCircle({
          x: pinPt.x,
          y: pinPt.y,
          size: 8.5,
          color,
          borderColor: rgb(1, 1, 1),
          borderWidth: 1.5,
        });
      }
    }
  }

  return pdfDoc.save();
}

/**
 * V3.0 Selective Permanent Flatten:
 * Embeds ONLY the targeted annotation object(s) cleanly into the PDF page via pdf-lib
 * (at 300-DPI transparent overlay for Arabic/custom-font text/callouts and vector primitives
 * for shapes/strokes/markups) WITHOUT ever rasterizing the underlying PDF page text.
 */
export async function flattenAnnotationsIntoPdf(sourceBytes, targetAnnotations = [], options = {}) {
  if (!sourceBytes) throw new Error('Missing PDF source bytes for flatten.');
  const list = Array.isArray(targetAnnotations)
    ? targetAnnotations.filter((ann) => ann && ann.visible !== false)
    : [];
  if (list.length === 0) {
    return sourceBytes instanceof Uint8Array ? sourceBytes : new Uint8Array(sourceBytes);
  }
  return exportAnnotatedPdf(sourceBytes, list, options);
}
