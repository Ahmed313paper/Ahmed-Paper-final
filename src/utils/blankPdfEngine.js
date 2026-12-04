import { PDFDocument, rgb } from 'pdf-lib';

export const MM_TO_PT = 2.83464567;

export const ISO_PAPER_SIZES = {
  // Series A (short x long in mm)
  A0: { label: 'A0', series: 'A', widthMm: 841, heightMm: 1189 },
  A1: { label: 'A1', series: 'A', widthMm: 594, heightMm: 841 },
  A2: { label: 'A2', series: 'A', widthMm: 420, heightMm: 594 },
  A3: { label: 'A3', series: 'A', widthMm: 297, heightMm: 420 },
  A4: { label: 'A4', series: 'A', widthMm: 210, heightMm: 297 },
  A5: { label: 'A5', series: 'A', widthMm: 148, heightMm: 210 },
  // Series B (short x long in mm)
  B0: { label: 'B0', series: 'B', widthMm: 1000, heightMm: 1414 },
  B1: { label: 'B1', series: 'B', widthMm: 707, heightMm: 1000 },
  B2: { label: 'B2', series: 'B', widthMm: 500, heightMm: 707 },
  B3: { label: 'B3', series: 'B', widthMm: 353, heightMm: 500 },
  B4: { label: 'B4', series: 'B', widthMm: 250, heightMm: 353 },
  B5: { label: 'B5', series: 'B', widthMm: 176, heightMm: 250 },
};

export const PAPER_THEMES = {
  white: {
    id: 'white',
    label: 'أبيض للطباعة',
    bgHex: '#FFFFFF',
    bgRgb: [1, 1, 1],
    titleHex: '#000000',
    dividerHex: '#000000',
    dividerRgb: [0, 0, 0],
    lineHex: '#BFBFBF',
    lineRgb: [0.75, 0.75, 0.75],
    strongLineRgb: [0.42, 0.42, 0.45],
    dotRgb: [0.62, 0.62, 0.65],
    marginRedHex: '#C96A6A',
    marginRedRgb: [0.79, 0.42, 0.42],
  },
  cream: {
    id: 'cream',
    label: 'كريمي دافئ',
    bgHex: '#FBF6EC',
    bgRgb: [251 / 255, 246 / 255, 236 / 255],
    titleHex: '#18181B',
    dividerHex: '#27272A',
    dividerRgb: [39 / 255, 39 / 255, 42 / 255],
    lineHex: '#D5CBB8',
    lineRgb: [0.81, 0.77, 0.7],
    strongLineRgb: [0.48, 0.45, 0.4],
    dotRgb: [0.65, 0.61, 0.54],
    marginRedHex: '#C46862',
    marginRedRgb: [0.77, 0.41, 0.38],
  },
  dark: {
    id: 'dark',
    label: 'أسود/فحمي للكتابة اللوحية',
    bgHex: '#111114',
    bgRgb: [17 / 255, 17 / 255, 20 / 255],
    titleHex: '#FFFFFF',
    dividerHex: '#E4E4E7',
    dividerRgb: [228 / 255, 228 / 255, 231 / 255],
    lineHex: '#2D2D34',
    lineRgb: [0.22, 0.22, 0.25],
    strongLineRgb: [0.45, 0.45, 0.5],
    dotRgb: [0.36, 0.36, 0.4],
    marginRedHex: '#A64646',
    marginRedRgb: [0.65, 0.27, 0.27],
  },
};

export const LAYOUT_OPTIONS = [
  { id: 'ruled', label: 'خطوط كتابة', labelEn: 'Ruled Lines' },
  { id: 'grid', label: 'مربعات هندسية', labelEn: 'Engineering Grid' },
  { id: 'dotted', label: 'ورق منقّط', labelEn: 'Dotted Paper' },
  { id: 'cornell', label: 'تخطيط كورنيل', labelEn: 'Cornell Notes' },
  { id: 'blank', label: 'فارغة', labelEn: 'Blank' },
  { id: 'isometric', label: 'شبكة آيزومترك', labelEn: 'Isometric Grid' },
  { id: 'music', label: 'خطوط موسيقى', labelEn: 'Music Staff' },
];

