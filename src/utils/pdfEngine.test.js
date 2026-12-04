import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, rgb } from 'pdf-lib';
import {
  normalizeChunkSize,
  computeSplitPlan,
  buildSplitFileNames,
  formatPreSplitSummary,
  splitPdfForDuplex,
  cropDoubleSpreadPdf,
  computeBookletSheets,
  createBookletPdf,
  createTwoInOnePdf,
  parsePageRange,
  applyPageEdits,
  mergeMultiplePdfs,
} from './pdfEngine.js';

async function makeSamplePdf(pageSizes) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageSizes.length; i++) {
    const [w, h] = pageSizes[i];
    const page = doc.addPage([w, h]);
    page.drawRectangle({
      x: 10,
      y: 10,
      width: Math.max(10, w - 20),
      height: Math.max(10, h - 20),
      color: rgb(0.95, 0.95, 0.95),
    });
  }
  return await doc.save();
}

test('Tool 1: normalizeChunkSize enforces even integers >= 2', () => {
  assert.deepEqual(normalizeChunkSize(50), { value: 50, corrected: false, note: '' });
  assert.equal(normalizeChunkSize(49).value, 50);
  assert.equal(normalizeChunkSize(49).corrected, true);
  assert.equal(normalizeChunkSize(1).value, 2);
  assert.equal(normalizeChunkSize(-5).value, 2);
  assert.equal(normalizeChunkSize('abc').value, 2);
  assert.equal(normalizeChunkSize('٢٥').value, 26);
});

test('Tool 1: Verification Case A — 11 pages, chunk 50, Blank ON, Reverse ON', () => {
  const plan = computeSplitPlan(11, 50, true, true);
  assert.equal(plan.chunks.length, 1);
  const c = plan.chunks[0];
  assert.deepEqual(
    c.oddIndices.map((idx) => idx + 1),
    [1, 3, 5, 7, 9, 11]
  );
  assert.deepEqual(
    c.evenItems.map((item) => (item.type === 'blank' ? 'BLANK' : item.index + 1)),
    ['BLANK', 10, 8, 6, 4, 2]
  );
  assert.equal(c.hasBlankPage, true);
});

test('Tool 1: Verification Case B — 69 pages, chunk 50, Blank ON, Reverse OFF', async () => {
  const sizes = Array.from({ length: 69 }, (_, i) => (i === 68 ? [420, 610] : [595, 842]));
  const bytes = await makeSamplePdf(sizes);
  const result = await splitPdfForDuplex(bytes, 'كتاب_الفيزياء.pdf', {
    chunkSize: 50,
    addBlankPage: true,
    reverseEven: false,
  });

  assert.equal(result.chunks.length, 2);
  assert.equal(result.zipName, 'كتاب_الفيزياء_مقسم.zip');

  // Chunk 1: pages 1-50 -> 25 odd, 25 even
  assert.equal(result.chunks[0].oddCount, 25);
  assert.equal(result.chunks[0].evenCount, 25);
  assert.equal(result.chunks[0].hasBlankPage, false);
  assert.equal(result.chunks[0].oddName, 'كتاب_الفيزياء_فردي 1.pdf');
  assert.equal(result.chunks[0].evenName, 'كتاب_الفيزياء_زوجي 1.pdf');

  // Chunk 2: pages 51-69 -> 10 odd, 10 even with blank page matching page 69 size [420, 610]
  assert.equal(result.chunks[1].oddCount, 10);
  assert.equal(result.chunks[1].evenCount, 10);
  assert.equal(result.chunks[1].hasBlankPage, true);
  assert.equal(result.chunks[1].oddName, 'كتاب_الفيزياء_فردي 2.pdf');
  assert.equal(result.chunks[1].evenName, 'كتاب_الفيزياء_زوجي 2.pdf');

  const even2Doc = await PDFDocument.load(result.chunks[1].evenBytes);
  assert.equal(even2Doc.getPageCount(), 10);
  const lastBlank = even2Doc.getPage(9).getSize();
  assert.equal(Math.round(lastBlank.width), 420);
  assert.equal(Math.round(lastBlank.height), 610);

  const summary = formatPreSplitSummary(result.plan);
  assert.ok(summary.includes('69 صفحة'));
  assert.ok(summary.includes('قسمين'));
  assert.ok(summary.includes('1 صفحة فارغة'));
});

test('Tool 1: Edge Case — 1-page PDF with Blank OFF has no Even PDF', async () => {
  const bytes = await makeSamplePdf([[595, 842]]);
  const result = await splitPdfForDuplex(bytes, 'ورقة.pdf', {
    chunkSize: 50,
    addBlankPage: false,
    reverseEven: false,
  });

  assert.equal(result.chunks.length, 1);
  assert.equal(result.chunks[0].oddCount, 1);
  assert.equal(result.chunks[0].evenCount, 0);
  assert.equal(result.chunks[0].evenBytes, null);
  assert.equal(result.chunks[0].oddName, 'ورقة_فردي.pdf');
  assert.equal(result.chunks[0].evenName, 'ورقة_زوجي.pdf');
});

