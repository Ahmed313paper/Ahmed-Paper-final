import { PDFDocument, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import {
  formatArabicChunksCount,
  normalizeArabicDigits,
  stripPdfExtension,
  yieldToMain,
} from './format.js';

export const PAGE_SIZES = {
  A4_PORTRAIT: [595.28, 841.89],
  A4_LANDSCAPE: [841.89, 595.28],
  A5_PORTRAIT: [419.53, 595.28],
  A5_LANDSCAPE: [595.28, 419.53],
  A3_LANDSCAPE: [1190.55, 841.89],
};

function getNormalizedRotation(page) {
  const raw = page.getRotation()?.angle || 0;
  return ((raw % 360) + 360) % 360;
}

export function getEffectivePageDimensions(page) {
  const box = page.getCropBox() || page.getMediaBox();
  const rot = getNormalizedRotation(page);
  const isSwapped = rot === 90 || rot === 270;
  return {
    box,
    rotation: rot,
    width: isSwapped ? box.height : box.width,
    height: isSwapped ? box.width : box.height,
  };
}

export async function loadPdfMetadata(bytes) {
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const pageCount = pdfDoc.getPageCount();
  if (pageCount <= 0) {
    throw new Error('empty pdf: 0 pages');
  }

  let landscapeCount = 0;
  let firstLandscapeIndex = -1;
  const pageOrientations = [];

  for (let i = 0; i < pageCount; i++) {
    const page = pdfDoc.getPage(i);
    const dims = getEffectivePageDimensions(page);
    const isLandscape = dims.width > dims.height;
    pageOrientations.push({
      pageNumber: i + 1,
      width: dims.width,
      height: dims.height,
      isLandscape,
    });
    if (isLandscape) {
      landscapeCount++;
      if (firstLandscapeIndex === -1) {
        firstLandscapeIndex = i;
      }
    }
    if (i > 0 && i % 80 === 0) {
      await yieldToMain();
    }
  }

  return {
    pageCount,
    landscapeCount,
    firstLandscapePage: firstLandscapeIndex === -1 ? 1 : firstLandscapeIndex + 1,
    pageOrientations,
  };
}

// =========================================================================
// TOOL 1: MANUAL DUPLEX SPLITTER (مقسّم الطباعة اليدوية)
// =========================================================================

export function normalizeChunkSize(rawValue) {
  const normalizedStr = normalizeArabicDigits(String(rawValue ?? '')).trim();
  const parsed = parseInt(normalizedStr, 10);

  if (!Number.isFinite(parsed) || parsed < 2) {
    return {
      value: 2,
      corrected: true,
      note: 'الحد الأدنى هو صفحتان (2) لأنه أقل عدد زوجي ممكن.',
    };
  }

  if (parsed % 2 !== 0) {
    const adjusted = parsed + 1;
    return {
      value: adjusted,
      corrected: true,
      note: `تم تعديل القيمة تلقائياً إلى ${adjusted} — يجب أن يكون العدد زوجياً للحفاظ على تطابق الصفحات الفردية والزوجية.`,
    };
  }

  return {
    value: parsed,
    corrected: false,
    note: '',
  };
}

/**
 * Pure algorithm computing exact duplex split plan before touching pdf-lib.
 */
export function computeSplitPlan(
  totalPages,
  chunkSize = 50,
  addBlankPage = true,
  reverseEven = false
) {
  const safeTotal = Math.max(0, Math.floor(Number(totalPages) || 0));
  const safeChunkSize = normalizeChunkSize(chunkSize).value;

  if (safeTotal === 0) {
    return { totalPages: 0, chunkSize: safeChunkSize, chunks: [] };
  }

  const chunks = [];
  let chunkIndex = 0;

  for (let start = 0; start < safeTotal; start += safeChunkSize) {
    const end = Math.min(safeTotal, start + safeChunkSize);
    const rawCount = end - start;
    const oddIndices = [];
    const evenItems = [];

    for (let localIdx = 0; localIdx < rawCount; localIdx++) {
      const globalIdx = start + localIdx;
      if (localIdx % 2 === 0) {
        oddIndices.push(globalIdx);
      } else {
        evenItems.push({ type: 'page', index: globalIdx });
      }
    }

    let hasBlankPage = false;
    if (rawCount % 2 === 1 && addBlankPage) {
      evenItems.push({
        type: 'blank',
        referencePageIndex: end - 1,
      });
      hasBlankPage = true;
    }

    // CRITICAL ORDER: Reverse Even list AFTER appending any blank page
    if (reverseEven && evenItems.length > 1) {
      evenItems.reverse();
    }

    chunks.push({
      chunkNumber: chunkIndex + 1,
      startPage: start + 1,
      endPage: end,
      rawCount,
      oddIndices,
      evenItems,
      oddCount: oddIndices.length,
      evenCount: evenItems.length,
      hasBlankPage,
    });
    chunkIndex++;
  }

  return {
    totalPages: safeTotal,
    chunkSize: safeChunkSize,
    addBlankPage: Boolean(addBlankPage),
    reverseEven: Boolean(reverseEven),
    chunks,
  };
}

export function buildSplitFileNames(baseName, chunkNumber, totalChunks) {
  const cleanBase = stripPdfExtension(baseName);
  if (totalChunks <= 1) {
    return {
      oddName: `${cleanBase}_فردي.pdf`,
      evenName: `${cleanBase}_زوجي.pdf`,
    };
  }
  return {
    oddName: `${cleanBase}_فردي ${chunkNumber}.pdf`,
    evenName: `${cleanBase}_زوجي ${chunkNumber}.pdf`,
  };
}

export function formatPreSplitSummary(plan) {
  if (!plan || plan.totalPages <= 0 || plan.chunks.length === 0) return '';
  const header = `سيتم تقسيم الملف (${plan.totalPages} صفحة) إلى ${formatArabicChunksCount(plan.chunks.length)}:`;
  const parts = plan.chunks.map((c) => {
    const blankText = c.hasBlankPage ? ' + 1 صفحة فارغة' : '';
    const evenText = c.evenCount > 0 ? `${c.evenCount} زوجي` : 'بدون زوجي';
    return `القسم ${c.chunkNumber} (${c.rawCount} صفحة${blankText}: ${evenText} + ${c.oddCount} فردي)`;
  });
  return `${header} ${parts.join(' • ')}`;
}

export async function splitPdfForDuplex(
  bytes,
  fileName,
  options = {},
  onProgress = () => {}
) {
  const {
    chunkSize = 50,
    addBlankPage = true,
    reverseEven = false,
  } = options;

  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) {
    throw new Error('empty pdf: 0 pages');
  }

  const plan = computeSplitPlan(totalPages, chunkSize, addBlankPage, reverseEven);
  const baseName = stripPdfExtension(fileName);
  const results = [];

  const totalSteps = Math.max(1, plan.chunks.length * 2);
  let completedSteps = 0;

  for (let i = 0; i < plan.chunks.length; i++) {
    const chunk = plan.chunks[i];
    const { oddName, evenName } = buildSplitFileNames(
      baseName,
      chunk.chunkNumber,
      plan.chunks.length
    );

    // 1. Build Odd PDF
    onProgress({
      percent: Math.round((completedSteps / totalSteps) * 100),
      label: `جاري إنشاء ملف الفردي للقسم ${chunk.chunkNumber} من ${plan.chunks.length}...`,
    });
    await yieldToMain();

    const oddPdf = await PDFDocument.create();
    const validOddIndices = chunk.oddIndices.filter((idx) => idx >= 0 && idx < totalPages);
    if (validOddIndices.length > 0) {
      const copiedOdd = await oddPdf.copyPages(srcPdf, validOddIndices);
      for (let p = 0; p < copiedOdd.length; p++) {
        oddPdf.addPage(copiedOdd[p]);
        if (p > 0 && p % 40 === 0) await yieldToMain();
      }
    }
    const oddBytes = await oddPdf.save();
    completedSteps++;

    // 2. Build Even PDF (only if there is at least 1 even or blank page)
    onProgress({
      percent: Math.round((completedSteps / totalSteps) * 100),
      label: `جاري إنشاء ملف الزوجي للقسم ${chunk.chunkNumber} من ${plan.chunks.length}...`,
    });
    await yieldToMain();

    let evenBytes = null;
    if (chunk.evenItems.length > 0) {
      const evenPdf = await PDFDocument.create();
      const pageItemsOnly = chunk.evenItems
        .filter((item) => item.type === 'page' && item.index >= 0 && item.index < totalPages);
      const sourceIndexList = pageItemsOnly.map((item) => item.index);
      const copiedEvenPages =
        sourceIndexList.length > 0 ? await evenPdf.copyPages(srcPdf, sourceIndexList) : [];

      let copiedCursor = 0;
      for (let eIdx = 0; eIdx < chunk.evenItems.length; eIdx++) {
        const item = chunk.evenItems[eIdx];
        if (item.type === 'blank') {
          const refIdx = Math.max(0, Math.min(totalPages - 1, item.referencePageIndex));
          const lastPage = srcPdf.getPage(refIdx);
          const { width, height } = lastPage.getSize();
          const blankPage = evenPdf.addPage([width, height]);
          blankPage.drawRectangle({
            x: 0,
            y: 0,
            width,
            height,
            color: rgb(1, 1, 1),
          });
        } else if (item.index >= 0 && item.index < totalPages) {
          evenPdf.addPage(copiedEvenPages[copiedCursor++]);
        }
        if (eIdx > 0 && eIdx % 40 === 0) await yieldToMain();
      }
      evenBytes = await evenPdf.save();
    }
    completedSteps++;

    results.push({
      chunkNumber: chunk.chunkNumber,
      startPage: chunk.startPage,
      endPage: chunk.endPage,
      rawCount: chunk.rawCount,
      oddCount: chunk.oddCount,
      evenCount: chunk.evenCount,
      hasBlankPage: chunk.hasBlankPage,
      oddName,
      evenName,
      oddBytes,
      evenBytes,
    });
  }

  onProgress({ percent: 100, label: 'اكتمل تقسيم الملف بنجاح!' });

  return {
    baseName,
    zipName: `${baseName}_مقسم.zip`,
    plan,
    chunks: results,
  };
}

