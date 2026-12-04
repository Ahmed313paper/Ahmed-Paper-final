import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { compareSemver, detectPlatform, APP_SEMVER } from './versionUtils.js';
import {
  solveHomography,
  applyHomographyPoint,
  computeOutputDimensionsFromQuad,
  warpPerspectivePixels,
  applyScanFilterToPixels,
} from './scannerEngine.js';
import { generateBlankRuledPdf, LINE_COLOR_PRESETS, MARGIN_PRESETS } from './blankPdfEngine.js';
import { applyPageEdits, toArabicIndicDigits } from './pdfEngine.js';
import { TRANSLATIONS } from './i18n.js';
import { hasArabicText } from './officeEngine.js';
import {
  detectIsInstalledApp,
  isInstalledApp,
  hasOpenModalDialog,
  computePullProgress,
  PTR_THRESHOLD_PX,
  PTR_MAX_PULL_PX,
} from './useIsInstalledApp.js';

test('compareSemver accurately detects newer, equal, and older versions', () => {
  assert.equal(compareSemver('2.5.1', '2.5.0'), 1);
  assert.equal(compareSemver('3.0.0', '2.5.0'), 1);
  assert.equal(compareSemver('2.5.0', '2.5.0'), 0);
  assert.equal(compareSemver('V3.0.0', APP_SEMVER), 0);
  assert.equal(compareSemver('2.0.9', '2.5.0'), -1);
});

test('detectPlatform identifies HarmonyOS, Android, iOS, Windows, macOS, and Linux', () => {
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (Linux; Android 12; HarmonyOS; NOH-AN00)'),
    { platform: 'harmony', isMobile: true }
  );
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)'),
    { platform: 'android', isMobile: true }
  );
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)'),
    { platform: 'ios', isMobile: true }
  );
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5),
    { platform: 'ios', isMobile: true }
  );
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
    { platform: 'windows', isMobile: false }
  );
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_3)', 0),
    { platform: 'macos', isMobile: false }
  );
  assert.deepEqual(
    detectPlatform('Mozilla/5.0 (X11; Linux x86_64)'),
    { platform: 'linux', isMobile: false }
  );
});

test('solveHomography maps 4 source corners onto exact target rectangle', () => {
  const src = [
    { x: 10, y: 15 },
    { x: 190, y: 20 },
    { x: 185, y: 280 },
    { x: 15, y: 270 },
  ];
  const dst = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 200 },
    { x: 0, y: 200 },
  ];
  const H = solveHomography(src, dst);
  for (let i = 0; i < 4; i++) {
    const mapped = applyHomographyPoint(H, src[i].x, src[i].y);
    assert.ok(Math.abs(mapped.x - dst[i].x) < 1e-4);
    assert.ok(Math.abs(mapped.y - dst[i].y) < 1e-4);
  }
});

test('warpPerspectivePixels & applyScanFilterToPixels produce clean warped & filtered pixels', () => {
  const w = 16;
  const h = 16;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 20;
    data[i + 1] = 20;
    data[i + 2] = 25;
    data[i + 3] = 255;
  }
  const quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const dims = computeOutputDimensionsFromQuad(quad, 200, 300, 1000);
  assert.equal(dims.width, 200);
  assert.equal(dims.height, 300);

  const warped = warpPerspectivePixels({ width: w, height: h, data }, quad, 8, 8);
  assert.equal(warped.width, 8);
  assert.equal(warped.height, 8);
  assert.equal(warped.data.length, 8 * 8 * 4);

  // Invert dark slide pixels to crisp white
  applyScanFilterToPixels(warped.data, 'invert-clean', 0, 0);
  assert.ok(warped.data[0] >= 230 && warped.data[1] >= 230 && warped.data[2] >= 230);
});

test('blankPdfEngine supports custom lineColor, marginSize, and includeHeader toggle', async () => {
  assert.ok(LINE_COLOR_PRESETS.blue);
  assert.ok(MARGIN_PRESETS.wide);

  const resNarrow = await generateBlankRuledPdf({
    sizeKey: 'A4',
    layout: 'ruled',
    pageCount: 2,
    lineColor: 'blue',
    marginSize: 'narrow',
    includeHeader: false,
    renderHeaderPngFn: null,
  });
  const resWide = await generateBlankRuledPdf({
    sizeKey: 'A4',
    layout: 'cornell',
    pageCount: 2,
    lineColor: 'emerald',
    marginSize: 'wide',
    includeHeader: true,
    renderHeaderPngFn: null,
  });

  assert.equal(resNarrow.outputPageCount, 2);
  assert.equal(resWide.outputPageCount, 2);
  assert.ok(resWide.metrics.sidePad > resNarrow.metrics.sidePad);
  assert.equal(resNarrow.metrics.includeHeader, false);
  assert.equal(resWide.metrics.includeHeader, true);
});

