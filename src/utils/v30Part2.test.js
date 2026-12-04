import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

import {
  detectPdfEncryption,
  encryptPdfBytes,
  evaluatePasswordStrength,
  unlockPdfBytes,
} from './pdfSecurityEngine.js';
import {
  COMPRESSION_LEVELS,
  compressPdfDocument,
} from './pdfEngine.js';
import {
  buildIncomingRoutePlan,
  classifyIncomingFiles,
  detectIncomingFileCategory,
  setupIncomingFileRouter,
} from './incomingFileRouter.js';
import { V2_TOOLS, SCANNER_TOOL_DEF, getToolById } from './toolsRegistry.js';
import { TRANSLATIONS } from './i18n.js';
import { LOCAL_APP_VERSION } from './versionUtils.js';

async function makeSamplePdfBytes(pages = 2) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([400, 600]);
    page.drawText(`Page ${i + 1} - Ahmed Paper Test`, { x: 40, y: 520, size: 16 });
  }
  return new Uint8Array(await doc.save());
}

test('evaluatePasswordStrength scores empty, weak, fair, and strong passwords accurately', () => {
  assert.equal(evaluatePasswordStrength('').level, 'empty');
  assert.equal(evaluatePasswordStrength('1234').level, 'weak');
  assert.equal(evaluatePasswordStrength('paper123').level, 'fair');
  assert.equal(evaluatePasswordStrength('Ahmed$Paper2026!').level, 'strong');
});

test('encryptPdfBytes + detectPdfEncryption + unlockPdfBytes perform real standard PDF encryption & unlock', async () => {
  const plainBytes = await makeSamplePdfBytes(2);

  const plainCheck = await detectPdfEncryption(plainBytes);
  assert.equal(plainCheck.isEncrypted, false);
  assert.equal(plainCheck.pageCount, 2);

  const { bytes: lockedBytes, pageCount } = await encryptPdfBytes(plainBytes, {
    userPassword: 'Secret#2026',
    ownerPassword: 'Owner#2026',
    allowPrinting: true,
    allowCopying: false,
    allowModifying: false,
  });
  assert.equal(pageCount, 2);
  assert.ok(lockedBytes.byteLength > 200);

  const lockedCheck = await detectPdfEncryption(lockedBytes);
  assert.equal(lockedCheck.isEncrypted, true);
  assert.equal(lockedCheck.requiresUserPassword, true);

  await assert.rejects(
    () => unlockPdfBytes(lockedBytes, 'WrongPass999'),
    (err) => err?.code === 'WRONG_PASSWORD' || err?.message === 'WRONG_PASSWORD'
  );

  const unlocked = await unlockPdfBytes(lockedBytes, 'Secret#2026');
  assert.equal(unlocked.pageCount, 2);

  const unlockedCheck = await detectPdfEncryption(unlocked.bytes);
  assert.equal(unlockedCheck.isEncrypted, false);
  assert.equal(unlockedCheck.pageCount, 2);
});

test('COMPRESSION_LEVELS defines Balanced (~150 DPI), Extreme (~100 DPI), and High Quality (~210 DPI) & honors AbortSignal', async () => {
  assert.equal(COMPRESSION_LEVELS.balanced.dpi, 150);
  assert.equal(COMPRESSION_LEVELS.balanced.recommended, true);
  assert.equal(COMPRESSION_LEVELS.maximum.dpi, 100);
  assert.equal(COMPRESSION_LEVELS.light.dpi, 210);

  const sample = await makeSamplePdfBytes(2);

  // Never-larger safeguard when rasterizer returns null/larger
  const safeRes = await compressPdfDocument(sample, 'balanced', async () => null);
  assert.equal(safeRes.pageCount, 2);
  assert.ok(safeRes.compressedSize <= safeRes.originalSize);

  // Instant AbortSignal cancellation
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => compressPdfDocument(sample, 'balanced', async () => null, () => {}, { signal: controller.signal }),
    (err) => err?.code === 'COMPRESSION_CANCELLED' || err?.message === 'COMPRESSION_CANCELLED'
  );
});