export async function createSplitZip(chunks, onProgress = () => {}) {
  const zip = new JSZip();
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (chunk.evenBytes) {
      zip.file(chunk.evenName, chunk.evenBytes);
    }
    if (chunk.oddBytes) {
      zip.file(chunk.oddName, chunk.oddBytes);
    }
    await yieldToMain();
  }
  const zipBytes = await zip.generateAsync(
    { type: 'uint8array', compression: 'STORE' },
    (metadata) => {
      onProgress({
        percent: Math.round(metadata.percent),
        label: 'جاري تجهيز الأرشيف المضغوط ZIP...',
      });
    }
  );
  return zipBytes;
}

// =========================================================================
// TOOL 2: DOUBLE-PAGE SPREAD CUTTER (قاصّ الصفحات المزدوجة)
// =========================================================================

async function safeEmbedPage(outPdf, srcPage, boundingBox) {
  try {
    if (!srcPage?.node?.Contents?.()) {
      return null;
    }
    return await outPdf.embedPage(srcPage, boundingBox);
  } catch (err) {
    if (
      err?.constructor?.name === 'MissingPageContentsEmbeddingError' ||
      (err?.message && /missing contents/i.test(String(err.message)))
    ) {
      return null;
    }
    throw err;
  }
}

async function appendClippedHalf(outPdf, srcPage, box, rotation, halfSide, splitPercent) {
  const ratio = Math.max(0.35, Math.min(0.65, splitPercent / 100));

  if (rotation === 0) {
    const splitX = box.x + box.width * ratio;
    const isRight = halfSide === 'right';
    const boundingBox = isRight
      ? { left: splitX, bottom: box.y, right: box.x + box.width, top: box.y + box.height }
      : { left: box.x, bottom: box.y, right: splitX, top: box.y + box.height };
    const newWidth = Math.max(1, boundingBox.right - boundingBox.left);
    const newHeight = Math.max(1, boundingBox.top - boundingBox.bottom);

    const outPage = outPdf.addPage([newWidth, newHeight]);
    const embedded = await safeEmbedPage(outPdf, srcPage, boundingBox);
    if (embedded) {
      outPage.drawPage(embedded, {
        x: 0,
        y: 0,
        width: newWidth,
        height: newHeight,
      });
    }
    return;
  }

  if (rotation === 180) {
    // Visual left/right are inverted relative to raw PDF x-axis when rotated 180°
    const visualLeftRatio = ratio;
    const rawSplitX = box.x + box.width * (1 - visualLeftRatio);
    const isRight = halfSide === 'right';
    const boundingBox = isRight
      ? { left: box.x, bottom: box.y, right: rawSplitX, top: box.y + box.height }
      : { left: rawSplitX, bottom: box.y, right: box.x + box.width, top: box.y + box.height };
    const newWidth = Math.max(1, boundingBox.right - boundingBox.left);
    const newHeight = Math.max(1, boundingBox.top - boundingBox.bottom);

    const outPage = outPdf.addPage([newWidth, newHeight]);
    const embedded = await safeEmbedPage(outPdf, srcPage, boundingBox);
    if (embedded) {
      outPage.drawPage(embedded, {
        x: newWidth,
        y: newHeight,
        width: newWidth,
        height: newHeight,
        rotate: degrees(180),
      });
    }
    return;
  }

  if (rotation === 90) {
    // Visual horizontal axis maps to raw Y from top (visual left) to bottom (visual right)
    const splitY = box.y + box.height * (1 - ratio);
    const isRight = halfSide === 'right';
    const boundingBox = isRight
      ? { left: box.x, bottom: box.y, right: box.x + box.width, top: splitY }
      : { left: box.x, bottom: splitY, right: box.x + box.width, top: box.y + box.height };
    const rawW = Math.max(1, boundingBox.right - boundingBox.left);
    const rawH = Math.max(1, boundingBox.top - boundingBox.bottom);
    const outW = rawH;
    const outH = rawW;

    const outPage = outPdf.addPage([outW, outH]);
    const embedded = await safeEmbedPage(outPdf, srcPage, boundingBox);
    if (embedded) {
      outPage.drawPage(embedded, {
        x: 0,
        y: outH,
        width: rawW,
        height: rawH,
        rotate: degrees(-90),
      });
    }
    return;
  }

  // rotation === 270
  const splitY = box.y + box.height * ratio;
  const isRight = halfSide === 'right';
  const boundingBox = isRight
    ? { left: box.x, bottom: splitY, right: box.x + box.width, top: box.y + box.height }
    : { left: box.x, bottom: box.y, right: box.x + box.width, top: splitY };
  const rawW = Math.max(1, boundingBox.right - boundingBox.left);
  const rawH = Math.max(1, boundingBox.top - boundingBox.bottom);
  const outW = rawH;
  const outH = rawW;

  const outPage = outPdf.addPage([outW, outH]);
  const embedded = await safeEmbedPage(outPdf, srcPage, boundingBox);
  if (embedded) {
    outPage.drawPage(embedded, {
      x: outW,
      y: 0,
      width: rawW,
      height: rawH,
      rotate: degrees(90),
    });
  }
}

