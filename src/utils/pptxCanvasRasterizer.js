/**
 * Ahmed's Paper v4.1 — Unified 16:9 Slide-to-WebP Canvas Rasterizer & Direct 16:9 PDF Compiler
 *
 * - Renders each parsed PPTX slide model onto an off-screen 1600x900 HTML5 <canvas>
 *   (backgrounds, gradients, Arabic RTL & LTR formatted text, bullets, tables, shapes, images).
 * - Exports lightweight WebP Blob URLs (~80KB per slide) pre-decoded via `img.decode()` so the
 *   PPTX viewer shares the PDF reader's 30-page LRU cache, 4-page directional lookahead, and
 *   zero-flicker single-layer GPU focal zoom & 360° 2D pan pipeline.
 * - Compiles the crisp 1600x900 rasterized slides directly into a multi-page 16:9 PDF.
 */

import { PDFDocument } from 'pdf-lib';
import { sanitizePptxDisplayText } from './pptxParser.js';

export const PPTX_RASTER_WIDTH = 1600;
export const PPTX_RASTER_HEIGHT = 900;
export const PPTX_PREVIEW_WIDTH = 320;
export const PPTX_PREVIEW_HEIGHT = 180;

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;
const FONT_FAMILY_STACK = '"Cairo", "Tajawal", "Inter", system-ui, -apple-system, sans-serif';

let fontsReadyPromise = null;
function ensureFontsReady() {
  if (typeof document === 'undefined' || !document.fonts?.ready) return Promise.resolve();
  if (!fontsReadyPromise) {
    fontsReadyPromise = Promise.race([
      document.fonts.ready.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 600)),
    ]);
  }
  return fontsReadyPromise;
}

