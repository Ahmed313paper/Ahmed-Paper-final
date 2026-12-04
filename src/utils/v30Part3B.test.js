import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

import {
  ZIP_GUARD_LIMITS,
  detectMagicFileType,
  validateFileSignature,
  sanitizeTextInput,
  sanitizeFilename,
  validateZipEntryLimits,
} from './fileSecurityValidator.js';
import { extractFontsFromZipBuffer, READY_FONTS_PACK_URL } from './fontVaultEngine.js';
import { buildPdfJsDocumentParams } from './pdfJsConfig.js';
import {
  getAdaptiveRenderBuffer,
  getAdaptiveDevicePixelRatio,
} from './readerViewportEngine.js';
import {
  computeStorageBreakdown,
  clearTemporaryCache,
} from './storageBreakdown.js';
import {
  LOCAL_APP_VERSION,
  APP_VERSION_BADGE,
  REMOTE_VERSION_TIMEOUT_MS,
  checkRemoteAppVersion,
} from './versionUtils.js';
import { TRANSLATIONS } from './i18n.js';

const ROOT = process.cwd();

test('V3.0 Part 3B: Magic Bytes File Signature Validator accepts valid headers and rejects spoofed payloads', async () => {
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const webpBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const ttfBytes = new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00, 0x0c]);
  const otfBytes = new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0x00, 0x0a]);
  const woff2Bytes = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00, 0x01]);
  const spoofedTextAsPdf = new TextEncoder().encode('<html><script>alert(1)</script></html>');

  assert.equal(detectMagicFileType(pdfBytes), 'pdf');
  assert.equal(detectMagicFileType(pngBytes), 'png');
  assert.equal(detectMagicFileType(jpegBytes), 'jpeg');
  assert.equal(detectMagicFileType(webpBytes), 'webp');
  assert.equal(detectMagicFileType(zipBytes), 'zip');
  assert.equal(detectMagicFileType(ttfBytes), 'ttf');
  assert.equal(detectMagicFileType(otfBytes), 'otf');
  assert.equal(detectMagicFileType(woff2Bytes), 'woff2');
  const binaryUnknown = new Uint8Array([0x00, 0xde, 0xad, 0xbe, 0xef, 0x00]);
  assert.equal(detectMagicFileType(spoofedTextAsPdf), 'txt');
  assert.equal(detectMagicFileType(binaryUnknown), 'unknown');

  assert.equal((await validateFileSignature(pdfBytes, 'pdf')).ok, true);
  assert.equal((await validateFileSignature(spoofedTextAsPdf, 'pdf')).ok, false);
  assert.equal((await validateFileSignature(pngBytes, 'image')).ok, true);
  assert.equal((await validateFileSignature(spoofedTextAsPdf, 'image')).ok, false);
  assert.equal((await validateFileSignature(zipBytes, 'office')).ok, true);
  assert.equal((await validateFileSignature(otfBytes, 'font')).ok, true);
  assert.equal((await validateFileSignature(spoofedTextAsPdf, 'font')).ok, false);
});

test('V3.0 Part 3B: XSS, control-char & Bidi-spoofing sanitization on filenames and user text', () => {
  const maliciousName = '../../evil\u202Efdp.exe<script>.pdf';
  const cleanedName = sanitizeFilename(maliciousName, 'fallback.pdf');
  assert.ok(!cleanedName.includes('..'));
  assert.ok(!cleanedName.includes('/'));
  assert.ok(!cleanedName.includes('\u202E'));
  assert.ok(!cleanedName.includes('<'));

  const maliciousText = 'Hello\u0000World \u202Espoof\u202C <script>alert(1)</script>';
  const cleanedText = sanitizeTextInput(maliciousText);
  assert.ok(!cleanedText.includes('\u0000'));
  assert.ok(!cleanedText.includes('\u202E'));
  assert.ok(cleanedText.includes('HelloWorld'));
});