export async function cropDoubleSpreadPdf(bytes, options = {}, onProgress = () => {}) {
  const {
    direction = 'rtl', // 'rtl' = right half first, 'ltr' = left half first
    protectPortrait = true,
    portraitMaxRatio = 1.0,
    excludeFirst = false,
    excludeLast = false,
    splitPercent = 50,
  } = options;

  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  const outPdf = await PDFDocument.create();
  let croppedCount = 0;
  let keptIntactCount = 0;

  for (let i = 0; i < totalPages; i++) {
    const srcPage = srcPdf.getPage(i);
    const { box, rotation, width, height } = getEffectivePageDimensions(srcPage);
    const isPortrait =
      portraitMaxRatio > 1 ? width <= height * portraitMaxRatio : height > width;
    const isExcluded =
      (excludeFirst && i === 0) ||
      (excludeLast && i === totalPages - 1) ||
      (protectPortrait && isPortrait);

    if (isExcluded) {
      const [copied] = await outPdf.copyPages(srcPdf, [i]);
      outPdf.addPage(copied);
      keptIntactCount++;
    } else {
      const order = direction === 'rtl' ? ['right', 'left'] : ['left', 'right'];
      await appendClippedHalf(outPdf, srcPage, box, rotation, order[0], splitPercent);
      await appendClippedHalf(outPdf, srcPage, box, rotation, order[1], splitPercent);
      croppedCount++;
    }

    if (i % 5 === 0 || i === totalPages - 1) {
      onProgress({
        percent: Math.round(((i + 1) / totalPages) * 100),
        label: `جاري قص الصفحة ${i + 1} من ${totalPages}...`,
      });
      await yieldToMain();
    }
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'اكتمل قص الصفحات بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
    croppedCount,
    keptIntactCount,
  };
}

// =========================================================================
// TOOL 3: BOOKLET MAKER (صانع الكتيّب)
// =========================================================================

/**
 * Pure verified saddle-stitch imposition table.
 * Returns array of sheets: { sheetNumber, front: { left, right }, back: { left, right } }
 * Page numbers are 1-based; null means padded blank half.
 */
export function computeBookletSheets(totalPages, direction = 'rtl') {
  const n = Math.max(0, Math.floor(Number(totalPages) || 0));
  if (n === 0) return { paddedTotal: 0, blankPagesAdded: 0, sheets: [] };

  const paddedN = Math.ceil(n / 4) * 4;
  const sheetCount = paddedN / 4;
  const sheets = [];

  const toPageOrBlank = (p) => (p >= 1 && p <= n ? p : null);

  for (let k = 0; k < sheetCount; k++) {
    if (direction === 'rtl') {
      // Arabic RTL (spine on right):
      // Front: Left = 2k + 1, Right = paddedN - 2k
      // Back:  Left = paddedN - 2k - 1, Right = 2k + 2
      sheets.push({
        sheetNumber: k + 1,
        front: {
          left: toPageOrBlank(2 * k + 1),
          right: toPageOrBlank(paddedN - 2 * k),
        },
        back: {
          left: toPageOrBlank(paddedN - 2 * k - 1),
          right: toPageOrBlank(2 * k + 2),
        },
      });
    } else {
      // English LTR (spine on left):
      // Front: Left = paddedN - 2k, Right = 2k + 1
      // Back:  Left = 2k + 2, Right = paddedN - 2k - 1
      sheets.push({
        sheetNumber: k + 1,
        front: {
          left: toPageOrBlank(paddedN - 2 * k),
          right: toPageOrBlank(2 * k + 1),
        },
        back: {
          left: toPageOrBlank(2 * k + 2),
          right: toPageOrBlank(paddedN - 2 * k - 1),
        },
      });
    }
  }

  return {
    paddedTotal: paddedN,
    blankPagesAdded: paddedN - n,
    sheets,
  };
}

function drawEmbeddedInSlot(outPage, embedded, slotX, slotY, slotW, slotH, margin = 0) {
  const availW = Math.max(1, slotW - margin * 2);
  const availH = Math.max(1, slotH - margin * 2);
  const scale = Math.min(availW / embedded.width, availH / embedded.height);
  const drawW = embedded.width * scale;
  const drawH = embedded.height * scale;
  const drawX = slotX + (slotW - drawW) / 2;
  const drawY = slotY + (slotH - drawH) / 2;

  outPage.drawPage(embedded, {
    x: drawX,
    y: drawY,
    width: drawW,
    height: drawH,
  });
}