export const LINE_COLOR_PRESETS = {
  default: { id: 'default', label: 'افتراضي (رمادي)', labelEn: 'Default Gray', hex: null, rgb: null },
  blue: { id: 'blue', label: 'أزرق كلاسيكي', labelEn: 'Classic Blue', hex: '#7DA6D8', rgb: [0.49, 0.65, 0.85] },
  slate: { id: 'slate', label: 'داكن / أسود', labelEn: 'Slate Black', hex: '#52525B', rgb: [0.32, 0.32, 0.36] },
  red: { id: 'red', label: 'أحمر ناعم', labelEn: 'Soft Red', hex: '#D97B7B', rgb: [0.85, 0.48, 0.48] },
  emerald: { id: 'emerald', label: 'أخضر هادئ', labelEn: 'Soft Emerald', hex: '#6BAE92', rgb: [0.42, 0.68, 0.57] },
};

export const MARGIN_PRESETS = {
  narrow: { id: 'narrow', label: 'ضيق', labelEn: 'Narrow', ratio: 0.024, minPt: 10 },
  standard: { id: 'standard', label: 'قياسي', labelEn: 'Standard', ratio: 0.04, minPt: 14 },
  wide: { id: 'wide', label: 'واسع', labelEn: 'Wide', ratio: 0.075, minPt: 26 },
};

export function resolvePageDimensionsPt({
  sizeKey = 'A4',
  orientation = 'portrait',
  customWidthMm = 210,
  customHeightMm = 297,
} = {}) {
  let wMm;
  let hMm;
  if (sizeKey === 'CUSTOM') {
    wMm = Math.max(50, Math.min(2000, Number(customWidthMm) || 210));
    hMm = Math.max(50, Math.min(2000, Number(customHeightMm) || 297));
  } else {
    const preset = ISO_PAPER_SIZES[sizeKey] || ISO_PAPER_SIZES.A4;
    wMm = preset.widthMm;
    hMm = preset.heightMm;
  }

  const shortSide = Math.min(wMm, hMm);
  const longSide = Math.max(wMm, hMm);
  const finalWMm =
    sizeKey === 'CUSTOM'
      ? orientation === 'landscape'
        ? Math.max(wMm, hMm)
        : Math.min(wMm, hMm)
      : orientation === 'landscape'
        ? longSide
        : shortSide;
  const finalHMm =
    sizeKey === 'CUSTOM'
      ? orientation === 'landscape'
        ? Math.min(wMm, hMm)
        : Math.max(wMm, hMm)
      : orientation === 'landscape'
        ? shortSide
        : longSide;

  return {
    widthMm: finalWMm,
    heightMm: finalHMm,
    widthPt: finalWMm * MM_TO_PT,
    heightPt: finalHMm * MM_TO_PT,
  };
}

/**
 * Computes proportional geometry for the signature "Ahmed's Paper ©" header
 * and horizontal divider line, guaranteeing every layout draws strictly below dividerY.
 * Coordinates use PDF bottom-left origin (y=0 bottom, y=pageH top).
 */
export function computeHeaderMetrics(pageW, pageH, marginSize = 'standard', includeHeader = true) {
  const minDim = Math.min(pageW, pageH);
  const marginPreset = MARGIN_PRESETS[marginSize] || MARGIN_PRESETS.standard;
  const headerHeight = includeHeader
    ? Math.max(36, Math.min(pageH * 0.085, minDim * 0.095))
    : Math.max(marginPreset.minPt, pageH * marginPreset.ratio);
  const sidePad = Math.max(marginPreset.minPt, pageW * marginPreset.ratio);
  const dividerY = pageH - headerHeight;
  const dividerThickness = Math.max(1.0, Math.min(3.5, minDim * 0.0024));
  const titleFontPt = Math.max(14, Math.min(54, headerHeight * 0.44));
  const bodyTopY = dividerY;
  const bodyBottomY = Math.max(12, sidePad * 0.65);

  return {
    headerHeight,
    sidePad,
    dividerY,
    dividerThickness,
    titleFontPt,
    bodyLeftX: sidePad,
    bodyRightX: pageW - sidePad,
    bodyTopY,
    bodyBottomY,
    includeHeader,
  };
}

/**
 * Browser-only high-DPI (4x) transparent PNG renderer for the signature
 * calligraphic "Ahmed's Paper ©" top page header using Marck Script.
 */