function isDarkHexColor(hex) {
  if (typeof hex !== 'string') return false;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

function loadImageSafe(src) {
  if (!src || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function parseCssLinearGradient(css) {
  if (typeof css !== 'string' || !css.includes('linear-gradient')) return null;
  const match = css.match(/linear-gradient\(([^)]+)\)/i);
  if (!match) return null;
  const parts = match[1].split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  let angleDeg = 180;
  let colorStartIdx = 0;
  const degMatch = parts[0].match(/^(-?\d+(?:\.\d+)?)deg$/i);
  if (degMatch) {
    angleDeg = Number(degMatch[1]);
    colorStartIdx = 1;
  }

  const stops = [];
  const rawStops = parts.slice(colorStartIdx);
  rawStops.forEach((raw, idx) => {
    const tokens = raw.split(/\s+/);
    const color = tokens[0];
    const pctMatch = tokens[1]?.match(/^(\d+(?:\.\d+)?)%$/);
    const offset = pctMatch
      ? Math.max(0, Math.min(1, Number(pctMatch[1]) / 100))
      : rawStops.length <= 1
        ? 0
        : idx / (rawStops.length - 1);
    if (color) stops.push({ color, offset });
  });

  if (stops.length < 2) return null;
  return { angleDeg, stops };
}

function fillGradientRect(ctx, css, x, y, w, h) {
  const parsed = parseCssLinearGradient(css);
  if (!parsed) return false;
  const rad = ((parsed.angleDeg - 90) * Math.PI) / 180;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const halfDiag = Math.hypot(w, h) / 2;
  const x0 = cx - Math.cos(rad) * halfDiag;
  const y0 = cy - Math.sin(rad) * halfDiag;
  const x1 = cx + Math.cos(rad) * halfDiag;
  const y1 = cy + Math.sin(rad) * halfDiag;
  try {
    const grad = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const s of parsed.stops) {
      grad.addColorStop(s.offset, s.color);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    return true;
  } catch {
    return false;
  }
}

function traceRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function buildFontString({ fontSizePx, bold = false, italic = false }) {
  const style = italic ? 'italic ' : '';
  const weight = bold ? '700 ' : '400 ';
  return `${style}${weight}${Math.max(8, Math.round(fontSizePx * 10) / 10)}px ${FONT_FAMILY_STACK}`;
}

function wrapParagraphLines(ctx, para, maxWidth, { defaultFontPx, isTitle, scaleFactor }) {
  const rawRuns = Array.isArray(para.runs) && para.runs.length > 0
    ? para.runs
    : [{ text: para.plainText || '' }];

  const safeMaxW = Math.max(24, maxWidth);
  const bulletPrefix = para.hasBullet ? `${para.bulletChar || '•'} ` : '';

  // Flatten runs into wrap-friendly word tokens carrying style metadata
  const tokens = [];
  let firstRunFontPx = defaultFontPx * scaleFactor;

  rawRuns.forEach((run, rIdx) => {
    const clean = sanitizePptxDisplayText(run.text || '');
    const rawPx = run.fontSizePt ? run.fontSizePt * (96 / 72) : defaultFontPx;
    const fontSizePx = Math.max(9, rawPx * 0.9 * scaleFactor);
    if (rIdx === 0) firstRunFontPx = fontSizePx;

    if (clean === '\n') {
      tokens.push({ isBreak: true, fontSizePx });
      return;
    }

    const bold = Boolean(run.bold || isTitle);
    const italic = Boolean(run.italic);
    const underline = Boolean(run.underline);
    const color = run.color || null;

    const pieces = clean.split(/(\s+)/);
    for (let i = 0; i < pieces.length; i += 1) {
      const piece = pieces[i];
      if (!piece) continue;
      tokens.push({
        text: piece,
        bold,
        italic,
        underline,
        color,
        fontSizePx,
      });
    }
  });

  if (bulletPrefix && tokens.length > 0) {
    tokens.unshift({
      text: bulletPrefix,
      bold: Boolean(isTitle),
      italic: false,
      underline: false,
      color: tokens[0].color || null,
      fontSizePx: firstRunFontPx,
    });
  }

  const lines = [];
  let currentLine = [];
  let currentWidth = 0;
  let maxLineFont = firstRunFontPx;

  const flushLine = () => {
    if (currentLine.length === 0) {
      lines.push({ text: '', runs: [], width: 0, lineHeight: maxLineFont * 1.28, fontSizePx: maxLineFont });
    } else {
      const plain = currentLine.map((t) => t.text).join('');
      lines.push({
        text: plain,
        runs: currentLine,
        width: currentWidth,
        lineHeight: maxLineFont * 1.28,
        fontSizePx: maxLineFont,
      });
    }
    currentLine = [];
    currentWidth = 0;
    maxLineFont = firstRunFontPx;
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.isBreak) {
      flushLine();
      continue;
    }

    ctx.font = buildFontString(tok);
    const tokWidth = ctx.measureText(tok.text).width;

    if (currentWidth + tokWidth > safeMaxW && currentLine.length > 0 && tok.text.trim()) {
      flushLine();
    }

    // Handle very long unbroken words by splitting characters
    if (tokWidth > safeMaxW && tok.text.length > 1) {
      let chunk = '';
      for (const ch of tok.text) {
        const nextChunk = chunk + ch;
        const w = ctx.measureText(nextChunk).width;
        if (currentWidth + w > safeMaxW && chunk.length > 0) {
          currentLine.push({ ...tok, text: chunk });
          currentWidth += ctx.measureText(chunk).width;
          maxLineFont = Math.max(maxLineFont, tok.fontSizePx);
          flushLine();
          chunk = ch;
        } else {
          chunk = nextChunk;
        }
      }
      if (chunk) {
        currentLine.push({ ...tok, text: chunk });
        currentWidth += ctx.measureText(chunk).width;
        maxLineFont = Math.max(maxLineFont, tok.fontSizePx);
      }
      continue;
    }

    // Skip leading whitespace on wrapped continuation lines
    if (currentLine.length === 0 && !tok.text.trim()) {
      continue;
    }

    currentLine.push(tok);
    currentWidth += tokWidth;
    maxLineFont = Math.max(maxLineFont, tok.fontSizePx);
  }

  if (currentLine.length > 0) {
    flushLine();
  }

  return lines;
}

function drawWrappedParagraphs(
  ctx,
  paragraphs,
  { x, y, w, h, fallbackColor, defaultFontPx, isTitle, verticalAlign, scaleFactor, queryLower }
) {
  const padX = Math.round(10 * scaleFactor);
  const padY = Math.round(6 * scaleFactor);
  const innerX = x + padX;
  const innerW = Math.max(16, w - padX * 2);
  const paraGap = Math.round(4 * scaleFactor);

  const laidOut = [];
  let totalHeight = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const para = paragraphs[pIdx];
    const lines = wrapParagraphLines(ctx, para, innerW, {
      defaultFontPx,
      isTitle,
      scaleFactor,
    });
    const isRtl = Boolean(para.isRtl || para.isArabic || ARABIC_CHAR_RE.test(para.plainText || ''));
    const align = para.align || (isRtl ? 'right' : 'left');
    let paraHeight = 0;
    for (const ln of lines) paraHeight += ln.lineHeight;
    laidOut.push({ para, lines, isRtl, align, paraHeight });
    totalHeight += paraHeight + (pIdx > 0 ? paraGap : 0);
  }

  let cursorY = y + padY;
  if (verticalAlign === 'center') {
    cursorY = y + Math.max(padY, (h - totalHeight) / 2);
  } else if (verticalAlign === 'flex-end') {
    cursorY = y + Math.max(padY, h - totalHeight - padY);
  }

  ctx.textBaseline = 'top';

  for (let pIdx = 0; pIdx < laidOut.length; pIdx += 1) {
    const { lines, isRtl, align } = laidOut[pIdx];
    if (pIdx > 0) cursorY += paraGap;

    for (let lIdx = 0; lIdx < lines.length; lIdx += 1) {
      const line = lines[lIdx];
      if (!line.text.trim()) {
        cursorY += line.lineHeight;
        continue;
      }

      // Draw search highlight background behind matching line if searchQuery is active
      if (queryLower && line.text.toLowerCase().includes(queryLower)) {
        const hlW = Math.min(innerW, line.width + 6);
        let hlX = innerX;
        if (align === 'right') hlX = innerX + innerW - hlW;
        else if (align === 'center') hlX = innerX + (innerW - hlW) / 2;
        ctx.fillStyle = 'rgba(229, 37, 33, 0.32)';
        ctx.fillRect(hlX, cursorY, hlW, line.lineHeight * 0.92);
      }

      // If all runs share the same style, draw the full string in a single native bidi call
      // (ensures flawless Arabic ligature shaping & RTL/LTR BiDi ordering!)
      const firstRun = line.runs[0] || {};
      const uniformStyle = line.runs.every(
        (r) =>
          r.bold === firstRun.bold &&
          r.italic === firstRun.italic &&
          r.underline === firstRun.underline &&
          r.color === firstRun.color &&
          Math.abs(r.fontSizePx - firstRun.fontSizePx) < 0.5
      );

      ctx.direction = isRtl ? 'rtl' : 'ltr';

      if (uniformStyle || isRtl) {
        ctx.font = buildFontString({
          fontSizePx: firstRun.fontSizePx || line.fontSizePx,
          bold: firstRun.bold,
          italic: firstRun.italic,
        });
        ctx.fillStyle = firstRun.color || fallbackColor;

        let anchorX = innerX;
        if (align === 'center') {
          ctx.textAlign = 'center';
          anchorX = innerX + innerW / 2;
        } else if (align === 'right') {
          ctx.textAlign = 'right';
          anchorX = innerX + innerW;
        } else {
          ctx.textAlign = 'left';
          anchorX = innerX;
        }

        const textOut = line.text.trimEnd();
        ctx.fillText(textOut, anchorX, cursorY, innerW);

        if (firstRun.underline) {
          const measured = Math.min(innerW, ctx.measureText(textOut).width);
          let uX = anchorX;
          if (align === 'right') uX = anchorX - measured;
          else if (align === 'center') uX = anchorX - measured / 2;
          const uY = cursorY + (firstRun.fontSizePx || line.fontSizePx) * 1.06;
          ctx.fillRect(uX, uY, measured, Math.max(1, scaleFactor * 1.2));
        }
      } else {
        // Multi-style LTR run-by-run draw
        ctx.textAlign = 'left';
        let drawX = innerX;
        if (align === 'center') drawX = innerX + Math.max(0, (innerW - line.width) / 2);
        else if (align === 'right') drawX = innerX + Math.max(0, innerW - line.width);

        for (const run of line.runs) {
          ctx.font = buildFontString(run);
          ctx.fillStyle = run.color || fallbackColor;
          ctx.fillText(run.text, drawX, cursorY);
          const rw = ctx.measureText(run.text).width;
          if (run.underline && run.text.trim()) {
            ctx.fillRect(drawX, cursorY + run.fontSizePx * 1.06, rw, Math.max(1, scaleFactor * 1.2));
          }
          drawX += rw;
        }
      }

      cursorY += line.lineHeight;
    }
  }
}

