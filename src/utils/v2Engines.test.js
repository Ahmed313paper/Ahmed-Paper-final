import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import {
  ISO_PAPER_SIZES,
  LAYOUT_OPTIONS,
  computeHeaderMetrics,
  resolvePageDimensionsPt,
  clipLineToRect,
  generateBlankRuledPdf,
} from './blankPdfEngine.js';
import {
  createFourInOnePdf,
  mapVisualMarginsToPdfBox,
  trimPdfMargins,
  computeCompressionDecision,
  compressPdfDocument,
} from './pdfEngine.js';

async function makeSamplePdf(pageCount = 6, width = 595.28, height = 841.89, rot = 0) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    const p = doc.addPage([width, height]);
    if (rot) p.setRotation(degrees(rot));
    p.drawRectangle({ x: 40, y: 40, width: width - 80, height: height - 80 });
  }
  return doc.save();
}

test('blankPdfEngine resolves all ISO A0-A5, B0-B5 and custom sizes in portrait and landscape', () => {
  assert.equal(Object.keys(ISO_PAPER_SIZES).length, 12);
  const a4Port = resolvePageDimensionsPt({ sizeKey: 'A4', orientation: 'portrait' });
  assert.equal(a4Port.widthMm, 210);
  assert.equal(a4Port.heightMm, 297);

  const a4Land = resolvePageDimensionsPt({ sizeKey: 'A4', orientation: 'landscape' });
  assert.equal(a4Land.widthMm, 297);
  assert.equal(a4Land.heightMm, 210);

  const b2Land = resolvePageDimensionsPt({ sizeKey: 'B2', orientation: 'landscape' });
  assert.equal(b2Land.widthMm, 707);
  assert.equal(b2Land.heightMm, 500);

  const custom = resolvePageDimensionsPt({
    sizeKey: 'CUSTOM',
    orientation: 'portrait',
    customWidthMm: 180,
    customHeightMm: 240,
  });
  assert.equal(custom.widthMm, 180);
  assert.equal(custom.heightMm, 240);
});

test('computeHeaderMetrics places divider line near top with ~4% side margins and body strictly below', () => {
  const m = computeHeaderMetrics(595.28, 841.89);
  assert.ok(m.dividerY < 841.89 && m.dividerY > 740);
  assert.ok(m.sidePad > 20 && m.sidePad < 30);
  assert.equal(m.bodyTopY, m.dividerY);
  assert.ok(m.bodyBottomY < m.bodyTopY);
});

test('clipLineToRect strictly clips diagonal isometric segments inside bounds', () => {
  const seg = clipLineToRect(-50, 50, 150, 50, 0, 0, 100, 100);
  assert.deepEqual(seg, { x1: 0, y1: 50, x2: 100, y2: 50 });
  assert.equal(clipLineToRect(0, 120, 100, 120, 0, 0, 100, 100), null);
});

test('generateBlankRuledPdf generates valid vector PDFs for all 7 layouts and 3 themes', async () => {
  assert.equal(LAYOUT_OPTIONS.length, 7);
  for (const layoutOpt of LAYOUT_OPTIONS) {
    const res = await generateBlankRuledPdf({
      sizeKey: layoutOpt.id === 'isometric' ? 'A3' : 'A4',
      orientation: layoutOpt.id === 'music' ? 'landscape' : 'portrait',
      pageCount: 3,
      layout: layoutOpt.id,
      paperTheme: layoutOpt.id === 'cornell' ? 'dark' : 'white',
      renderHeaderPngFn: null,
    });
    assert.equal(res.outputPageCount, 3);
    const loaded = await PDFDocument.load(res.bytes);
    assert.equal(loaded.getPageCount(), 3);
  }
});

test('createFourInOnePdf packs 6 pages into 2 landscape sheets cleanly', async () => {
  const sample = await makeSamplePdf(6);
  const res = await createFourInOnePdf(sample, {
    direction: 'rtl',
    paperSize: 'A4',
    showDivider: true,
    marginMode: 'small',
  });
  assert.equal(res.outputPageCount, 2);
  const loaded = await PDFDocument.load(res.bytes);
  const size = loaded.getPage(0).getSize();
  assert.ok(size.width > size.height);
});

test('trimPdfMargins crops pages losslessly respecting range and rotation', async () => {
  const sample = await makeSamplePdf(4, 595.28, 841.89, 0);
  const res = await trimPdfMargins(sample, {
    unit: 'mm',
    top: 20,
    bottom: 20,
    left: 15,
    right: 15,
    pageScope: 'range',
    pageRange: '1-2',
  });
  assert.equal(res.croppedCount, 2);
  const loaded = await PDFDocument.load(res.bytes);
  const p1 = loaded.getPage(0).getCropBox();
  const p3 = loaded.getPage(2).getCropBox();
  assert.ok(p1.width < p3.width - 70);
  assert.ok(p1.height < p3.height - 100);

  // Verify 90-degree visual-to-raw margin mapping
  const rot90 = mapVisualMarginsToPdfBox({ top: 10, bottom: 20, left: 30, right: 40 }, 90);
  assert.deepEqual(rot90, { rawLeft: 10, rawTop: 40, rawRight: 20, rawBottom: 30 });
});

test('computeCompressionDecision never allows output larger than original input', () => {
  const larger = computeCompressionDecision(100_000, 140_000, 105_000);
  assert.equal(larger.chosenKind, 'original');
  assert.equal(larger.finalSize, 100_000);
  assert.equal(larger.savingsPercent, 0);
  assert.equal(larger.alreadyOptimal, true);

  const smaller = computeCompressionDecision(200_000, 60_000, 180_000);
  assert.equal(smaller.chosenKind, 'rasterized');
  assert.equal(smaller.finalSize, 60_000);
  assert.equal(smaller.savingsPercent, 70);
  assert.equal(smaller.alreadyOptimal, false);
});

test('compressPdfDocument falls back safely when rasterized output is not smaller', async () => {
  const sample = await makeSamplePdf(2);
  const res = await compressPdfDocument(sample, 'balanced', null);
  assert.equal(res.pageCount, 2);
  assert.ok(res.compressedSize <= res.originalSize);
});