test('V3.0 Part 3B: Zip Bomb & Resource Exhaustion Guard enforces entry count, size, and ratio limits', async () => {
  assert.equal(ZIP_GUARD_LIMITS.maxEntries, 100);
  assert.equal(ZIP_GUARD_LIMITS.maxTotalUncompressedBytes, 50 * 1024 * 1024);
  assert.equal(ZIP_GUARD_LIMITS.maxSingleEntryBytes, 10 * 1024 * 1024);

  assert.equal(
    validateZipEntryLimits({ entryCount: 101, uncompressedBytes: 1000 }).ok,
    false
  );
  assert.equal(
    validateZipEntryLimits({ entryCount: 1, uncompressedBytes: 11 * 1024 * 1024 }).ok,
    false
  );
  assert.equal(
    validateZipEntryLimits({
      entryCount: 1,
      uncompressedBytes: 5 * 1024 * 1024,
      compressedBytes: 1024, // > 100:1 ratio
    }).ok,
    false
  );

  // Reject spoofed non-zip buffer in extractFontsFromZipBuffer
  const fakeZip = new TextEncoder().encode('not-a-zip-file');
  const spoofRes = await extractFontsFromZipBuffer(fakeZip);
  assert.equal(spoofRes.items.length, 0);
  assert.equal(spoofRes.securityRejected, true);
  assert.equal(spoofRes.skippedInvalid, 1);

  // Valid zip containing one real TTF header and one spoofed fake .ttf text file
  const zip = new JSZip();
  const realTtf = new Uint8Array(64);
  realTtf.set([0x00, 0x01, 0x00, 0x00], 0);
  zip.file('Arabic/ValidFont.ttf', realTtf);
  zip.file('Arabic/SpoofedFont.ttf', new TextEncoder().encode('fake-not-a-font'));
  const zipBuf = await zip.generateAsync({ type: 'uint8array' });

  const extracted = await extractFontsFromZipBuffer(zipBuf);
  assert.equal(extracted.items.length, 1);
  assert.equal(extracted.items[0].name, 'ValidFont');
  assert.equal(extracted.items[0].category, 'ar');
});

