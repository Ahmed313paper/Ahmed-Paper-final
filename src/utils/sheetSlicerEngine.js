import { PDFDocument, degrees } from 'pdf-lib';
import JSZip from 'jszip';
import { getEffectivePageDimensions } from './pdfEngine.js';
import { stripPdfExtension, yieldToMain } from './format.js';

export const PT_PER_MM = 2.83464567;

export const ISO_SIZES = {
  A: [
    { id: 'A0', series: 'A', index: 0, shortMm: 841, longMm: 1189 },
    { id: 'A1', series: 'A', index: 1, shortMm: 594, longMm: 841 },
    { id: 'A2', series: 'A', index: 2, shortMm: 420, longMm: 594 },
    { id: 'A3', series: 'A', index: 3, shortMm: 297, longMm: 420 },
    { id: 'A4', series: 'A', index: 4, shortMm: 210, longMm: 297 },
    { id: 'A5', series: 'A', index: 5, shortMm: 148, longMm: 210 },
  ],
  B: [
    { id: 'B0', series: 'B', index: 0, shortMm: 1000, longMm: 1414 },
    { id: 'B1', series: 'B', index: 1, shortMm: 707, longMm: 1000 },
    { id: 'B2', series: 'B', index: 2, shortMm: 500, longMm: 707 },
    { id: 'B3', series: 'B', index: 3, shortMm: 353, longMm: 500 },
    { id: 'B4', series: 'B', index: 4, shortMm: 250, longMm: 353 },
    { id: 'B5', series: 'B', index: 5, shortMm: 176, longMm: 250 },
  ],
};

const ALL_SIZES_MAP = new Map(
  [...ISO_SIZES.A, ...ISO_SIZES.B].map((item) => [item.id, item])
);

export function getIsoSize(sizeId) {
  return ALL_SIZES_MAP.get(sizeId) || ISO_SIZES.A[0];
}

/**
 * Valid source sheet sizes for a series (excludes A5/B5 since no smaller target exists).
 */
export function getSourceSizesForSeries(series) {
  const list = ISO_SIZES[series] || ISO_SIZES.A;
  return list.slice(0, list.length - 1);
}

/**
 * Strict ISO series isolation & hierarchy rule:
 * Returns ONLY strictly smaller sizes within the exact same ISO series.
 */
export function getValidTargetSizes(sourceSizeId) {
  const src = getIsoSize(sourceSizeId);
  const seriesList = ISO_SIZES[src.series] || ISO_SIZES.A;
  return seriesList.filter((item) => item.index > src.index);
}

/**
 * Auto-detect closest ISO 216 series, sheet size, and orientation from PDF page dimensions (pt).
 */
