import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import {
  PT_PER_MM,
  getValidTargetSizes,
  detectIsoSheet,
  computeGridTiles,
  formatGridSummaryArabic,
  computeFloatingFrameRatio,
  clampFloatingFrame,
  visualNormRectToRawPdfClip,
  generateSlicedSheetPdf,
  generateSlicedSheetZip,
} from './sheetSlicerEngine.js';

async function createSheetPdf(widthMm, heightMm, rotationAngle = 0) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([widthMm * PT_PER_MM, heightMm * PT_PER_MM]);
  if (rotationAngle) {
    page.setRotation(degrees(rotationAngle));
  }
  page.drawRectangle({
    x: 20,
    y: 20,
    width: Math.max(10, widthMm * PT_PER_MM - 40),
    height: Math.max(10, heightMm * PT_PER_MM - 40),
    borderWidth: 2,
    borderColor: rgb(0.85, 0.26, 0.15),
  });
  return await doc.save();
}

test('ISO Series strict isolation & hierarchy filtering', () => {
  assert.deepEqual(
    getValidTargetSizes('A0').map((s) => s.id),
    ['A1', 'A2', 'A3', 'A4', 'A5']
  );
  assert.deepEqual(
    getValidTargetSizes('A2').map((s) => s.id),
    ['A3', 'A4', 'A5']
  );
  assert.deepEqual(
    getValidTargetSizes('B0').map((s) => s.id),
    ['B1', 'B2', 'B3', 'B4', 'B5']
  );
  assert.deepEqual(
    getValidTargetSizes('B1').map((s) => s.id),
    ['B2', 'B3', 'B4', 'B5']
  );
  // Never mix A and B
  assert.ok(getValidTargetSizes('A1').every((s) => s.series === 'A'));
  assert.ok(getValidTargetSizes('B2').every((s) => s.series === 'B'));
});

test('Smart auto-detection identifies ISO series, size, and orientation from PDF points', () => {
  const a0Land = detectIsoSheet(1189 * PT_PER_MM, 841 * PT_PER_MM);
  assert.equal(a0Land.series, 'A');
  assert.equal(a0Land.sourceSizeId, 'A0');
  assert.equal(a0Land.isLandscape, true);

  const b1Port = detectIsoSheet(707 * PT_PER_MM, 1000 * PT_PER_MM);
  assert.equal(b1Port.series, 'B');
  assert.equal(b1Port.sourceSizeId, 'B1');
  assert.equal(b1Port.isLandscape, false);
});

test('Mode A: Full Grid Tiling formula matches exact ISO steps for Landscape and Portrait', () => {
  // Landscape A0 -> A1 (2x1=2), A2 (2x2=4), A3 (4x2=8), A4 (4x4=16), A5 (8x4=32)
  assert.deepEqual(
    [
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A1', isLandscape: true }),
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A2', isLandscape: true }),
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A3', isLandscape: true }),
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A4', isLandscape: true }),
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A5', isLandscape: true }),
    ].map((g) => [g.cols, g.rows, g.totalTiles, g.tileIsLandscape]),
    [
      [2, 1, 2, false],
      [2, 2, 4, true],
      [4, 2, 8, false],
      [4, 4, 16, true],
      [8, 4, 32, false],
    ]
  );

  // Portrait A0 -> A1 (1x2=2), A2 (2x2=4), A3 (2x4=8), A4 (4x4=16), A5 (4x8=32)
  assert.deepEqual(
    [
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A1', isLandscape: false }),
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A3', isLandscape: false }),
      computeGridTiles({ sourceSizeId: 'A0', targetSizeId: 'A5', isLandscape: false }),
    ].map((g) => [g.cols, g.rows, g.totalTiles, g.tileIsLandscape]),
    [
      [1, 2, 2, true],
      [2, 4, 8, true],
      [4, 8, 32, true],
    ]
  );

  // RTL reading order puts tile 1 at top-right (row 0, col cols-1)
  const rtlA4 = computeGridTiles({
    sourceSizeId: 'A0',
    targetSizeId: 'A4',
    isLandscape: true,
    readingOrder: 'rtl',
  });
  assert.equal(rtlA4.tiles[0].row, 0);
  assert.equal(rtlA4.tiles[0].col, 3);
  assert.equal(rtlA4.tiles[0].normX, 0.75);
  assert.equal(rtlA4.tiles[0].normY, 0);
  assert.equal(rtlA4.tiles[0].normW, 0.25);
  assert.equal(rtlA4.tiles[0].normH, 0.25);
  assert.equal(
    formatGridSummaryArabic(rtlA4),
    'سيتم تقسيم A0 إلى 16 ورقة A4 (شبكة 4×4) بدون هوامش'
  );

  // Overlap expands interior edges without exceeding [0, 1]
  const withOverlap = computeGridTiles({
    sourceSizeId: 'A0',
    targetSizeId: 'A2',
    isLandscape: true,
    overlapMm: 10,
    readingOrder: 'ltr',
  });
  assert.equal(withOverlap.tiles[0].normX, 0);
  assert.ok(withOverlap.tiles[0].normW > 0.5);
  assert.ok(withOverlap.tiles[1].normX < 0.5);
});