function drawSlideTable(ctx, el, { x, y, w, h, scaleFactor, queryLower }) {
  const rows = Array.isArray(el.rows) ? el.rows : [];
  if (rows.length === 0) return;

  const firstRowCells = Array.isArray(rows[0]) ? rows[0] : rows[0]?.cells || [];
  const colCount = Math.max(
    1,
    el.colWidthsPct?.length || firstRowCells.reduce((s, c) => s + (Number(c?.colSpan) || 1), 0)
  );
  const colWidths = Array.isArray(el.colWidthsPct) && el.colWidthsPct.length === colCount
    ? el.colWidthsPct.map((pct) => (pct / 100) * w)
    : Array.from({ length: colCount }, () => w / colCount);

  // Compute row heights scaled cleanly to fit table box
  const rawRowHeights = rows.map((r) => (!Array.isArray(r) && r?.heightPx ? r.heightPx * scaleFactor : 0));
  const specifiedSum = rawRowHeights.reduce((a, b) => a + b, 0);
  const defaultRowH = Math.max(28 * scaleFactor, h / rows.length);
  const rowHeights = rawRowHeights.map((rh) => (rh > 0 ? rh : defaultRowH));
  const totalRowH = rowHeights.reduce((a, b) => a + b, 0);
  const rowScale = specifiedSum > 0 && totalRowH > h * 1.15 ? (h * 1.15) / totalRowH : 1;

  let curY = y;
  for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
    const row = rows[rIdx];
    const rowCells = Array.isArray(row) ? row : row?.cells || [];
    const rh = Math.max(24 * scaleFactor, rowHeights[rIdx] * rowScale);

    // Build visual column X offsets (RTL tables flow right-to-left)
    const colOffsets = [];
    let accX = x;
    for (let c = 0; c < colCount; c += 1) {
      colOffsets.push(accX);
      accX += colWidths[c];
    }

    let logicalCol = 0;
    for (let cIdx = 0; cIdx < rowCells.length; cIdx += 1) {
      const cell = rowCells[cIdx];
      const cellObj =
        typeof cell === 'string'
          ? {
              text: cell,
              paragraphs: [],
              colSpan: 1,
              rowSpan: 1,
              bgColor: rIdx === 0 ? '#E2E8F0' : '#FFFFFF',
              borderColor: '#CBD5E1',
              verticalAlign: 'top',
            }
          : cell;

      const cSpan = Math.max(1, Math.min(colCount - logicalCol, Number(cellObj.colSpan) || 1));
      const rSpan = Math.max(1, Math.min(rows.length - rIdx, Number(cellObj.rowSpan) || 1));

      let cellW = 0;
      for (let k = 0; k < cSpan; k += 1) {
        cellW += colWidths[Math.min(colCount - 1, logicalCol + k)] || 0;
      }
      let cellH = 0;
      for (let k = 0; k < rSpan; k += 1) {
        cellH += Math.max(24 * scaleFactor, rowHeights[Math.min(rows.length - 1, rIdx + k)] * rowScale);
      }

      const startVisualCol = el.isRtl ? Math.max(0, colCount - logicalCol - cSpan) : logicalCol;
      const cellX = colOffsets[Math.min(colCount - 1, startVisualCol)] ?? x;

      ctx.save();
      ctx.fillStyle = cellObj.bgColor || '#FFFFFF';
      ctx.fillRect(cellX, curY, cellW, cellH);
      ctx.strokeStyle = cellObj.borderColor || '#CBD5E1';
      ctx.lineWidth = Math.max(1, scaleFactor);
      ctx.strokeRect(cellX, curY, cellW, cellH);

      ctx.beginPath();
      ctx.rect(cellX, curY, cellW, cellH);
      ctx.clip();

      const darkCell = isDarkHexColor(cellObj.bgColor);
      const cellFallbackColor = darkCell ? '#FFFFFF' : '#111827';
      const cellParas =
        Array.isArray(cellObj.paragraphs) && cellObj.paragraphs.length > 0
          ? cellObj.paragraphs
          : cellObj.text
            ? [
                {
                  plainText: cellObj.text,
                  isRtl: ARABIC_CHAR_RE.test(cellObj.text),
                  align: ARABIC_CHAR_RE.test(cellObj.text) ? 'right' : 'left',
                  runs: [{ text: cellObj.text, bold: Boolean(el.firstRow && rIdx === 0) }],
                },
              ]
            : [];

      if (cellParas.length > 0) {
        drawWrappedParagraphs(ctx, cellParas, {
          x: cellX,
          y: curY,
          w: cellW,
          h: cellH,
          fallbackColor: cellFallbackColor,
          defaultFontPx: 14,
          isTitle: Boolean(el.firstRow && rIdx === 0),
          verticalAlign:
            cellObj.verticalAlign === 'middle'
              ? 'center'
              : cellObj.verticalAlign === 'bottom'
                ? 'flex-end'
                : 'flex-start',
          scaleFactor: scaleFactor * 0.92,
          queryLower,
        });
      }

      ctx.restore();
      logicalCol += cSpan;
      if (logicalCol >= colCount) break;
    }

    curY += rh;
  }
}