export function detectIsoSheet(widthPt, heightPt) {
  const widthMm = widthPt / PT_PER_MM;
  const heightMm = heightPt / PT_PER_MM;
  const isLandscape = widthPt > heightPt;
  const shortMm = Math.min(widthMm, heightMm);
  const longMm = Math.max(widthMm, heightMm);

  const candidates = [...ISO_SIZES.A, ...ISO_SIZES.B];
  let best = candidates[0];
  let bestScore = Infinity;

  for (const cand of candidates) {
    const dShort = (shortMm - cand.shortMm) / cand.shortMm;
    const dLong = (longMm - cand.longMm) / cand.longMm;
    const score = Math.hypot(dShort, dLong);
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  // If detected as A5 or B5, suggest A4/B4 as minimum sliceable source size
  const suggestedSource =
    best.index >= 5 ? ISO_SIZES[best.series][4] : best;
  const defaultTarget =
    getValidTargetSizes(suggestedSource.id).find((t) => t.id === `${suggestedSource.series}4`) ||
    getValidTargetSizes(suggestedSource.id)[0];

  return {
    series: suggestedSource.series,
    sourceSizeId: suggestedSource.id,
    detectedRawSizeId: best.id,
    defaultTargetSizeId: defaultTarget.id,
    isLandscape,
    widthMm: Math.round(widthMm),
    heightMm: Math.round(heightMm),
    matchDelta: bestScore,
  };
}

/**
 * Compute exact ISO grid tiling dimensions and normalized top-left tile boxes.
 */
export function computeGridTiles({
  sourceSizeId,
  targetSizeId,
  isLandscape = true,
  overlapMm = 0,
  readingOrder = 'rtl', // 'rtl' (right-to-left top-to-bottom) | 'ltr'
}) {
  const src = getIsoSize(sourceSizeId);
  const target = getIsoSize(targetSizeId);

  if (src.series !== target.series || target.index <= src.index) {
    throw new Error('يجب أن يكون حجم القص أصغر من حجم الشيت الأصلي ومن نفس المجموعة.');
  }

  const d = target.index - src.index;
  const cols = isLandscape
    ? Math.pow(2, Math.ceil(d / 2))
    : Math.pow(2, Math.floor(d / 2));
  const rows = isLandscape
    ? Math.pow(2, Math.floor(d / 2))
    : Math.pow(2, Math.ceil(d / 2));
  const totalTiles = cols * rows;

  const sourceWidthMm = isLandscape ? src.longMm : src.shortMm;
  const sourceHeightMm = isLandscape ? src.shortMm : src.longMm;

  const safeOverlapMm = Math.max(0, Number(overlapMm) || 0);
  const overlapNormX = safeOverlapMm / sourceWidthMm;
  const overlapNormY = safeOverlapMm / sourceHeightMm;

  // Each step d flips orientation: odd d flips, even d preserves
  const tileIsLandscape = d % 2 === 0 ? isLandscape : !isLandscape;

  const tiles = [];
  let tileNumber = 1;

  for (let r = 0; r < rows; r++) {
    const colOrder =
      readingOrder === 'rtl'
        ? Array.from({ length: cols }, (_, i) => cols - 1 - i)
        : Array.from({ length: cols }, (_, i) => i);

    for (const c of colOrder) {
      const baseX0 = c / cols;
      const baseX1 = (c + 1) / cols;
      const baseY0 = r / rows;
      const baseY1 = (r + 1) / rows;

      const x0 = c === 0 ? 0 : Math.max(0, baseX0 - overlapNormX / 2);
      const x1 = c === cols - 1 ? 1 : Math.min(1, baseX1 + overlapNormX / 2);
      const y0 = r === 0 ? 0 : Math.max(0, baseY0 - overlapNormY / 2);
      const y1 = r === rows - 1 ? 1 : Math.min(1, baseY1 + overlapNormY / 2);

      tiles.push({
        tileNumber,
        row: r,
        col: c,
        normX: x0,
        normY: y0,
        normW: x1 - x0,
        normH: y1 - y0,
      });
      tileNumber++;
    }
  }

  return {
    sourceSizeId: src.id,
    targetSizeId: target.id,
    cols,
    rows,
    totalTiles,
    tileIsLandscape,
    overlapMm: safeOverlapMm,
    tiles,
  };
}

export function formatGridSummaryArabic(gridPlan) {
  if (!gridPlan) return '';
  const { sourceSizeId, targetSizeId, cols, rows, totalTiles, overlapMm } = gridPlan;
  const sheetsLabel =
    totalTiles === 2
      ? 'ورقتين'
      : totalTiles >= 3 && totalTiles <= 10
        ? `${totalTiles} ورقات`
        : `${totalTiles} ورقة`;
  const marginNote =
    overlapMm > 0 ? `مع تداخل ${overlapMm} مم للّصق` : 'بدون هوامش';
  return `سيتم تقسيم ${sourceSizeId} إلى ${sheetsLabel} ${targetSizeId} (شبكة ${cols}×${rows}) ${marginNote}`;
}

/**
 * Mode B: Exact 1:1 physical ratio of a floating crop frame relative to the source sheet.
 */
export function computeFloatingFrameRatio({
  sourceSizeId,
  sourceIsLandscape,
  targetSizeId,
  cropOrientation = 'portrait', // 'portrait' | 'landscape'
}) {
  const src = getIsoSize(sourceSizeId);
  const target = getIsoSize(targetSizeId);

  const sourceWidthMm = sourceIsLandscape ? src.longMm : src.shortMm;
  const sourceHeightMm = sourceIsLandscape ? src.shortMm : src.longMm;

  const targetWidthMm =
    cropOrientation === 'landscape' ? target.longMm : target.shortMm;
  const targetHeightMm =
    cropOrientation === 'landscape' ? target.shortMm : target.longMm;

  const rawRatioW = targetWidthMm / sourceWidthMm;
  const rawRatioH = targetHeightMm / sourceHeightMm;

  return {
    ratioW: Math.min(1, rawRatioW),
    ratioH: Math.min(1, rawRatioH),
    targetWidthMm,
    targetHeightMm,
    sourceWidthMm,
    sourceHeightMm,
    fitsWithinSource: rawRatioW <= 1.001 && rawRatioH <= 1.001,
  };
}

export function clampFloatingFrame(normX, normY, ratioW, ratioH) {
  const maxX = Math.max(0, 1 - ratioW);
  const maxY = Math.max(0, 1 - ratioH);
  return {
    normX: Math.max(0, Math.min(maxX, normX)),
    normY: Math.max(0, Math.min(maxY, normY)),
  };
}

/**
 * Converts a normalized visual top-left rectangle into raw PDF unrotated boundingBox
 * and exact drawPage transform for /Rotate 0, 90, 180, and 270.
 */
export function visualNormRectToRawPdfClip(box, rotation, region) {
  const x0 = Math.max(0, Math.min(1, region.normX));
  const y0 = Math.max(0, Math.min(1, region.normY));
  const x1 = Math.max(x0 + 0.0001, Math.min(1, region.normX + region.normW));
  const y1 = Math.max(y0 + 0.0001, Math.min(1, region.normY + region.normH));

  const W = box.width;
  const H = box.height;
  const rot = ((rotation % 360) + 360) % 360;

  if (rot === 0) {
    const left = box.x + x0 * W;
    const right = box.x + x1 * W;
    const bottom = box.y + (1 - y1) * H;
    const top = box.y + (1 - y0) * H;
    const outW = Math.max(1, right - left);
    const outH = Math.max(1, top - bottom);
    return {
      boundingBox: { left, bottom, right, top },
      pageWidth: outW,
      pageHeight: outH,
      drawOptions: { x: 0, y: 0, width: outW, height: outH },
    };
  }

  if (rot === 180) {
    const left = box.x + (1 - x1) * W;
    const right = box.x + (1 - x0) * W;
    const bottom = box.y + y0 * H;
    const top = box.y + y1 * H;
    const outW = Math.max(1, right - left);
    const outH = Math.max(1, top - bottom);
    return {
      boundingBox: { left, bottom, right, top },
      pageWidth: outW,
      pageHeight: outH,
      drawOptions: { x: outW, y: outH, width: outW, height: outH, rotate: degrees(180) },
    };
  }

  if (rot === 90) {
    // 90° clockwise display rotation
    const left = box.x + y0 * W;
    const right = box.x + y1 * W;
    const bottom = box.y + x0 * H;
    const top = box.y + x1 * H;
    const rawW = Math.max(1, right - left);
    const rawH = Math.max(1, top - bottom);
    const outW = rawH;
    const outH = rawW;
    return {
      boundingBox: { left, bottom, right, top },
      pageWidth: outW,
      pageHeight: outH,
      drawOptions: { x: 0, y: outH, width: rawW, height: rawH, rotate: degrees(-90) },
    };
  }

  // rot === 270 (90° counter-clockwise display rotation)
  const left = box.x + (1 - y1) * W;
  const right = box.x + (1 - y0) * W;
  const bottom = box.y + (1 - x1) * H;
  const top = box.y + (1 - x0) * H;
  const rawW = Math.max(1, right - left);
  const rawH = Math.max(1, top - bottom);
  const outW = rawH;
  const outH = rawW;
  return {
    boundingBox: { left, bottom, right, top },
    pageWidth: outW,
    pageHeight: outH,
    drawOptions: { x: outW, y: 0, width: rawW, height: rawH, rotate: degrees(90) },
  };
}

async function appendVectorRegion(outPdf, srcPage, region) {
  const { box, rotation } = getEffectivePageDimensions(srcPage);
  const clip = visualNormRectToRawPdfClip(box, rotation, region);
  const embedded = await outPdf.embedPage(srcPage, clip.boundingBox);
  const outPage = outPdf.addPage([clip.pageWidth, clip.pageHeight]);
  outPage.drawPage(embedded, clip.drawOptions);
}

/**
 * Losslessly slices specified page(s) and regions into a single multi-page vector PDF.
 * jobs: array of { pageIndex (0-based), regions: [{ normX, normY, normW, normH, label }] }
 */
export async function generateSlicedSheetPdf(bytes, jobs, onProgress = () => {}) {
  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  const outPdf = await PDFDocument.create();
  const totalSlices = jobs.reduce((acc, j) => acc + (j.regions?.length || 0), 0);
  if (totalSlices === 0) throw new Error('empty pdf: 0 pages');

  let done = 0;

  for (const job of jobs) {
    if (job.pageIndex < 0 || job.pageIndex >= totalPages) continue;
    const srcPage = srcPdf.getPage(job.pageIndex);

    for (const region of job.regions) {
      await appendVectorRegion(outPdf, srcPage, region);
      done++;
      if (done % 2 === 0 || done === totalSlices) {
        onProgress({
          percent: Math.round((done / totalSlices) * 100),
          label: `جاري قص الشريحة ${done} من ${totalSlices} بجودة فيكتور أصلية...`,
        });
        await yieldToMain();
      }
    }
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'تم تقطيع الشيت بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
  };
}

/**
 * Builds a ZIP archive containing each sliced tile/frame as an individual single-page vector PDF.
 */
export async function generateSlicedSheetZip(
  bytes,
  jobs,
  baseName,
  targetSizeId,
  onProgress = () => {}
) {
  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  const cleanBase = stripPdfExtension(baseName || 'شيت_مقطع');
  const zip = new JSZip();

  const totalSlices = jobs.reduce((acc, j) => acc + (j.regions?.length || 0), 0);
  const multiPageJob = jobs.length > 1;
  let done = 0;

  for (const job of jobs) {
    if (job.pageIndex < 0 || job.pageIndex >= totalPages) continue;
    const srcPage = srcPdf.getPage(job.pageIndex);

    for (let idx = 0; idx < job.regions.length; idx++) {
      const region = job.regions[idx];
      const singlePdf = await PDFDocument.create();
      await appendVectorRegion(singlePdf, srcPage, region);
      const singleBytes = await singlePdf.save();

      const sliceNum = region.tileNumber || idx + 1;
      const pagePrefix = multiPageJob ? `_صفحة${job.pageIndex + 1}` : '';
      const entryName = `${cleanBase}${pagePrefix}_${targetSizeId}_شريحة_${sliceNum}.pdf`;
      zip.file(entryName, singleBytes);

      done++;
      if (done % 2 === 0 || done === totalSlices) {
        onProgress({
          percent: Math.round((done / totalSlices) * 90),
          label: `جاري تجهيز الشريحة ${done} من ${totalSlices} للأرشيف...`,
        });
        await yieldToMain();
      }
    }
  }

  const zipBytes = await zip.generateAsync(
    { type: 'uint8array', compression: 'STORE' },
    (meta) => {
      onProgress({
        percent: Math.round(90 + meta.percent * 0.1),
        label: 'جاري ضغط ملف ZIP...',
      });
    }
  );

  onProgress({ percent: 100, label: 'الأرشيف جاهز للتحميل!' });
  return {
    bytes: zipBytes,
    zipName: `${cleanBase}_${targetSizeId}_شرائح.zip`,
  };
}