test('Tool 1: Single chunk vs multi chunk file naming', () => {
  assert.deepEqual(buildSplitFileNames('ملخص.pdf', 1, 1), {
    oddName: 'ملخص_فردي.pdf',
    evenName: 'ملخص_زوجي.pdf',
  });
  assert.deepEqual(buildSplitFileNames('ملخص.pdf', 2, 3), {
    oddName: 'ملخص_فردي 2.pdf',
    evenName: 'ملخص_زوجي 2.pdf',
  });
});

test('Tool 2: Double-page spread cutter protects portrait covers and clips spreads accurately', async () => {
  // Page 1: Portrait cover [500, 700]; Page 2: Landscape spread [1000, 700]
  const bytes = await makeSamplePdf([
    [500, 700],
    [1000, 700],
  ]);

  const res = await cropDoubleSpreadPdf(bytes, {
    direction: 'rtl',
    protectPortrait: true,
    splitPercent: 40, // Left half = 400w, Right half = 600w
  });

  assert.equal(res.keptIntactCount, 1);
  assert.equal(res.croppedCount, 1);
  assert.equal(res.outputPageCount, 3);

  const outDoc = await PDFDocument.load(res.bytes);
  // Page 0: intact cover (500 x 700)
  assert.equal(Math.round(outDoc.getPage(0).getSize().width), 500);
  // RTL: Page 1 is RIGHT half (600 x 700), Page 2 is LEFT half (400 x 700)
  assert.equal(Math.round(outDoc.getPage(1).getSize().width), 600);
  assert.equal(Math.round(outDoc.getPage(2).getSize().width), 400);
});

test('Tool 3: Saddle-stitch booklet imposition matches exact 8-page RTL & LTR specification', async () => {
  const rtl = computeBookletSheets(8, 'rtl');
  assert.equal(rtl.sheets.length, 2);
  assert.deepEqual(rtl.sheets[0].front, { left: 1, right: 8 });
  assert.deepEqual(rtl.sheets[0].back, { left: 7, right: 2 });
  assert.deepEqual(rtl.sheets[1].front, { left: 3, right: 6 });
  assert.deepEqual(rtl.sheets[1].back, { left: 5, right: 4 });

  const ltr = computeBookletSheets(8, 'ltr');
  assert.deepEqual(ltr.sheets[0].front, { left: 8, right: 1 });
  assert.deepEqual(ltr.sheets[0].back, { left: 2, right: 7 });
  assert.deepEqual(ltr.sheets[1].front, { left: 6, right: 3 });
  assert.deepEqual(ltr.sheets[1].back, { left: 4, right: 5 });

  // 5 pages -> pads to 8 (3 blanks), creates 4 landscape sides
  const bytes5 = await makeSamplePdf(Array.from({ length: 5 }, () => [595, 842]));
  const booklet = await createBookletPdf(bytes5, { direction: 'rtl', paperSize: 'A4' });
  assert.equal(booklet.outputPageCount, 4);
  assert.equal(booklet.blankPagesAdded, 3);
});

test('Tool 4: 2-in-1 merger creates landscape sheets cleanly', async () => {
  const bytes5 = await makeSamplePdf(Array.from({ length: 5 }, () => [595, 842]));
  const res = await createTwoInOnePdf(bytes5, {
    direction: 'rtl',
    paperSize: 'A4',
    showDivider: true,
    marginMode: 'small',
  });
  assert.equal(res.outputPageCount, 3);
});

test('Tool 5: Page range parser supports Arabic numerals/commas and applyPageEdits rotates/reorders', async () => {
  const parsed = parsePageRange('1-3، ٥, 8-7, 99', 10);
  assert.deepEqual(parsed.pages, [1, 2, 3, 5, 7, 8]);
  assert.deepEqual(parsed.invalidTokens, ['99']);

  const bytes4 = await makeSamplePdf([
    [300, 400],
    [350, 400],
    [400, 400],
    [450, 400],
  ]);
  const edited = await applyPageEdits(bytes4, [
    { originalIndex: 3, rotationOffset: 90, deleted: false },
    { originalIndex: 1, rotationOffset: 0, deleted: true },
    { originalIndex: 0, rotationOffset: 0, deleted: false },
  ]);
  assert.equal(edited.outputPageCount, 2);
  const outDoc = await PDFDocument.load(edited.bytes);
  assert.equal(outDoc.getPage(0).getRotation().angle, 90);
  assert.equal(Math.round(outDoc.getPage(0).getSize().width), 450);
  assert.equal(Math.round(outDoc.getPage(1).getSize().width), 300);
});

test('Tool 6: Merge multiple PDFs preserves exact page counts and order', async () => {
  const a = await makeSamplePdf([[300, 400], [300, 400], [300, 400]]);
  const b = await makeSamplePdf([[500, 700], [500, 700]]);
  const merged = await mergeMultiplePdfs([
    { name: 'a.pdf', bytes: a },
    { name: 'b.pdf', bytes: b },
  ]);
  assert.equal(merged.outputPageCount, 5);
  const doc = await PDFDocument.load(merged.bytes);
  assert.equal(Math.round(doc.getPage(0).getSize().width), 300);
  assert.equal(Math.round(doc.getPage(3).getSize().width), 500);
});