test('Mode B: Floating true-scale crop ratio and boundary clamping', () => {
  // A4 portrait (210x297) on A0 landscape (1189x841)
  const r = computeFloatingFrameRatio({
    sourceSizeId: 'A0',
    sourceIsLandscape: true,
    targetSizeId: 'A4',
    cropOrientation: 'portrait',
  });
  assert.ok(Math.abs(r.ratioW - 210 / 1189) < 1e-6);
  assert.ok(Math.abs(r.ratioH - 297 / 841) < 1e-6);
  assert.equal(r.fitsWithinSource, true);

  // Clamping keeps frame strictly inside sheet bounds
  const clamped = clampFloatingFrame(0.95, -0.2, r.ratioW, r.ratioH);
  assert.ok(Math.abs(clamped.normX - (1 - r.ratioW)) < 1e-6);
  assert.equal(clamped.normY, 0);
});

test('Coordinate conversion maps visual top-left rects accurately across all rotations (0, 90, 180, 270)', () => {
  const box = { x: 0, y: 0, width: 1000, height: 2000 };
  const topLeftQuarter = { normX: 0, normY: 0, normW: 0.5, normH: 0.25 };

  // rot 0: visual top-left => raw left=0..500, top=2000, bottom=1500
  const c0 = visualNormRectToRawPdfClip(box, 0, topLeftQuarter);
  assert.deepEqual(c0.boundingBox, { left: 0, bottom: 1500, right: 500, top: 2000 });
  assert.equal(c0.pageWidth, 500);
  assert.equal(c0.pageHeight, 500);

  // rot 90 (90° CW): visual size is 2000w x 1000h; top-left 50%w x 25%h => 1000w x 250h
  const c90 = visualNormRectToRawPdfClip(box, 90, topLeftQuarter);
  assert.deepEqual(c90.boundingBox, { left: 0, bottom: 0, right: 250, top: 1000 });
  assert.equal(c90.pageWidth, 1000);
  assert.equal(c90.pageHeight, 250);

  // rot 180: visual top-left => raw right-bottom corner
  const c180 = visualNormRectToRawPdfClip(box, 180, topLeftQuarter);
  assert.deepEqual(c180.boundingBox, { left: 500, bottom: 0, right: 1000, top: 500 });
  assert.equal(c180.pageWidth, 500);
  assert.equal(c180.pageHeight, 500);

  // rot 270 (90° CCW): visual size is 2000w x 1000h; top-left 50%w x 25%h => 1000w x 250h
  const c270 = visualNormRectToRawPdfClip(box, 270, topLeftQuarter);
  assert.deepEqual(c270.boundingBox, { left: 750, bottom: 1000, right: 1000, top: 2000 });
  assert.equal(c270.pageWidth, 1000);
  assert.equal(c270.pageHeight, 250);
});

test('Lossless pdf-lib vector slicing produces exact 1:1 A4 tiles from A0 sheet and valid ZIP', async () => {
  const a0Bytes = await createSheetPdf(1189, 841, 0);
  const grid = computeGridTiles({
    sourceSizeId: 'A0',
    targetSizeId: 'A4',
    isLandscape: true,
    overlapMm: 0,
    readingOrder: 'rtl',
  });

  const jobs = [{ pageIndex: 0, regions: grid.tiles }];
  const pdfResult = await generateSlicedSheetPdf(a0Bytes, jobs);
  assert.equal(pdfResult.outputPageCount, 16);

  const outDoc = await PDFDocument.load(pdfResult.bytes);
  const firstTileSize = outDoc.getPage(0).getSize();
  // 1189 / 4 = 297.25mm, 841 / 4 = 210.25mm (exact landscape A4)
  assert.ok(Math.abs(firstTileSize.width / PT_PER_MM - 297.25) < 0.1);
  assert.ok(Math.abs(firstTileSize.height / PT_PER_MM - 210.25) < 0.1);

  const zipResult = await generateSlicedSheetZip(a0Bytes, jobs, 'مخطط_الدور_الأرضي', 'A4');
  const zip = await JSZip.loadAsync(zipResult.bytes);
  assert.equal(Object.keys(zip.files).length, 16);
  assert.equal(zipResult.zipName, 'مخطط_الدور_الأرضي_A4_شرائح.zip');
});

test('Rotated source sheet (/Rotate 90) slices cleanly with upright output dimensions', async () => {
  // Raw portrait 841x1189 with /Rotate 90 => visually A0 landscape 1189x841
  const rotBytes = await createSheetPdf(841, 1189, 90);
  const grid = computeGridTiles({
    sourceSizeId: 'A0',
    targetSizeId: 'A1',
    isLandscape: true,
  });
  const res = await generateSlicedSheetPdf(rotBytes, [{ pageIndex: 0, regions: grid.tiles }]);
  assert.equal(res.outputPageCount, 2);

  const doc = await PDFDocument.load(res.bytes);
  const p0 = doc.getPage(0).getSize();
  // A0 landscape split into 2 A1 portraits: width = 1189/2 = 594.5mm, height = 841mm
  assert.ok(Math.abs(p0.width / PT_PER_MM - 594.5) < 0.2);
  assert.ok(Math.abs(p0.height / PT_PER_MM - 841) < 0.2);
});