export async function renderCalligraphicHeaderPng(themeId = 'white') {
  if (typeof document === 'undefined') return null;
  const theme = PAPER_THEMES[themeId] || PAPER_THEMES.white;

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // Proceed with available font fallback
  }

  const scale = 4;
  const logicalW = 360;
  const logicalH = 64;
  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, logicalW, logicalH);
  ctx.textBaseline = 'middle';

  const brandText = "Ahmed's Paper";
  const copyText = '©';

  ctx.font = '400 34px "Marck Script", "Dancing Script", cursive';
  const brandW = ctx.measureText(brandText).width;
  ctx.font = '500 13px "Cairo", system-ui, sans-serif';
  const copyW = ctx.measureText(copyText).width;

  const gap = 3;
  const totalW = brandW + gap + copyW;
  const startX = (logicalW - totalW) / 2;
  const centerY = logicalH * 0.54;

  ctx.fillStyle = theme.titleHex;
  ctx.font = '400 34px "Marck Script", "Dancing Script", cursive';
  ctx.fillText(brandText, startX, centerY);

  ctx.font = '500 13px "Cairo", system-ui, sans-serif';
  ctx.fillText(copyText, startX + brandW + gap, centerY - 6);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  const arr = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(arr),
    aspectRatio: logicalW / logicalH,
  };
}

/**
 * Clips a line segment (x1,y1)-(x2,y2) to rectangle [xmin, xmax] x [ymin, ymax]
 * using Liang-Barsky algorithm. Returns null if completely outside.
 */
export function clipLineToRect(x1, y1, x2, y2, xmin, ymin, xmax, ymax) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;

  const p = [-dx, dx, -dy, dy];
  const q = [x1 - xmin, xmax - x1, y1 - ymin, ymax - y1];

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }

  return {
    x1: x1 + t0 * dx,
    y1: y1 + t0 * dy,
    x2: x1 + t1 * dx,
    y2: y1 + t1 * dy,
  };
}