test('applyPageEdits preserves rotation and gracefully handles stampOptions in Node', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 600]);
  doc.addPage([400, 600]);
  const bytes = await doc.save();

  const out = await applyPageEdits(
    bytes,
    [
      { originalIndex: 1, rotationOffset: 90, deleted: false },
      { originalIndex: 0, rotationOffset: 0, deleted: false },
    ],
    () => {},
    {
      pageNumbers: { enabled: true, style: 'arabic', position: 'bottom-center' },
      watermark: { enabled: true, text: 'نسخة تجريبية', opacity: 0.2 },
    }
  );
  assert.equal(out.outputPageCount, 2);
  assert.equal(toArabicIndicDigits(123), '١٢٣');
});

test('i18n dictionary has 100% key parity between Arabic and English + Arabic detection', () => {
  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);
  assert.equal(hasArabicText('مرحبا بالعالم'), true);
  assert.equal(hasArabicText('Hello World 2026'), false);
});

test('detectIsInstalledApp identifies standalone PWA, fullscreen PWA, iOS Home Screen, and Android TWA', () => {
  const makeMatchMedia = (activeQuery) => (q) => ({ matches: q === activeQuery });

  // Regular web browser tab
  assert.equal(
    detectIsInstalledApp({
      window: { matchMedia: makeMatchMedia(null) },
      navigator: { standalone: false },
      document: { referrer: 'https://google.com/' },
    }),
    false
  );

  // Desktop / Android standalone PWA
  assert.equal(
    detectIsInstalledApp({
      window: { matchMedia: makeMatchMedia('(display-mode: standalone)') },
      navigator: {},
      document: { referrer: '' },
    }),
    true
  );

  // Fullscreen PWA
  assert.equal(
    detectIsInstalledApp({
      window: { matchMedia: makeMatchMedia('(display-mode: fullscreen)') },
      navigator: {},
      document: { referrer: '' },
    }),
    true
  );

  // iOS Safari Add to Home Screen
  assert.equal(
    detectIsInstalledApp({
      window: { matchMedia: makeMatchMedia(null) },
      navigator: { standalone: true },
      document: { referrer: '' },
    }),
    true
  );

  // Android TWA referrer
  assert.equal(
    detectIsInstalledApp({
      window: { matchMedia: makeMatchMedia(null) },
      navigator: {},
      document: { referrer: 'android-app://com.ahmedspaper.twa' },
    }),
    true
  );
});

test('computePullProgress applies damped resistance, threshold arming, and max clamping', () => {
  assert.deepEqual(computePullProgress(0), { distance: 0, progress: 0, reached: false });
  assert.deepEqual(computePullProgress(-40), { distance: 0, progress: 0, reached: false });

  const mid = computePullProgress(60);
  assert.ok(mid.distance > 0 && mid.distance < PTR_THRESHOLD_PX);
  assert.ok(mid.progress > 0 && mid.progress < 1);
  assert.equal(mid.reached, false);

  const armed = computePullProgress(150);
  assert.equal(armed.reached, true);
  assert.equal(armed.progress, 1);
  assert.ok(armed.distance >= PTR_THRESHOLD_PX && armed.distance <= PTR_MAX_PULL_PX);

  const clamped = computePullProgress(500);
  assert.equal(clamped.distance, PTR_MAX_PULL_PX);
  assert.equal(clamped.reached, true);
});

test('isInstalledApp alias and hasOpenModalDialog guard behave deterministically', () => {
  assert.equal(isInstalledApp, detectIsInstalledApp);
  assert.equal(
    hasOpenModalDialog({ querySelector: (sel) => (sel.includes('aria-modal="true"') ? {} : null) }),
    true
  );
  assert.equal(hasOpenModalDialog({ querySelector: () => null }), false);
  assert.equal(hasOpenModalDialog(null), false);
});