export async function createBookletPdf(bytes, options = {}, onProgress = () => {}) {
  const {
    direction = 'rtl',
    paperSize = 'A4', // 'A4' | 'A3' | 'auto'
    margin = 0,
  } = options;
  const safeMargin = Math.max(0, Number(margin) || 0);

  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  const imposition = computeBookletSheets(totalPages, direction);
  const outPdf = await PDFDocument.create();

  let sheetW;
  let sheetH;
  if (paperSize === 'A3') {
    [sheetW, sheetH] = PAGE_SIZES.A3_LANDSCAPE;
  } else if (paperSize === 'auto') {
    const firstSize = srcPdf.getPage(0).getSize();
    sheetW = firstSize.width * 2;
    sheetH = firstSize.height;
  } else {
    [sheetW, sheetH] = PAGE_SIZES.A4_LANDSCAPE;
  }

  const halfW = sheetW / 2;
  const embeddedCache = new Map();

  const getEmbedded = async (pageNum1Based) => {
    if (!pageNum1Based || pageNum1Based < 1 || pageNum1Based > totalPages) return null;
    if (embeddedCache.has(pageNum1Based)) return embeddedCache.get(pageNum1Based);
    const srcPage = srcPdf.getPage(pageNum1Based - 1);
    const box = srcPage.getCropBox() || srcPage.getMediaBox();
    const emb = await safeEmbedPage(outPdf, srcPage, {
      left: box.x,
      bottom: box.y,
      right: box.x + box.width,
      top: box.y + box.height,
    });
    embeddedCache.set(pageNum1Based, emb);
    return emb;
  };

  const totalSides = imposition.sheets.length * 2;
  let doneSides = 0;

  for (let s = 0; s < imposition.sheets.length; s++) {
    const sheet = imposition.sheets[s];
    for (const side of [sheet.front, sheet.back]) {
      const outPage = outPdf.addPage([sheetW, sheetH]);
      const leftEmb = await getEmbedded(side.left);
      const rightEmb = await getEmbedded(side.right);

      if (leftEmb) {
        drawEmbeddedInSlot(outPage, leftEmb, 0, 0, halfW, sheetH, safeMargin);
      }
      if (rightEmb) {
        drawEmbeddedInSlot(outPage, rightEmb, halfW, 0, halfW, sheetH, safeMargin);
      }

      doneSides++;
      if (doneSides % 4 === 0 || doneSides === totalSides) {
        onProgress({
          percent: Math.round((doneSides / totalSides) * 100),
          label: `جاري ترتيب صفحات الكتيّب (${doneSides} من ${totalSides})...`,
        });
        await yieldToMain();
      }
    }
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'تم إنشاء الكتيّب بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
    sheetCount: imposition.sheets.length,
    blankPagesAdded: imposition.blankPagesAdded,
    imposition,
  };
}

// =========================================================================
// TOOL 4: 2-IN-1 MERGER (دمج صفحتين في ورقة)
// =========================================================================

export async function createTwoInOnePdf(bytes, options = {}, onProgress = () => {}) {
  const {
    direction = 'rtl', // 'rtl' => page 1 right, page 2 left
    paperSize = 'A4', // 'A4' | 'A5'
    showDivider = false,
    marginMode = 'small', // 'none' | 'small' | 'medium'
  } = options;

  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  const outPdf = await PDFDocument.create();
  const [sheetW, sheetH] =
    paperSize === 'A5' ? PAGE_SIZES.A5_LANDSCAPE : PAGE_SIZES.A4_LANDSCAPE;
  const halfW = sheetW / 2;
  const marginMap = { none: 0, small: 14, medium: 28 };
  const margin = marginMap[marginMode] ?? 14;

  const totalOutputSheets = Math.ceil(totalPages / 2);

  for (let pairIdx = 0; pairIdx < totalOutputSheets; pairIdx++) {
    const firstIdx = pairIdx * 2;
    const secondIdx = pairIdx * 2 + 1;
    const outPage = outPdf.addPage([sheetW, sheetH]);

    const embedIdx = async (idx) => {
      if (idx < 0 || idx >= totalPages) return null;
      const srcPage = srcPdf.getPage(idx);
      const box = srcPage.getCropBox() || srcPage.getMediaBox();
      return outPdf.embedPage(srcPage, {
        left: box.x,
        bottom: box.y,
        right: box.x + box.width,
        top: box.y + box.height,
      });
    };

    const firstEmb = await embedIdx(firstIdx);
    const secondEmb = await embedIdx(secondIdx);

    if (direction === 'rtl') {
      if (firstEmb) drawEmbeddedInSlot(outPage, firstEmb, halfW, 0, halfW, sheetH, margin);
      if (secondEmb) drawEmbeddedInSlot(outPage, secondEmb, 0, 0, halfW, sheetH, margin);
    } else {
      if (firstEmb) drawEmbeddedInSlot(outPage, firstEmb, 0, 0, halfW, sheetH, margin);
      if (secondEmb) drawEmbeddedInSlot(outPage, secondEmb, halfW, 0, halfW, sheetH, margin);
    }

    if (showDivider) {
      outPage.drawLine({
        start: { x: halfW, y: Math.max(12, margin) },
        end: { x: halfW, y: sheetH - Math.max(12, margin) },
        thickness: 0.75,
        color: rgb(0.76, 0.8, 0.85),
      });
    }

    if (pairIdx % 4 === 0 || pairIdx === totalOutputSheets - 1) {
      onProgress({
        percent: Math.round(((pairIdx + 1) / totalOutputSheets) * 100),
        label: `جاري دمج الورقة ${pairIdx + 1} من ${totalOutputSheets}...`,
      });
      await yieldToMain();
    }
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'اكتمل دمج الصفحات (2 في 1) بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
  };
}

// =========================================================================
// TOOL 5: PAGE MANAGER (مدير الصفحات)
// =========================================================================

export function parsePageRange(input, totalPages) {
  const maxPage = Math.max(0, Math.floor(Number(totalPages) || 0));
  if (!input || maxPage === 0) return { pages: [], invalidTokens: [] };

  const normalized = normalizeArabicDigits(String(input))
    .replace(/[،؛;]/g, ',')
    .replace(/[–—]/g, '-');

  const tokens = normalized
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const selectedSet = new Set();
  const invalidTokens = [];

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const p = parseInt(token, 10);
      if (p >= 1 && p <= maxPage) {
        selectedSet.add(p);
      } else {
        invalidTokens.push(token);
      }
    } else if (/^\d+\s*-\s*\d+$/.test(token)) {
      const [rawA, rawB] = token.split('-').map((s) => parseInt(s.trim(), 10));
      const start = Math.min(rawA, rawB);
      const end = Math.max(rawA, rawB);
      if (start >= 1 && end <= maxPage) {
        for (let p = start; p <= end; p++) selectedSet.add(p);
      } else {
        invalidTokens.push(token);
      }
    } else {
      invalidTokens.push(token);
    }
  }

  return {
    pages: Array.from(selectedSet).sort((a, b) => a - b),
    invalidTokens,
  };
}