/**
 * Renders a parsed PPTX slide model onto an off-screen HTML5 <canvas> (default 1600x900 16:9).
 */
export async function rasterizePptxSlideToCanvas(
  slide,
  {
    width = PPTX_RASTER_WIDTH,
    height = PPTX_RASTER_HEIGHT,
    slideWidth = 1280,
    slideHeight = 720,
    searchQuery = '',
  } = {}
) {
  await ensureFontsReady();

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(160, Math.round(width));
  canvas.height = Math.max(90, Math.round(height));

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return canvas;

  const queryLower = String(searchQuery || '').trim().toLowerCase();

  // Compute centered letterbox/fit rect preserving native slide proportions inside 16:9 frame
  const nativeW = Math.max(320, Number(slideWidth) || 1280);
  const nativeH = Math.max(180, Number(slideHeight) || 720);
  const fitScale = Math.min(canvas.width / nativeW, canvas.height / nativeH);
  const stageW = nativeW * fitScale;
  const stageH = nativeH * fitScale;
  const stageX = (canvas.width - stageW) / 2;
  const stageY = (canvas.height - stageH) / 2;
  const scaleFactor = stageW / 1280;

  // 1. Fill full 16:9 frame background
  ctx.fillStyle = slide?.backgroundColor || '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (slide?.backgroundGradient) {
    fillGradientRect(ctx, slide.backgroundGradient, 0, 0, canvas.width, canvas.height);
  }

  if (slide?.backgroundImageUrl) {
    const bgImg = await loadImageSafe(slide.backgroundImageUrl);
    if (bgImg && bgImg.naturalWidth > 0 && bgImg.naturalHeight > 0) {
      const coverScale = Math.max(
        canvas.width / bgImg.naturalWidth,
        canvas.height / bgImg.naturalHeight
      );
      const dw = bgImg.naturalWidth * coverScale;
      const dh = bgImg.naturalHeight * coverScale;
      ctx.drawImage(bgImg, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
    }
  }

  const elements = Array.isArray(slide?.elements) ? slide.elements : [];

  // Preload all embedded slide images in parallel for speed
  const imageCache = new Map();
  await Promise.all(
    elements
      .filter((el) => el?.type === 'image' && el.src)
      .map(async (el) => {
        if (!imageCache.has(el.src)) {
          const loaded = await loadImageSafe(el.src);
          imageCache.set(el.src, loaded);
        }
      })
  );

  // 2. Render every slide element in exact z-order
  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    if (!el || !el.box) continue;

    const ex = stageX + (el.box.xPct / 100) * stageW;
    const ey = stageY + (el.box.yPct / 100) * stageH;
    const ew = Math.max(2, (el.box.wPct / 100) * stageW);
    const eh = Math.max(2, (el.box.hPct / 100) * stageH);
    const rotDeg = Number(el.box.rotDeg) || 0;

    ctx.save();
    if (rotDeg) {
      ctx.translate(ex + ew / 2, ey + eh / 2);
      ctx.rotate((rotDeg * Math.PI) / 180);
      ctx.translate(-(ex + ew / 2), -(ey + eh / 2));
    }

    if (el.type === 'image') {
      const img = imageCache.get(el.src);
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const imgScale = Math.min(ew / img.naturalWidth, eh / img.naturalHeight);
        const dw = img.naturalWidth * imgScale;
        const dh = img.naturalHeight * imgScale;
        const dx = ex + (ew - dw) / 2;
        const dy = ey + (eh - dh) / 2;
        ctx.drawImage(img, dx, dy, dw, dh);
      }
      ctx.restore();
      continue;
    }

    if (el.type === 'table') {
      drawSlideTable(ctx, el, { x: ex, y: ey, w: ew, h: eh, scaleFactor, queryLower });
      ctx.restore();
      continue;
    }

    if (el.type === 'text') {
      const hasFill = Boolean(el.fillColor && el.fillColor !== 'transparent');
      const hasGrad = Boolean(el.gradientCss);
      const hasBorder = Boolean(el.borderColor);

      if (hasFill || hasGrad || hasBorder) {
        const rad = 8 * scaleFactor;
        ctx.save();
        traceRoundedRect(ctx, ex, ey, ew, eh, rad);
        if (hasGrad) {
          ctx.clip();
          fillGradientRect(ctx, el.gradientCss, ex, ey, ew, eh);
        } else if (hasFill) {
          ctx.fillStyle = el.fillColor;
          ctx.fill();
        }
        ctx.restore();

        if (hasBorder) {
          traceRoundedRect(ctx, ex, ey, ew, eh, rad);
          ctx.strokeStyle = el.borderColor;
          ctx.lineWidth = Math.max(1, (Number(el.borderWidthPx) || 1) * scaleFactor);
          ctx.stroke();
        }
      }

      if (Array.isArray(el.paragraphs) && el.paragraphs.length > 0) {
        const darkSurface = isDarkHexColor(el.fillColor || slide?.backgroundColor);
        const fallbackColor = darkSurface ? '#FFFFFF' : el.isTitle ? '#111827' : '#18181B';
        const defaultFontPx = el.isTitle
          ? el.placeholderType === 'subtitle'
            ? 20
            : 30
          : 18;

        drawWrappedParagraphs(ctx, el.paragraphs, {
          x: ex,
          y: ey,
          w: ew,
          h: eh,
          fallbackColor,
          defaultFontPx,
          isTitle: Boolean(el.isTitle),
          verticalAlign: el.verticalAlign || 'flex-start',
          scaleFactor,
          queryLower,
        });
      }
    }

    ctx.restore();
  }

  return canvas;
}