test('V3.0 Part 3B: PDF.js document params explicitly disable embedded PDF scripting & eval and use relative local worker/paths', () => {
  const params = buildPdfJsDocumentParams(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
  assert.equal(params.enableScripting, false);
  assert.equal(params.isEvalSupported, false);
  assert.ok(params.standardFontDataUrl.includes('pdfjs/standard_fonts/'));
  assert.ok(params.cMapUrl.includes('pdfjs/cmaps/'));

  const workerSrc = fs.readFileSync(path.join(ROOT, 'src/utils/pdfWorker.js'), 'utf8');
  assert.ok(!workerSrc.includes('unpkg.com'));
  assert.ok(!workerSrc.includes('cdnjs.cloudflare.com'));
  assert.ok(!workerSrc.includes('cdn.jsdelivr.net'));
});

test('V3.0 Part 3B: Adaptive hardware memory render buffer & DPR cap scale cleanly by deviceMemory', () => {
  assert.equal(getAdaptiveRenderBuffer(2), 1);
  assert.equal(getAdaptiveRenderBuffer(4), 1);
  assert.equal(getAdaptiveRenderBuffer(8), 2);
  assert.equal(getAdaptiveRenderBuffer(undefined), 2);

  assert.equal(getAdaptiveDevicePixelRatio(3, 4), 1.5);
  assert.equal(getAdaptiveDevicePixelRatio(3, 8), 2.0);
  assert.equal(getAdaptiveDevicePixelRatio(1, 2), 1);
});

test('V3.0 Part 3B: 4-category storage breakdown & non-destructive temp cache cleaner', async () => {
  const store = new Map();
  store.set('ap_v3_emergency_draft_active-doc', JSON.stringify({ annotations: [{ id: 'a1' }] }));
  store.set('ap_v3_emergency_draft_stale-doc', JSON.stringify({ annotations: [{ id: 's1' }] }));
  store.set('ap_v3_ocr_cached_ara', '1');

  const mockStorage = {
    get length() {
      return store.size;
    },
    key(idx) {
      return Array.from(store.keys())[idx] ?? null;
    },
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    removeItem(k) {
      store.delete(k);
    },
  };

  const breakdown = await computeStorageBreakdown({
    vaultFiles: [{ id: 'doc1', size: 250000 }],
    customFonts: [{ id: 'f1', size: 80000 }],
    localStorageImpl: mockStorage,
    cachesImpl: null,
    navigatorStorage: null,
  });

  assert.equal(breakdown.vaultPdfsBytes, 250000);
  assert.equal(breakdown.customFontsBytes, 80000);
  assert.equal(breakdown.ocrCacheBytes, 0);
  assert.ok(breakdown.tempCacheBytes > 0);
  assert.equal(
    breakdown.accountedTotal,
    breakdown.vaultPdfsBytes +
      breakdown.customFontsBytes +
      breakdown.ocrCacheBytes +
      breakdown.tempCacheBytes
  );

  const cleared = await clearTemporaryCache({
    activeDocIds: ['active-doc'],
    localStorageImpl: mockStorage,
    cachesImpl: null,
  });
  assert.equal(cleared.clearedDrafts, 1);
  assert.equal(store.has('ap_v3_emergency_draft_active-doc'), true);
  assert.equal(store.has('ap_v3_emergency_draft_stale-doc'), false);
});

test('V3.0 Part 3B: Production vercel.json headers, offline decoupling, dead code cleanup, and Golden Release 3.0.0 bump', async () => {
  assert.equal(LOCAL_APP_VERSION, '3.0.0');
  assert.equal(APP_VERSION_BADGE, 'V3.0');
  assert.equal(REMOTE_VERSION_TIMEOUT_MS, 4000);
  assert.equal(READY_FONTS_PACK_URL, './downloads/mivra-fonts-pack.zip');

  // Offline short-circuit on remote update check
  const offlineRes = await checkRemoteAppVersion({ isOnline: false });
  assert.equal(offlineRes.status, 'offline');
  assert.equal(offlineRes.hasUpdate, false);

  // Dead component removed
  assert.equal(
    fs.existsSync(path.join(ROOT, 'src/components/PWAInstallButton.jsx')),
    false
  );

  // Critical preservation files untouched and valid JSON
  const assetlinksPath = path.join(ROOT, 'public/.well-known/assetlinks.json');
  const versionJsonPath = path.join(ROOT, 'public/version.json');
  assert.equal(fs.existsSync(assetlinksPath), true);
  assert.equal(fs.existsSync(versionJsonPath), true);
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(assetlinksPath, 'utf8'))));
  assert.ok(JSON.parse(fs.readFileSync(versionJsonPath, 'utf8')).latest);

  // vercel.json security headers & assetlinks Content-Type
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const globalRule = vercelCfg.headers.find((h) => h.source === '/(.*)');
  assert.ok(globalRule);
  const hdrMap = Object.fromEntries(globalRule.headers.map((h) => [h.key, h.value]));
  assert.equal(hdrMap['X-Content-Type-Options'], 'nosniff');
  assert.equal(hdrMap['X-Frame-Options'], 'DENY');
  assert.equal(hdrMap['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.ok(hdrMap['Permissions-Policy'].includes('camera=(self)'));
  assert.ok(hdrMap['Content-Security-Policy'].includes("default-src 'self'"));

  const assetlinksRule = vercelCfg.headers.find(
    (h) => h.source === '/.well-known/assetlinks.json'
  );
  assert.ok(assetlinksRule);
  assert.ok(
    assetlinksRule.headers.some(
      (h) => h.key === 'Content-Type' && h.value.includes('application/json')
    )
  );

  // Relative base './' in vite.config.ts and manifest.json version 3.0.0
  const viteConfigSrc = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(viteConfigSrc.includes("base: './'"));

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.json'), 'utf8'));
  assert.equal(manifest.version, '3.0.0');
  assert.equal(manifest.start_url, './');

  // 100% AR/EN i18n key parity
  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);
  assert.equal(TRANSLATIONS.ar.versionBadge, 'V3.0');
  assert.equal(TRANSLATIONS.en.versionBadge, 'V3.0');
});