function drawLayoutContent(page, layout, options, metrics, theme, pageW) {
  const colorPreset = LINE_COLOR_PRESETS[options.lineColor] || LINE_COLOR_PRESETS.default;
  const effectiveLineRgb = colorPreset.rgb || theme.lineRgb;
  const lineColor = rgb(...effectiveLineRgb);
  const strongColor = colorPreset.rgb
    ? rgb(
        Math.max(0, effectiveLineRgb[0] * 0.72),
        Math.max(0, effectiveLineRgb[1] * 0.72),
        Math.max(0, effectiveLineRgb[2] * 0.72)
      )
    : rgb(...theme.strongLineRgb);
  const dotColor = colorPreset.rgb ? rgb(...effectiveLineRgb) : rgb(...theme.dotRgb);
  const redMarginColor = rgb(...theme.marginRedRgb);

  const { bodyLeftX, bodyRightX, bodyTopY, bodyBottomY } = metrics;
  const bodyW = bodyRightX - bodyLeftX;
  const bodyH = bodyTopY - bodyBottomY;

  if (layout === 'blank') {
    return;
  }

  if (layout === 'ruled') {
    const spacingMm = Number(options.lineSpacingMm) || 8;
    const spacingPt = spacingMm * MM_TO_PT;
    const marginSide = options.marginLine || 'right'; // 'right' | 'left' | 'none'

    // Start first line one full spacing below the top black divider line
    for (let y = bodyTopY - spacingPt; y >= bodyBottomY; y -= spacingPt) {
      page.drawLine({
        start: { x: bodyLeftX, y },
        end: { x: bodyRightX, y },
        thickness: 0.6,
        color: lineColor,
      });
    }

    // Subtle vertical red margin line running cleanly from top black divider to bottom edge
    if (marginSide === 'right' || marginSide === 'left') {
      const marginInset = Math.max(24, Math.min(72, pageW * 0.08));
      const marginX = marginSide === 'right' ? pageW - marginInset : marginInset;
      page.drawLine({
        start: { x: marginX, y: bodyTopY },
        end: { x: marginX, y: 0 },
        thickness: 0.75,
        color: redMarginColor,
      });
    }
    return;
  }

  if (layout === 'grid') {
    const cellMm = Number(options.gridSpacingMm) || 5;
    const step = cellMm * MM_TO_PT;
    const topStart = bodyTopY - step * 0.6;

    let rowIdx = 0;
    for (let y = topStart; y >= bodyBottomY; y -= step) {
      const isMajor = rowIdx % 5 === 0;
      page.drawLine({
        start: { x: bodyLeftX, y },
        end: { x: bodyRightX, y },
        thickness: isMajor ? 0.72 : 0.42,
        color: isMajor ? strongColor : lineColor,
      });
      rowIdx += 1;
    }
    let colIdx = 0;
    for (let x = bodyLeftX; x <= bodyRightX + 0.1; x += step) {
      const isMajor = colIdx % 5 === 0;
      page.drawLine({
        start: { x, y: bodyBottomY },
        end: { x, y: topStart },
        thickness: isMajor ? 0.72 : 0.42,
        color: isMajor ? strongColor : lineColor,
      });
      colIdx += 1;
    }
    return;
  }

  if (layout === 'dotted') {
    const dotMm = Number(options.dotSpacingMm) || 5;
    const step = dotMm * MM_TO_PT;
    const radius = dotMm >= 8 ? 0.95 : 0.75;
    const topStart = bodyTopY - step;

    for (let y = topStart; y >= bodyBottomY; y -= step) {
      for (let x = bodyLeftX + step * 0.5; x <= bodyRightX - step * 0.25; x += step) {
        page.drawCircle({
          x,
          y,
          size: radius,
          color: dotColor,
        });
      }
    }
    return;
  }

  if (layout === 'music') {
    const lineGap = 2.6 * MM_TO_PT; // 5-line stave gap
    const staveHeight = lineGap * 4;
    const staveGap = 11 * MM_TO_PT;
    const topMargin = 8 * MM_TO_PT;

    for (
      let topY = bodyTopY - topMargin;
      topY - staveHeight >= bodyBottomY;
      topY -= staveHeight + staveGap
    ) {
      for (let i = 0; i < 5; i++) {
        const y = topY - i * lineGap;
        page.drawLine({
          start: { x: bodyLeftX, y },
          end: { x: bodyRightX, y },
          thickness: 0.6,
          color: strongColor,
        });
      }
      // Subtle barline ticks at ends
      page.drawLine({
        start: { x: bodyLeftX, y: topY },
        end: { x: bodyLeftX, y: topY - staveHeight },
        thickness: 0.8,
        color: strongColor,
      });
      page.drawLine({
        start: { x: bodyRightX, y: topY },
        end: { x: bodyRightX, y: topY - staveHeight },
        thickness: 0.8,
        color: strongColor,
      });
    }
    return;
  }

  if (layout === 'isometric') {
    const stepMm = Number(options.isoSpacingMm) || 8;
    const d = stepMm * MM_TO_PT;
    const topY = bodyTopY - 6;
    const xmin = bodyLeftX;
    const xmax = bodyRightX;
    const ymin = bodyBottomY;
    const ymax = topY;

    const dxVert = d * Math.cos(Math.PI / 6); // d * sqrt(3)/2
    const tan30 = Math.tan(Math.PI / 6); // 1/sqrt(3)

    // 1. Vertical lines
    for (let x = xmin; x <= xmax + 0.1; x += dxVert) {
      page.drawLine({
        start: { x, y: ymin },
        end: { x, y: ymax },
        thickness: 0.45,
        color: lineColor,
      });
    }

    // 2. +30° lines: y = tan(30)*(x - xmin) + y0
    const spanY = (xmax - xmin) * tan30;
    for (let y0 = ymin - spanY; y0 <= ymax + spanY; y0 += d) {
      const seg = clipLineToRect(xmin, y0, xmax, y0 + spanY, xmin, ymin, xmax, ymax);
      if (seg) {
        page.drawLine({
          start: { x: seg.x1, y: seg.y1 },
          end: { x: seg.x2, y: seg.y2 },
          thickness: 0.45,
          color: lineColor,
        });
      }
    }

    // 3. 150° (-30°) lines: y = -tan(30)*(x - xmin) + y0
    for (let y0 = ymin; y0 <= ymax + spanY * 2; y0 += d) {
      const seg = clipLineToRect(xmin, y0, xmax, y0 - spanY, xmin, ymin, xmax, ymax);
      if (seg) {
        page.drawLine({
          start: { x: seg.x1, y: seg.y1 },
          end: { x: seg.x2, y: seg.y2 },
          thickness: 0.45,
          color: lineColor,
        });
      }
    }
    return;
  }

  if (layout === 'cornell') {
    const spacingPt = (Number(options.lineSpacingMm) || 8) * MM_TO_PT;
    const summaryH = Math.max(48, bodyH * 0.19);
    const summaryTopY = bodyBottomY + summaryH;
    // RTL-friendly: Cue column on the RIGHT (~28% width), Notes on the LEFT (~72% width)
    const cueDividerX = bodyRightX - bodyW * 0.28;

    // Horizontal separator above summary box
    page.drawLine({
      start: { x: bodyLeftX, y: summaryTopY },
      end: { x: bodyRightX, y: summaryTopY },
      thickness: 1.0,
      color: strongColor,
    });

    // Vertical separator between RTL cue column (right) and notes column (left)
    page.drawLine({
      start: { x: cueDividerX, y: bodyTopY },
      end: { x: cueDividerX, y: summaryTopY },
      thickness: 1.0,
      color: redMarginColor,
    });

    // Ruled lines inside main notes area (left of cueDividerX)
    for (let y = bodyTopY - spacingPt; y > summaryTopY + 4; y -= spacingPt) {
      page.drawLine({
        start: { x: bodyLeftX, y },
        end: { x: cueDividerX - 6, y },
        thickness: 0.55,
        color: lineColor,
      });
    }

    // Ruled lines inside bottom summary box
    for (let y = summaryTopY - spacingPt; y >= bodyBottomY + 4; y -= spacingPt) {
      page.drawLine({
        start: { x: bodyLeftX, y },
        end: { x: bodyRightX, y },
        thickness: 0.55,
        color: lineColor,
      });
    }
  }
}