function canvasToBlobAsync(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else if (mimeType === 'image/webp') {
            canvas.toBlob((fb) => resolve(fb || null), 'image/jpeg', quality);
          } else {
            resolve(null);
          }
        },
        mimeType,
        quality
      );
    } catch {
      resolve(null);
    }
  });
}

/**
 * Rasterizes a slide to a pre-decoded lightweight WebP Blob URL (~80KB at 1600x900)
 * ready for instant GPU-textured display with zero gray boxes.
 */
export async function rasterizePptxSlideToWebpUrl(
  slide,
  {
    width = PPTX_RASTER_WIDTH,
    height = PPTX_RASTER_HEIGHT,
    slideWidth = 1280,
    slideHeight = 720,
    quality = 0.84,
    searchQuery = '',
  } = {}
) {
  const canvas = await rasterizePptxSlideToCanvas(slide, {
    width,
    height,
    slideWidth,
    slideHeight,
    searchQuery,
  });

  try {
    const blob = await canvasToBlobAsync(canvas, 'image/webp', quality);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    // Pre-decode off-screen so bitmap is uploaded to GPU texture cache before paint
    try {
      const pre = new Image();
      pre.src = url;
      if (typeof pre.decode === 'function') await pre.decode();
    } catch {
      // ignore decode warning
    }
    return { url, width: canvas.width, height: canvas.height, isObjectUrl: true };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Compiles all slides in a PPTX deck directly from crisp 1600x900 rasterized canvases
 * into a multi-page 16:9 PDF (960 x 540 pt) with zero DOM reflow overhead.
 */
export async function compileRasterizedPptxToPdf(deck, { onProgress } = {}) {
  if (!deck || !deck.slideCount) {
    throw new Error('No slides available to export.');
  }

  const pdfDoc = await PDFDocument.create();
  const pageWidthPt = 960;
  const pageHeightPt = 540;

  for (let i = 1; i <= deck.slideCount; i += 1) {
    onProgress?.({
      current: i,
      total: deck.slideCount,
      percent: Math.min(95, Math.round(((i - 0.5) / deck.slideCount) * 92)),
      label: `جاري تحويل الشريحة ${i} من ${deck.slideCount}...`,
    });

    const slideModel = await deck.loadSlide(i);
    const canvas = await rasterizePptxSlideToCanvas(slideModel, {
      width: PPTX_RASTER_WIDTH,
      height: PPTX_RASTER_HEIGHT,
      slideWidth: deck.slideWidth || 1280,
      slideHeight: deck.slideHeight || 720,
    });

    try {
      const jpegBlob = await canvasToBlobAsync(canvas, 'image/jpeg', 0.9);
      if (!jpegBlob) continue;
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
      const embedded = await pdfDoc.embedJpg(jpegBytes);
      const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: pageWidthPt,
        height: pageHeightPt,
      });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  onProgress?.({
    current: deck.slideCount,
    total: deck.slideCount,
    percent: 98,
    label: 'جاري تجميع ملف PDF النهائي...',
  });

  const outBytes = await pdfDoc.save();
  return {
    bytes: outBytes,
    pageCount: deck.slideCount,
  };
}