test('PWA & Vercel Instant-Update Configuration: skipWaiting, clients.claim, Network-First HTML/core assets, build-stamped SW, and strict Cache-Control headers', () => {
  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.ok(swSrc.includes('self.skipWaiting()'));
  assert.ok(swSrc.includes('self.clients.claim()'));
  assert.ok(swSrc.includes('__AP_BUILD_ID__'));
  assert.ok(swSrc.includes("cache: 'no-cache'"));
  assert.ok(swSrc.includes("cache: 'reload'"));
  assert.ok(swSrc.includes('async function networkFirst'));
  assert.ok(swSrc.includes('handleShareTargetPost'));

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.jsx'), 'utf8');
  assert.ok(mainSrc.includes("updateViaCache: 'none'"));
  assert.ok(mainSrc.includes('controllerchange'));
  assert.ok(mainSrc.includes('registration.update()'));
  assert.ok(mainSrc.includes("type: 'SKIP_WAITING'"));

  const viteCfgSrc = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfgSrc.includes('VERCEL_GIT_COMMIT_SHA'));
  assert.ok(viteCfgSrc.includes('__AP_BUILD_ID__'));

  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const getHeaderMap = (src) => {
    const rule = vercelCfg.headers.find((h) => h.source === src);
    assert.ok(rule, `Missing vercel.json header rule for ${src}`);
    return Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
  };

  assert.ok(getHeaderMap('/sw.js')['Cache-Control'].includes('no-store'));
  assert.equal(getHeaderMap('/sw.js')['Service-Worker-Allowed'], '/');
  assert.ok(getHeaderMap('/')['Cache-Control'].includes('no-cache'));
  assert.ok(getHeaderMap('/index.html')['Cache-Control'].includes('no-cache'));
  assert.ok(getHeaderMap('/manifest.json')['Cache-Control'].includes('no-cache'));
  assert.ok(getHeaderMap('/offline-precache.json')['Cache-Control'].includes('no-cache'));
  assert.ok(getHeaderMap('/assets/(.*)')['Cache-Control'].includes('immutable'));
});

test('PDF Binary Signature Validation: 1024-byte %PDF- scan, mobile empty/octet-stream MIME support, valid/ok parity, and non-detaching File/ArrayBuffer reads', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const realPdfBytes = await doc.save();

  // 1) Real PDF as File with empty MIME (common on mobile Android/iOS pickers)
  const mobileEmptyMimeFile = new File([realPdfBytes], 'mobile_scan.pdf', { type: '' });
  const emptyMimeRes = await validateFileSignature(mobileEmptyMimeFile, 'pdf');
  assert.equal(emptyMimeRes.valid, true);
  assert.equal(emptyMimeRes.ok, true);
  assert.equal(emptyMimeRes.detectedType, 'pdf');

  // Ensure validation slice did NOT consume or detach the File
  const fullAfterValidate = await mobileEmptyMimeFile.arrayBuffer();
  assert.equal(fullAfterValidate.byteLength, realPdfBytes.byteLength);

  // 2) Real PDF with application/octet-stream MIME and no .pdf extension (Android content URI)
  const octetFile = new File([realPdfBytes], '1000048291', { type: 'application/octet-stream' });
  const octetRes = await validateFileSignature(octetFile, 'pdf');
  assert.equal(octetRes.valid, true);
  assert.equal(octetRes.ok, true);

  // 3) PDF with leading preamble bytes where %PDF-1.7 starts at offset 512 (within first 1024 bytes)
  const prefixedBytes = new Uint8Array(512 + realPdfBytes.byteLength);
  prefixedBytes.fill(0x20, 0, 512);
  prefixedBytes.set(realPdfBytes, 512);
  const prefixedFile = new Blob([prefixedBytes], { type: '' });
  const prefixedRes = await validateFileSignature(prefixedFile, 'pdf');
  assert.equal(prefixedRes.valid, true);
  assert.equal(prefixedRes.ok, true);

  // 4) Passing raw ArrayBuffer must NOT detach it
  const rawArrayBuffer = realPdfBytes.slice().buffer;
  const bufRes = await validateFileSignature(rawArrayBuffer, 'pdf');
  assert.equal(bufRes.valid, true);
  assert.equal(bufRes.ok, true);
  assert.equal(rawArrayBuffer.byteLength, realPdfBytes.byteLength);

  // 5) Spoofed file claiming .pdf extension & application/pdf MIME must still be rejected
  const spoofFile = new File(['<html>not a pdf</html>'], 'evil.pdf', { type: 'application/pdf' });
  const spoofRes = await validateFileSignature(spoofFile, 'pdf');
  assert.equal(spoofRes.valid, false);
  assert.equal(spoofRes.ok, false);
});