/**
 * Generates a vector Blank or Ruled PDF document with the mandatory
 * "Ahmed's Paper ©" top page header & full-width horizontal divider line on EVERY page.
 */
export async function generateBlankRuledPdf(options = {}, onProgress = () => {}) {
  const {
    sizeKey = 'A4',
    orientation = 'portrait',
    customWidthMm = 210,
    customHeightMm = 297,
    pageCount = 10,
    layout = 'ruled',
    paperTheme = 'white',
    lineColor = 'default',
    marginSize = 'standard',
    includeHeader = true,
    lineSpacingMm = 8,
    marginLine = 'right',
    gridSpacingMm = 5,
    dotSpacingMm = 5,
    isoSpacingMm = 8,
    renderHeaderPngFn = renderCalligraphicHeaderPng,
  } = options;

  const clampedPages = Math.max(1, Math.min(200, Math.floor(Number(pageCount) || 1)));
  const dims = resolvePageDimensionsPt({ sizeKey, orientation, customWidthMm, customHeightMm });
  const theme = PAPER_THEMES[paperTheme] || PAPER_THEMES.white;
  const metrics = computeHeaderMetrics(dims.widthPt, dims.heightPt, marginSize, includeHeader);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle("Ahmed's Paper — دفتر وقوالب PDF");
  pdfDoc.setProducer("Ahmed's Paper V2.5");

  // Render & embed signature calligraphic header once and reuse across all pages
  let embeddedHeaderImg = null;
  let headerAspect = 360 / 64;
  if (includeHeader && typeof renderHeaderPngFn === 'function') {
    try {
      const rendered = await renderHeaderPngFn(paperTheme);
      if (rendered?.bytes) {
        embeddedHeaderImg = await pdfDoc.embedPng(rendered.bytes);
        headerAspect = rendered.aspectRatio || headerAspect;
      }
    } catch {
      embeddedHeaderImg = null;
    }
  }

  const headerImgH = Math.min(metrics.headerHeight * 0.72, metrics.titleFontPt * 1.48);
  const headerImgW = headerImgH * headerAspect;
  const headerImgX = (dims.widthPt - headerImgW) / 2;
  const headerImgY = metrics.dividerY + (metrics.headerHeight - headerImgH) * 0.45;

  const layoutOpts = {
    lineColor,
    marginSize,
    lineSpacingMm,
    marginLine,
    gridSpacingMm,
    dotSpacingMm,
    isoSpacingMm,
  };

  for (let i = 0; i < clampedPages; i++) {
    const page = pdfDoc.addPage([dims.widthPt, dims.heightPt]);

    // 1. Paper background fill (if non-white or explicit crisp fill)
    if (paperTheme !== 'white') {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: dims.widthPt,
        height: dims.heightPt,
        color: rgb(...theme.bgRgb),
      });
    }

    // 2. Signature "Ahmed's Paper ©" calligraphic header + divider (when enabled)
    if (includeHeader) {
      if (embeddedHeaderImg) {
        page.drawImage(embeddedHeaderImg, {
          x: headerImgX,
          y: headerImgY,
          width: headerImgW,
          height: headerImgH,
        });
      }

      page.drawLine({
        start: { x: metrics.sidePad, y: metrics.dividerY },
        end: { x: dims.widthPt - metrics.sidePad, y: metrics.dividerY },
        thickness: metrics.dividerThickness,
        color: rgb(...theme.dividerRgb),
      });
    }

    // 4. Vector layout content strictly below dividerY
    drawLayoutContent(page, layout, layoutOpts, metrics, theme, dims.widthPt);

    if (i % 10 === 0 || i === clampedPages - 1) {
      onProgress({
        percent: Math.round(((i + 1) / clampedPages) * 100),
        label: `جاري إنشاء الصفحة ${i + 1} من ${clampedPages}...`,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress({ percent: 100, label: 'تم إنشاء الملف بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: clampedPages,
    widthMm: dims.widthMm,
    heightMm: dims.heightMm,
    metrics,
  };
}