export function toArabicIndicDigits(value) {
  const map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(value).replace(/\d/g, (d) => map[Number(d)] ?? d);
}

async function renderTextStampPng({
  text,
  fontSize = 26,
  color = 'rgba(24, 24, 27, 0.85)',
  fontWeight = '700',
  diagonal = false,
}) {
  if (typeof document === 'undefined' || !text) return null;
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // ignore
  }
  const scale = 3;
  const logicalW = diagonal ? 520 : 180;
  const logicalH = diagonal ? 240 : 48;
  const canvas = document.createElement('canvas');
  canvas.width = logicalW * scale;
  canvas.height = logicalH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);
  ctx.clearRect(0, 0, logicalW, logicalH);
  ctx.fillStyle = color;
  ctx.font = `${fontWeight} ${fontSize}px "Cairo", "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (diagonal) {
    ctx.translate(logicalW / 2, logicalH / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.fillText(text, 0, 0, logicalW - 40);
  } else {
    ctx.fillText(text, logicalW / 2, logicalH / 2, logicalW - 12);
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    width: logicalW,
    height: logicalH,
  };
}

export async function applyPageEdits(
  bytes,
  pageItems,
  onProgress = () => {},
  stampOptions = null
) {
  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalSrcPages = srcPdf.getPageCount();

  const validItems = (pageItems || []).filter(
    (item) =>
      !item.deleted &&
      Number.isInteger(item.originalIndex) &&
      item.originalIndex >= 0 &&
      item.originalIndex < totalSrcPages
  );

  if (validItems.length === 0) {
    throw new Error('empty pdf: 0 pages');
  }

  const outPdf = await PDFDocument.create();
  const indices = validItems.map((item) => item.originalIndex);
  const copiedPages = await outPdf.copyPages(srcPdf, indices);

  const opts = stampOptions || {};
  const addPageNumbers = Boolean(opts.pageNumbers?.enabled);
  const numStyle = opts.pageNumbers?.style === 'arabic' ? 'arabic' : 'english';
  const numPos = opts.pageNumbers?.position || 'bottom-center'; // 'bottom-center' | 'bottom-right' | 'bottom-left'

  const watermarkText = String(opts.watermark?.text || '').trim();
  const addWatermark = Boolean(opts.watermark?.enabled && watermarkText);
  const watermarkOpacity = Math.max(0.06, Math.min(0.6, Number(opts.watermark?.opacity) || 0.16));

  let embeddedWatermark = null;
  let wmAspect = 520 / 240;
  if (addWatermark) {
    const renderedWm = await renderTextStampPng({
      text: watermarkText,
      fontSize: 44,
      color: `rgba(229, 37, 33, ${watermarkOpacity.toFixed(2)})`,
      fontWeight: '700',
      diagonal: true,
    });
    if (renderedWm?.bytes) {
      embeddedWatermark = await outPdf.embedPng(renderedWm.bytes);
      wmAspect = renderedWm.width / renderedWm.height;
    }
  }

  for (let i = 0; i < copiedPages.length; i++) {
    const page = copiedPages[i];
    const rotOffset = validItems[i].rotationOffset || 0;
    if (rotOffset % 360 !== 0) {
      const currentAngle = getNormalizedRotation(page);
      page.setRotation(degrees((currentAngle + rotOffset + 360) % 360));
    }
    outPdf.addPage(page);

    const { width: pageW, height: pageH } = page.getSize();

    // Optional diagonal watermark (Arabic & English safe via transparent PNG)
    if (embeddedWatermark) {
      const drawW = Math.min(pageW * 0.72, 420);
      const drawH = drawW / wmAspect;
      page.drawImage(embeddedWatermark, {
        x: (pageW - drawW) / 2,
        y: (pageH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }

    // Optional page number stamp (Arabic-Indic or Western digits)
    if (addPageNumbers) {
      const rawNum = i + 1;
      const labelText =
        numStyle === 'arabic'
          ? `${toArabicIndicDigits(rawNum)} / ${toArabicIndicDigits(copiedPages.length)}`
          : `${rawNum} / ${copiedPages.length}`;
      const renderedNum = await renderTextStampPng({
        text: labelText,
        fontSize: 22,
        color: 'rgba(39, 39, 42, 0.85)',
        fontWeight: '600',
        diagonal: false,
      });
      if (renderedNum?.bytes) {
        const embeddedNum = await outPdf.embedPng(renderedNum.bytes);
        const badgeH = 22;
        const badgeW = badgeH * (renderedNum.width / renderedNum.height);
        let x = (pageW - badgeW) / 2;
        if (numPos === 'bottom-right') x = pageW - badgeW - 22;
        if (numPos === 'bottom-left') x = 22;
        page.drawImage(embeddedNum, {
          x,
          y: 14,
          width: badgeW,
          height: badgeH,
        });
      }
    }

    if (i % 15 === 0 || i === copiedPages.length - 1) {
      onProgress({
        percent: Math.round(((i + 1) / copiedPages.length) * 100),
        label: `جاري حفظ الصفحة ${i + 1} من ${copiedPages.length}...`,
      });
      await yieldToMain();
    }
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'تم حفظ التعديلات بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
  };
}

// =========================================================================
// TOOL 6: MERGE MULTIPLE PDFS (دمج عدة ملفات PDF)
// =========================================================================

export async function mergeMultiplePdfs(filesList, onProgress = () => {}) {
  if (!Array.isArray(filesList) || filesList.length === 0) {
    throw new Error('empty pdf: 0 pages');
  }

  const outPdf = await PDFDocument.create();
  const totalFiles = filesList.length;

  for (let i = 0; i < totalFiles; i++) {
    const entry = filesList[i];
    onProgress({
      percent: Math.round((i / totalFiles) * 100),
      label: `جاري دمج الملف ${i + 1} من ${totalFiles}: ${entry.name}...`,
    });
    await yieldToMain();

    const srcPdf = await PDFDocument.load(entry.bytes, { ignoreEncryption: false });
    const count = srcPdf.getPageCount();
    if (count > 0) {
      const indices = Array.from({ length: count }, (_, idx) => idx);
      const copied = await outPdf.copyPages(srcPdf, indices);
      for (let p = 0; p < copied.length; p++) {
        outPdf.addPage(copied[p]);
        if (p > 0 && p % 40 === 0) await yieldToMain();
      }
    }
  }

  if (outPdf.getPageCount() === 0) {
    throw new Error('empty pdf: 0 pages');
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'تم دمج جميع الملفات بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
  };
}

// =========================================================================
// TOOL 7: IMAGES TO PDF (تحويل الصور إلى PDF)
// =========================================================================

export async function createPdfFromImages(imageEntries, options = {}, onProgress = () => {}) {
  const {
    pageSize = 'A4', // 'A4' | 'A5' | 'original'
    marginMode = 'standard', // 'none' | 'standard'
  } = options;

  if (!Array.isArray(imageEntries) || imageEntries.length === 0) {
    throw new Error('empty pdf: 0 pages');
  }

  const outPdf = await PDFDocument.create();
  const margin = marginMode === 'standard' ? 36 : 0;

  for (let i = 0; i < imageEntries.length; i++) {
    const item = imageEntries[i];
    onProgress({
      percent: Math.round((i / imageEntries.length) * 100),
      label: `جاري تحويل الصورة ${i + 1} من ${imageEntries.length}...`,
    });
    await yieldToMain();

    const isJpeg =
      item.mimeType === 'image/jpeg' || item.mimeType === 'image/jpg';
    const embeddedImage = isJpeg
      ? await outPdf.embedJpg(item.bytes)
      : await outPdf.embedPng(item.bytes);

    const imgW = embeddedImage.width;
    const imgH = embeddedImage.height;

    let pageW;
    let pageH;
    if (pageSize === 'original') {
      pageW = imgW + margin * 2;
      pageH = imgH + margin * 2;
    } else if (pageSize === 'A5') {
      [pageW, pageH] = PAGE_SIZES.A5_PORTRAIT;
    } else {
      [pageW, pageH] = PAGE_SIZES.A4_PORTRAIT;
    }

    const page = outPdf.addPage([pageW, pageH]);
    const availW = Math.max(1, pageW - margin * 2);
    const availH = Math.max(1, pageH - margin * 2);
    const scale = Math.min(availW / imgW, availH / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const drawX = (pageW - drawW) / 2;
    const drawY = (pageH - drawH) / 2;

    page.drawImage(embeddedImage, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });
  }

  const outBytes = await outPdf.save();
  onProgress({ percent: 100, label: 'تم تحويل الصور إلى PDF بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
  };
}

// =========================================================================
// TOOL 4B: 4-IN-1 MERGER (دمج 4 صفحات في ورقة واحدة 2×2)
// =========================================================================

export async function createFourInOnePdf(bytes, options = {}, onProgress = () => {}) {
  const {
    direction = 'rtl', // 'rtl' => [1 top-right, 2 top-left, 3 bottom-right, 4 bottom-left]
    paperSize = 'A4', // 'A4' | 'A3' | 'A5'
    showDivider = false,
    marginMode = 'small', // 'none' | 'small' | 'medium'
  } = options;

  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  const outPdf = await PDFDocument.create();
  let sheetW;
  let sheetH;
  if (paperSize === 'A3') {
    [sheetW, sheetH] = PAGE_SIZES.A3_LANDSCAPE;
  } else if (paperSize === 'A5') {
    [sheetW, sheetH] = PAGE_SIZES.A5_LANDSCAPE;
  } else {
    [sheetW, sheetH] = PAGE_SIZES.A4_LANDSCAPE;
  }

  const halfW = sheetW / 2;
  const halfH = sheetH / 2;
  const marginMap = { none: 0, small: 10, medium: 20 };
  const margin = marginMap[marginMode] ?? 10;

  const totalOutputSheets = Math.ceil(totalPages / 4);

  const slots =
    direction === 'rtl'
      ? [
          { x: halfW, y: halfH }, // Page 1: top-right
          { x: 0, y: halfH }, // Page 2: top-left
          { x: halfW, y: 0 }, // Page 3: bottom-right
          { x: 0, y: 0 }, // Page 4: bottom-left
        ]
      : [
          { x: 0, y: halfH }, // Page 1: top-left
          { x: halfW, y: halfH }, // Page 2: top-right
          { x: 0, y: 0 }, // Page 3: bottom-left
          { x: halfW, y: 0 }, // Page 4: bottom-right
        ];

  for (let sheetIdx = 0; sheetIdx < totalOutputSheets; sheetIdx++) {
    const outPage = outPdf.addPage([sheetW, sheetH]);
    for (let k = 0; k < 4; k++) {
      const pageIdx = sheetIdx * 4 + k;
      if (pageIdx >= totalPages) break;
      const srcPage = srcPdf.getPage(pageIdx);
      const box = srcPage.getCropBox() || srcPage.getMediaBox();
      const emb = await outPdf.embedPage(srcPage, {
        left: box.x,
        bottom: box.y,
        right: box.x + box.width,
        top: box.y + box.height,
      });
      drawEmbeddedInSlot(outPage, emb, slots[k].x, slots[k].y, halfW, halfH, margin);
    }

    if (showDivider) {
      const inset = Math.max(10, margin);
      outPage.drawLine({
        start: { x: halfW, y: inset },
        end: { x: halfW, y: sheetH - inset },
        thickness: 0.7,
        color: rgb(0.76, 0.8, 0.85),
      });
      outPage.drawLine({
        start: { x: inset, y: halfH },
        end: { x: sheetW - inset, y: halfH },
        thickness: 0.7,
        color: rgb(0.76, 0.8, 0.85),
      });
    }

    if (sheetIdx % 4 === 0 || sheetIdx === totalOutputSheets - 1) {
      onProgress({
        percent: Math.round(((sheetIdx + 1) / totalOutputSheets) * 100),
        label: `جاري دمج الورقة ${sheetIdx + 1} من ${totalOutputSheets}...`,
      });
      await yieldToMain();
    }
  }

  const outBytes = await outPdf.save({ useObjectStreams: true });
  onProgress({ percent: 100, label: 'اكتمل دمج الصفحات (4 في 1) بنجاح!' });

  return {
    bytes: outBytes,
    outputPageCount: outPdf.getPageCount(),
  };
}

// =========================================================================
// TOOL 3C: LOSSLESS MARGIN TRIMMER (قص الهوامش البيضاء بدون فقدان الجودة)
// =========================================================================

const TRIM_MM_TO_PT = 2.83464567;

/**
 * Transforms visual margins (top, bottom, left, right in pt) into raw PDF
 * coordinate-space margins for a given normalized /Rotate angle (0, 90, 180, 270).
 */
export function mapVisualMarginsToPdfBox(visualMargins, rotation) {
  const { top, bottom, left, right } = visualMargins;
  const rot = ((rotation % 360) + 360) % 360;
  if (rot === 90) {
    // Visual top = raw left, visual right = raw top, visual bottom = raw right, visual left = raw bottom
    return { rawLeft: top, rawTop: right, rawRight: bottom, rawBottom: left };
  }
  if (rot === 180) {
    return { rawLeft: right, rawRight: left, rawTop: bottom, rawBottom: top };
  }
  if (rot === 270) {
    return { rawLeft: bottom, rawTop: left, rawRight: top, rawBottom: right };
  }
  return { rawLeft: left, rawRight: right, rawTop: top, rawBottom: bottom };
}

export async function trimPdfMargins(bytes, options = {}, onProgress = () => {}) {
  const {
    unit = 'mm', // 'mm' | 'percent'
    top = 0,
    bottom = 0,
    left = 0,
    right = 0,
    pageScope = 'all', // 'all' | 'range'
    pageRange = '',
  } = options;

  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = pdfDoc.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  let targetIndices;
  if (pageScope === 'range' && pageRange.trim()) {
    const parsed = parsePageRange(pageRange, totalPages);
    if (parsed.pages.length === 0) {
      throw new Error('نطاق الصفحات المحدد غير صالح.');
    }
    targetIndices = new Set(parsed.pages.map((p) => p - 1));
  } else {
    targetIndices = new Set(Array.from({ length: totalPages }, (_, i) => i));
  }

  let croppedCount = 0;

  for (let i = 0; i < totalPages; i++) {
    if (targetIndices.has(i)) {
      const page = pdfDoc.getPage(i);
      const box = page.getCropBox() || page.getMediaBox();
      const rotation = getNormalizedRotation(page);
      const isSwapped = rotation === 90 || rotation === 270;
      const visualW = isSwapped ? box.height : box.width;
      const visualH = isSwapped ? box.width : box.height;

      const visTop =
        unit === 'percent' ? (Math.max(0, Number(top) || 0) / 100) * visualH : Math.max(0, Number(top) || 0) * TRIM_MM_TO_PT;
      const visBottom =
        unit === 'percent' ? (Math.max(0, Number(bottom) || 0) / 100) * visualH : Math.max(0, Number(bottom) || 0) * TRIM_MM_TO_PT;
      const visLeft =
        unit === 'percent' ? (Math.max(0, Number(left) || 0) / 100) * visualW : Math.max(0, Number(left) || 0) * TRIM_MM_TO_PT;
      const visRight =
        unit === 'percent' ? (Math.max(0, Number(right) || 0) / 100) * visualW : Math.max(0, Number(right) || 0) * TRIM_MM_TO_PT;

      const raw = mapVisualMarginsToPdfBox(
        { top: visTop, bottom: visBottom, left: visLeft, right: visRight },
        rotation
      );

      // Safeguard: preserve at least 36pt (~12.7mm) on each axis
      const minAxis = 36;
      const safeLeft = Math.min(raw.rawLeft, Math.max(0, box.width - minAxis));
      const safeRight = Math.min(raw.rawRight, Math.max(0, box.width - safeLeft - minAxis));
      const safeBottom = Math.min(raw.rawBottom, Math.max(0, box.height - minAxis));
      const safeTop = Math.min(raw.rawTop, Math.max(0, box.height - safeBottom - minAxis));

      const newX = box.x + safeLeft;
      const newY = box.y + safeBottom;
      const newW = Math.max(minAxis, box.width - safeLeft - safeRight);
      const newH = Math.max(minAxis, box.height - safeBottom - safeTop);

      page.setCropBox(newX, newY, newW, newH);
      page.setMediaBox(newX, newY, newW, newH);
      croppedCount++;
    }

    if (i % 12 === 0 || i === totalPages - 1) {
      onProgress({
        percent: Math.round(((i + 1) / totalPages) * 100),
        label: `جاري قص هوامش الصفحة ${i + 1} من ${totalPages}...`,
      });
      await yieldToMain();
    }
  }

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress({ percent: 100, label: 'تم قص الهوامش بجودة فيكتور أصلية!' });

  return {
    bytes: outBytes,
    outputPageCount: totalPages,
    croppedCount,
  };
}

// =========================================================================
// TOOL 6: SMART CLIENT-SIDE PDF COMPRESSOR (ضغط حجم الـ PDF)
// =========================================================================

export const COMPRESSION_LEVELS = {
  balanced: {
    id: 'balanced',
    dpi: 150,
    label: 'توازن ذكي (موصى به)',
    labelEn: 'Balanced (Recommended)',
    desc: 'يُحسّن الصور إلى ~150 DPI مع الحفاظ على وضوح القراءة والمذاكرة',
    descEn: 'Optimizes embedded images to ~150 DPI JPEG while keeping PDF crisp',
    renderScale: 150 / 72,
    jpegQuality: 0.68,
    recommended: true,
  },
  maximum: {
    id: 'maximum',
    dpi: 100,
    label: 'ضغط أقصى (أصغر حجم)',
    labelEn: 'Extreme Compression',
    desc: 'أصغر حجم ممكن (~100 DPI) مثالي للمشاركة عبر واتساب وتيليجرام',
    descEn: 'Smallest possible file size (~100 DPI) ideal for WhatsApp & Telegram',
    renderScale: 100 / 72,
    jpegQuality: 0.48,
    recommended: false,
  },
  light: {
    id: 'light',
    dpi: 210,
    label: 'جودة عالية',
    labelEn: 'High Quality',
    desc: 'ضغط لطيف (~210 DPI) يحافظ على حدة الرسوم البيانية والمخططات الهندسية',
    descEn: 'Gentle optimization (~210 DPI) preserving sharp diagrams & drawings',
    renderScale: 210 / 72,
    jpegQuality: 0.84,
    recommended: false,
  },
};

/**
 * Pure safeguard decision: guarantees compressed output is NEVER larger than input.
 */
export function computeCompressionDecision(originalSize, rasterizedSize, losslessSize) {
  const candidates = [{ kind: 'original', size: originalSize }];
  if (typeof losslessSize === 'number' && losslessSize > 0) {
    candidates.push({ kind: 'lossless', size: losslessSize });
  }
  if (typeof rasterizedSize === 'number' && rasterizedSize > 0) {
    candidates.push({ kind: 'rasterized', size: rasterizedSize });
  }

  candidates.sort((a, b) => a.size - b.size);
  const winner = candidates[0];
  const savedBytes = Math.max(0, originalSize - winner.size);
  const savingsPercent =
    originalSize > 0 ? Math.round((savedBytes / originalSize) * 100) : 0;

  return {
    chosenKind: winner.kind,
    finalSize: winner.size,
    savedBytes,
    savingsPercent,
    alreadyOptimal: winner.kind === 'original' || savingsPercent <= 0,
  };
}

export async function compressPdfDocument(
  bytes,
  levelId = 'balanced',
  renderPageToJpegFn,
  onProgress = () => {},
  options = {}
) {
  const aliasMap = { extreme: 'maximum', high: 'light' };
  const resolvedId = aliasMap[levelId] || levelId;
  const level = COMPRESSION_LEVELS[resolvedId] || COMPRESSION_LEVELS.balanced;
  const signal = options?.signal;
  const originalBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const originalSize = originalBytes.byteLength;

  const checkCancelled = () => {
    if (signal?.aborted) {
      const err = new Error('COMPRESSION_CANCELLED');
      err.code = 'COMPRESSION_CANCELLED';
      throw err;
    }
  };

  checkCancelled();
  // Step 1: Attempt lossless structural optimization via pdf-lib object streams
  onProgress({ percent: 5, label: 'جاري تحليل بنية الملف...' });
  const srcPdf = await PDFDocument.load(originalBytes, { ignoreEncryption: false });
  const pageCount = srcPdf.getPageCount();
  if (pageCount <= 0) throw new Error('empty pdf: 0 pages');

  checkCancelled();
  const losslessDoc = await PDFDocument.create();
  const copied = await losslessDoc.copyPages(
    srcPdf,
    Array.from({ length: pageCount }, (_, i) => i)
  );
  copied.forEach((p) => losslessDoc.addPage(p));
  const losslessBytes = await losslessDoc.save({ useObjectStreams: true });

  // Step 2: Re-encode pages via Canvas JPEG if renderer is provided
  let rasterizedBytes = null;
  if (typeof renderPageToJpegFn === 'function') {
    const outPdf = await PDFDocument.create();

    for (let i = 0; i < pageCount; i++) {
      checkCancelled();
      onProgress({
        percent: Math.min(92, Math.round(10 + ((i + 1) / pageCount) * 82)),
        label: `جاري ضغط صفحة ${i + 1} من ${pageCount}...`,
      });
      await yieldToMain();
      checkCancelled();

      const rendered = await renderPageToJpegFn(i + 1, {
        scale: level.renderScale,
        quality: level.jpegQuality,
      });

      if (rendered?.jpegBytes) {
        const embedded = await outPdf.embedJpg(rendered.jpegBytes);
        const page = outPdf.addPage([rendered.pageWidthPt, rendered.pageHeightPt]);
        page.drawImage(embedded, {
          x: 0,
          y: 0,
          width: rendered.pageWidthPt,
          height: rendered.pageHeightPt,
        });
      }
    }

    checkCancelled();
    if (outPdf.getPageCount() === pageCount) {
      rasterizedBytes = await outPdf.save({ useObjectStreams: true });
    }
  }

  checkCancelled();
  onProgress({ percent: 96, label: 'جاري التحقق من أصغر حجم ممكن...' });

  const decision = computeCompressionDecision(
    originalSize,
    rasterizedBytes ? rasterizedBytes.byteLength : null,
    losslessBytes.byteLength
  );

  let finalBytes = originalBytes;
  if (decision.chosenKind === 'rasterized' && rasterizedBytes) {
    finalBytes = rasterizedBytes;
  } else if (decision.chosenKind === 'lossless') {
    finalBytes = losslessBytes;
  }

  onProgress({ percent: 100, label: 'اكتملت عملية الضغط!' });

  return {
    bytes: finalBytes,
    pageCount,
    originalSize,
    compressedSize: finalBytes.byteLength,
    savedBytes: decision.savedBytes,
    savingsPercent: decision.savingsPercent,
    chosenKind: decision.chosenKind,
    alreadyOptimal: decision.alreadyOptimal,
  };
}

// =========================================================================
// TOOL: ODD / EVEN DUPLEX SPLITTER (فصل الصفحات الفردية والزوجية)
// =========================================================================

export async function splitOddEvenPdf(bytes, options = {}, onProgress = () => {}) {
  const { reverseEven = false, equalizeWithBlank = true } = options;
  const srcPdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
  const totalPages = srcPdf.getPageCount();
  if (totalPages <= 0) throw new Error('empty pdf: 0 pages');

  onProgress({ percent: 15, label: 'جاري فرز الصفحات الفردية والزوجية...' });

  const oddIndices = [];
  const evenIndices = [];
  for (let i = 0; i < totalPages; i++) {
    if (i % 2 === 0) oddIndices.push(i);
    else evenIndices.push(i);
  }
  if (reverseEven && evenIndices.length > 1) {
    evenIndices.reverse();
  }

  const isOddTotalPages = totalPages % 2 === 1;
  const shouldAppendBlank = Boolean(equalizeWithBlank) && isOddTotalPages;
  let blankWidth = 595.28;
  let blankHeight = 841.89;
  if (shouldAppendBlank) {
    const lastSize = srcPdf.getPage(totalPages - 1).getSize();
    blankWidth = lastSize.width;
    blankHeight = lastSize.height;
  }

  const oddPdf = await PDFDocument.create();
  if (oddIndices.length > 0) {
    const copiedOdd = await oddPdf.copyPages(srcPdf, oddIndices);
    copiedOdd.forEach((p) => oddPdf.addPage(p));
  }
  onProgress({ percent: 55, label: 'جاري تجهيز ملف الصفحات الفردية...' });
  await yieldToMain();
  const oddBytes = oddIndices.length > 0 ? await oddPdf.save() : null;

  let evenBytes = null;
  const shouldCreateEvenPdf = evenIndices.length > 0 || shouldAppendBlank;
  if (shouldCreateEvenPdf) {
    const evenPdf = await PDFDocument.create();
    if (shouldAppendBlank && reverseEven) {
      evenPdf.addPage([blankWidth, blankHeight]);
    }
    if (evenIndices.length > 0) {
      const copiedEven = await evenPdf.copyPages(srcPdf, evenIndices);
      copiedEven.forEach((p) => evenPdf.addPage(p));
    }
    if (shouldAppendBlank && !reverseEven) {
      evenPdf.addPage([blankWidth, blankHeight]);
    }
    onProgress({ percent: 85, label: 'جاري تجهيز ملف الصفحات الزوجية...' });
    await yieldToMain();
    evenBytes = await evenPdf.save();
  }

  const evenPageCount = evenIndices.length + (shouldAppendBlank ? 1 : 0);
  onProgress({ percent: 100, label: 'تم فصل الصفحات الفردية والزوجية بنجاح!' });

  return {
    totalPages,
    oddBytes,
    oddPageCount: oddIndices.length,
    evenBytes,
    evenPageCount,
    reversedEven: Boolean(reverseEven),
    addedBlankPage: shouldAppendBlank,
    blankPosition: shouldAppendBlank ? (reverseEven ? 'start' : 'end') : null,
  };
}