test('UX Fixes: Text size step=1 pt, native reader scrollbar hidden, and non-hanging mobile scanner picker', () => {
  // 1) Text font size +/- uses step 1 and slider uses step={1} with single onClick handlers
  const dockSrc = fs.readFileSync(path.join(ROOT, 'src/components/reader/EditToolDock.jsx'), 'utf8');
  assert.ok(dockSrc.includes('Math.max(8, currentPt - 1)'));
  assert.ok(dockSrc.includes('Math.min(96, currentPt + 1)'));
  assert.ok(dockSrc.includes('data-testid="text-size-slider"'));
  assert.ok(!dockSrc.includes('effectiveText.fontSize || 18) + 2'));
  assert.ok(!dockSrc.includes('effectiveText.fontSize || 18) - 2'));

  // 2) Reader scroll container hides native scrollbar while preserving right-edge fast-scroller
  const readerSrc = fs.readFileSync(path.join(ROOT, 'src/components/reader/FocusPdfReader.jsx'), 'utf8');
  assert.ok(readerSrc.includes('overflow-auto no-scrollbar'));
  assert.ok(readerSrc.includes("classList.add('reader-mode-active')"));
  assert.ok(readerSrc.includes('<VerticalFastScroller'));
  const cssSrc = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  assert.ok(cssSrc.includes('scrollbar-width: none;'));
  assert.ok(cssSrc.includes('-ms-overflow-style: none;'));
  assert.ok(cssSrc.includes('width: 0;'));
  assert.ok(cssSrc.includes('html.reader-mode-active::-webkit-scrollbar'));

  // 3) Smart Scanner gallery picker uses plain accept="image/*", no capture attr, safe reset, downscaling & cancel/error recovery
  const scannerSrc = fs.readFileSync(path.join(ROOT, 'src/components/tools/SmartScannerTool.jsx'), 'utf8');
  assert.ok(scannerSrc.includes('decodeAndNormalizeScanImage'));
  assert.ok(scannerSrc.includes('IMAGE_DECODE_TIMEOUT_MS'));
  assert.ok(scannerSrc.includes('scanner-import-cancel-btn'));
  assert.ok(scannerSrc.includes('scanner-import-error'));
  const galleryInputMatch = scannerSrc.match(/ref=\{galleryInputRef\}[\s\S]*?data-testid="scanner-gallery-input"/);
  assert.ok(galleryInputMatch);
  assert.ok(galleryInputMatch[0].includes('accept="image/*"'));
  assert.ok(!galleryInputMatch[0].includes('capture='));
  assert.ok(galleryInputMatch[0].includes("e.target.value = ''"));
});