test('Smart Incoming File Router classifies and routes PDFs, images, Office/TXT, and unsupported files', () => {
  assert.equal(detectIncomingFileCategory({ name: 'report.pdf', type: 'application/pdf' }), 'pdf');
  assert.equal(detectIncomingFileCategory({ name: 'scan.webp', type: 'image/webp' }), 'image');
  assert.equal(detectIncomingFileCategory({ name: 'notes.txt', type: 'text/plain' }), 'office');
  assert.equal(detectIncomingFileCategory({ name: 'deck.pptx', type: '' }), 'office');
  assert.equal(detectIncomingFileCategory({ name: 'archive.zip', type: 'application/zip' }), 'unsupported');

  const pdfPlan = buildIncomingRoutePlan([
    { name: 'book.pdf', type: 'application/pdf' },
    { name: 'weird.exe', type: '' },
  ]);
  assert.equal(pdfPlan.action, 'quick-open-pdf');
  assert.equal(pdfPlan.files.length, 1);
  assert.equal(pdfPlan.mixed, true);

  const imgPlan = buildIncomingRoutePlan([
    { name: 'p1.jpg', type: 'image/jpeg' },
    { name: 'p2.png', type: 'image/png' },
  ]);
  assert.equal(imgPlan.action, 'route-images-to-pdf');
  assert.equal(imgPlan.files.length, 2);
  assert.equal(imgPlan.mixed, false);

  const officePlan = buildIncomingRoutePlan([{ name: 'sheet.xlsx', type: '' }]);
  assert.equal(officePlan.action, 'route-office-converter');
  assert.equal(officePlan.files.length, 1);

  const badPlan = buildIncomingRoutePlan([{ name: 'video.mp4', type: 'video/mp4' }]);
  assert.equal(badPlan.action, 'unsupported-only');

  const buckets = classifyIncomingFiles([
    { name: 'a.pdf', type: '' },
    { name: 'b.png', type: '' },
    { name: 'c.docx', type: '' },
    { name: 'd.bin', type: '' },
  ]);
  assert.equal(buckets.pdfs.length, 1);
  assert.equal(buckets.images.length, 1);
  assert.equal(buckets.office.length, 1);
  assert.equal(buckets.unsupported.length, 1);
});

test('setupIncomingFileRouter binds Capacitor global hook and custom event and tears down cleanly', async () => {
  const listeners = new Map();
  const mockWin = {
    addEventListener(name, fn) {
      listeners.set(name, fn);
    },
    removeEventListener(name, fn) {
      if (listeners.get(name) === fn) listeners.delete(name);
    },
  };

  const received = [];
  const dispose = setupIncomingFileRouter({
    win: mockWin,
    cachesImpl: null,
    onRouteFiles: (plan, meta) => {
      received.push({ plan, meta });
    },
  });

  assert.equal(typeof mockWin.__AHMED_PAPER_RECEIVE_FILES__, 'function');
  await mockWin.__AHMED_PAPER_RECEIVE_FILES__([{ name: 'intent.pdf', type: 'application/pdf' }]);
  assert.equal(received.length, 1);
  assert.equal(received[0].plan.action, 'quick-open-pdf');
  assert.equal(received[0].meta.source, 'capacitor-intent');

  // Fire custom event
  const evtHandler = listeners.get('ahmed-paper-incoming-files');
  assert.equal(typeof evtHandler, 'function');
  evtHandler({ detail: { files: [{ name: 'photo.jpg', type: 'image/jpeg' }] } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(received.length, 2);
  assert.equal(received[1].plan.action, 'route-images-to-pdf');

  dispose();
  assert.equal(mockWin.__AHMED_PAPER_RECEIVE_FILES__, undefined);
  assert.equal(listeners.size, 0);
});

test('V3.0 Part 1/2 registry, i18n parity, and critical preservation rules remain intact', () => {
  const ids = V2_TOOLS.map((t) => t.id);
  assert.equal(V2_TOOLS.length, 7);
  assert.ok(!ids.includes('print-studio'));
  assert.ok(!ids.includes('compress-pdf'));
  assert.ok(!ids.includes('local-ocr'));
  assert.ok(!ids.includes('smart-scanner'));
  assert.ok(ids.includes('protect-pdf'));
  assert.ok(ids.includes('compare-pdf'));
  assert.ok(getToolById('protect-pdf'));
  assert.ok(getToolById('compare-pdf'));
  assert.equal(getToolById('smart-scanner')?.id, SCANNER_TOOL_DEF.id);

  // 100% Arabic / English i18n key parity
  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);

  // Official V3.0.0 release version & protected files remain intact
  assert.equal(LOCAL_APP_VERSION, '3.0.0');
  const root = process.cwd();
  assert.ok(fs.existsSync(path.join(root, 'public/version.json')));
  assert.ok(fs.existsSync(path.join(root, 'public/.well-known/assetlinks.json')));
});
