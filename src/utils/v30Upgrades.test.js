import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

import { inspectDocumentFormat } from './fileSecurityValidator.js';
import {
  PDF_ZOOM_MODES,
  DEFAULT_PDF_ZOOM_MODE,
  computeSafeCanvasBudget,
  loadPdfZoomMode,
  savePdfZoomMode,
  clampXodoCamera,
  computeXodoFocalCamera,
  computeXodoTileCrop,
  MOBILE_MAX_CANVAS_EDGE,
  MOBILE_MAX_CANVAS_AREA,
  DESKTOP_MAX_CANVAS_EDGE,
  DESKTOP_MAX_CANVAS_AREA,
} from './readerViewportEngine.js';
import {
  normalizeCropInsets,
  computeImageEdgeCrop,
  shouldIgnorePalmPointer,
  findExactMatchRanges,
} from './annotationEngine.js';
import { openPptxDeck } from './pptxParser.js';
import {
  detectIosEnvironment,
  checkLatestGitHubRelease,
  LATEST_ANDROID_APK_URL,
} from './versionUtils.js';

async function buildSyntheticZip(entries) {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(entries)) {
    zip.file(path, content);
  }
  return zip.generateAsync({ type: 'uint8array' });
}

test('inspectDocumentFormat validates PDF (including offset header), DOCX, PPTX, legacy OLE2, and invalid files', async () => {
  // 1. Standard PDF at byte 0
  const pdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
  const resPdf = await inspectDocumentFormat(pdfBytes, 'doc.pdf');
  assert.equal(resPdf.ok, true);
  assert.equal(resPdf.format, 'pdf');

  // 2. PDF with leading preamble bytes within first 1024 bytes (ISO 32000)
  const paddedPdf = new Uint8Array(64);
  paddedPdf.fill(0x20);
  const sig = new TextEncoder().encode('%PDF-1.5');
  paddedPdf.set(sig, 24);
  const resPadded = await inspectDocumentFormat(paddedPdf, 'mobile-export.pdf');
  assert.equal(resPadded.ok, true);
  assert.equal(resPadded.format, 'pdf');

  // 3. Synthetic DOCX ZIP archive
  const docxBytes = await buildSyntheticZip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p></w:body></w:document>',
  });
  const resDocx = await inspectDocumentFormat(docxBytes, 'report.docx');
  assert.equal(resDocx.ok, true);
  assert.equal(resDocx.format, 'docx');

  // 4. Synthetic PPTX ZIP archive
  const pptxBytes = await buildSyntheticZip({
    '[Content_Types].xml': '<Types/>',
    'ppt/presentation.xml': '<p:presentation/>',
    'ppt/slides/slide1.xml': '<p:sld/>',
  });
  const resPptx = await inspectDocumentFormat(pptxBytes, 'slides.pptx');
  assert.equal(resPptx.ok, true);
  assert.equal(resPptx.format, 'pptx');

  // 5. Legacy OLE2 binary Office (.doc / .ppt)
  const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00, 0x00, 0x00]);
  const resOle = await inspectDocumentFormat(ole2, 'old.doc');
  assert.equal(resOle.ok, false);
  assert.equal(resOle.format, 'legacy-office');

  // 6. Spoofed / invalid file
  const junk = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]);
  const resInvalid = await inspectDocumentFormat(junk, 'fake.pdf');
  assert.equal(resInvalid.ok, false);
  assert.equal(resInvalid.format, 'invalid');
});

test('computeSafeCanvasBudget enforces strict mobile and desktop GPU ceilings on high-DPI CAD/scanned pages', () => {
  // Large 300-DPI scanned A4 sheet at 4x zoom on mobile
  const mob = computeSafeCanvasBudget({
    baseWidth: 2480,
    baseHeight: 3508,
    desiredScale: 4.0,
    isMobile: true,
  });
  assert.ok(mob.pixelWidth <= MOBILE_MAX_CANVAS_EDGE);
  assert.ok(mob.pixelHeight <= MOBILE_MAX_CANVAS_EDGE);
  assert.ok(mob.totalPixels <= MOBILE_MAX_CANVAS_AREA);
  assert.ok(mob.renderScale > 0);

  // Huge CAD architectural sheet at 4x zoom on desktop
  const desk = computeSafeCanvasBudget({
    baseWidth: 3200,
    baseHeight: 2400,
    desiredScale: 4.0,
    isMobile: false,
  });
  assert.ok(desk.pixelWidth <= DESKTOP_MAX_CANVAS_EDGE);
  assert.ok(desk.pixelHeight <= DESKTOP_MAX_CANVAS_EDGE);
  assert.ok(desk.totalPixels <= DESKTOP_MAX_CANVAS_AREA);
});

test('normalizeCropInsets and computeImageEdgeCrop crop cleanly without ever inverting dimensions', () => {
  const clamped = normalizeCropInsets({ top: 0.7, bottom: 0.5, left: 0.6, right: 0.6 });
  assert.ok(clamped.top + clamped.bottom <= 0.8501);
  assert.ok(clamped.left + clamped.right <= 0.8501);

  const img = {
    id: 'img-1',
    type: 'image',
    x: 0.2,
    y: 0.2,
    width: 0.4,
    height: 0.4,
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
  };

  // Crop from west edge inward by 0.1 (25% of 0.4 width)
  const croppedW = computeImageEdgeCrop(img, 'w', 0.1, 0);
  assert.ok(Math.abs(croppedW.x - 0.3) < 0.001);
  assert.ok(Math.abs(croppedW.width - 0.3) < 0.001);
  assert.ok(Math.abs(croppedW.crop.left - 0.25) < 0.001);

  // Crop from east edge inward by -0.1
  const croppedE = computeImageEdgeCrop(img, 'e', -0.1, 0);
  assert.ok(Math.abs(croppedE.width - 0.3) < 0.001);
  assert.ok(Math.abs(croppedE.crop.right - 0.25) < 0.001);

  // Crop from north edge inward by 0.1
  const croppedN = computeImageEdgeCrop(img, 'n', 0, 0.1);
  assert.ok(Math.abs(croppedN.y - 0.3) < 0.001);
  assert.ok(Math.abs(croppedN.height - 0.3) < 0.001);
  assert.ok(Math.abs(croppedN.crop.top - 0.25) < 0.001);

  // Crop from south edge inward by -0.1
  const croppedS = computeImageEdgeCrop(img, 's', 0, -0.1);
  assert.ok(Math.abs(croppedS.height - 0.3) < 0.001);
  assert.ok(Math.abs(croppedS.crop.bottom - 0.25) < 0.001);

  // Extreme drag must never invert or shrink below 15% visible fraction
  const extreme = computeImageEdgeCrop(img, 'w', 0.99, 0);
  assert.ok(extreme.width > 0);
  assert.ok(extreme.crop.left + extreme.crop.right <= 0.8501);
});

test('shouldIgnorePalmPointer enforces stylus-only mode, active pen priority, and wide palm rejection', () => {
  // Stylus-only rejects touch, allows pen
  assert.equal(shouldIgnorePalmPointer({ pointerType: 'touch', width: 8, height: 8 }, { stylusOnlyMode: true }), true);
  assert.equal(shouldIgnorePalmPointer({ pointerType: 'pen', width: 1, height: 1 }, { stylusOnlyMode: true }), false);

  // Active pen detected rejects simultaneous touch
  assert.equal(
    shouldIgnorePalmPointer({ pointerType: 'touch', width: 10, height: 10 }, { stylusOnlyMode: false, activePenDetected: true }),
    true
  );

  // Large palm touch rejected even when stylusOnlyMode is false
  assert.equal(
    shouldIgnorePalmPointer({ pointerType: 'touch', width: 32, height: 12 }, { stylusOnlyMode: false }),
    true
  );

  // Normal finger touch accepted when stylusOnlyMode is false and no pen active
  assert.equal(
    shouldIgnorePalmPointer({ pointerType: 'touch', width: 10, height: 10 }, { stylusOnlyMode: false, activePenDetected: false }),
    false
  );
});

test('findExactMatchRanges highlights exact Arabic (with tashkeel/Alef equivalence) and English substrings', () => {
  const arabicLine = 'قراءة كتاب أَحْمَدُ اليوم';
  const arRanges = findExactMatchRanges(arabicLine, 'احمد');
  assert.equal(arRanges.length, 1);
  assert.equal(arabicLine.slice(arRanges[0].start, arRanges[0].end), 'أَحْمَدُ');

  // Teh-Marbuta equivalence
  const tehLine = 'ورقة بحثية ممتازة';
  const tehRanges = findExactMatchRanges(tehLine, 'ورقه');
  assert.equal(tehRanges.length, 1);
  assert.equal(tehLine.slice(tehRanges[0].start, tehRanges[0].end), 'ورقة');

  // Multiple English case-insensitive matches in one string
  const enLine = 'Paper notes and PAPER export';
  const enRanges = findExactMatchRanges(enLine, 'paper');
  assert.equal(enRanges.length, 2);
  assert.equal(enLine.slice(enRanges[0].start, enRanges[0].end), 'Paper');
  assert.equal(enLine.slice(enRanges[1].start, enRanges[1].end), 'PAPER');
});

test('openPptxDeck parses synthetic 2-slide PPTX with aspect ratio, Arabic RTL detection, and revokeAll cleanup', async () => {
  const pptxBytes = await buildSyntheticZip({
    'ppt/presentation.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst>
          <p:sldId id="256" r:id="rId1"/>
          <p:sldId id="257" r:id="rId2"/>
        </p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
      </Relationships>`,
    'ppt/slides/slide1.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp>
          <p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:txBody><a:p><a:r><a:rPr b="1" sz="3200"/><a:t>مرحباً بعرض أحمد</a:t></a:r></a:p></p:txBody>
        </p:sp></p:spTree></p:cSld>
      </p:sld>`,
    'ppt/slides/slide2.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp>
          <p:txBody><a:p><a:r><a:t>Second Slide Summary</a:t></a:r></a:p></p:txBody>
        </p:sp></p:spTree></p:cSld>
      </p:sld>`,
  });

  const deck = await openPptxDeck(pptxBytes);
  assert.equal(deck.slideCount, 2);
  assert.equal(deck.slideWidth, 1280);
  assert.equal(deck.slideHeight, 720);
  assert.ok(Math.abs(deck.aspectRatio - 16 / 9) < 0.01);

  const slide1 = await deck.loadSlide(1);
  assert.equal(slide1.slideNumber, 1);
  assert.ok(slide1.plainText.includes('مرحباً بعرض أحمد'));
  assert.equal(slide1.elements[0].paragraphs[0].isRtl, true);

  const allText = await deck.extractAllSlidesText();
  assert.equal(allText.length, 2);
  assert.ok(allText[1].text.includes('Second Slide Summary'));

  deck.revokeAll();
});

test('openPptxDeck defaults missing sldSz strictly to 16:9 (1280x720) and clamps right-edge Arabic shapes cleanly', async () => {
  const pptxBytes = await buildSyntheticZip({
    'ppt/presentation.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst>
          <p:sldId id="256" r:id="rId1"/>
        </p:sldIdLst>
      </p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      </Relationships>`,
    'ppt/slides/slide1.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
            <p:spPr>
              <a:xfrm>
                <a:off x="6858000" y="457200"/>
                <a:ext cx="6000000" cy="914400"/>
              </a:xfrm>
            </p:spPr>
            <p:txBody>
              <a:p><a:pPr algn="r" rtl="1"/><a:r><a:rPr b="1" sz="3600"/><a:t>النازية ومجزرة الدجيل</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
          <p:sp>
            <p:spPr>
              <a:xfrm>
                <a:off x="914400" y="1828800"/>
                <a:ext cx="10363200" cy="3657600"/>
              </a:xfrm>
            </p:spPr>
            <p:txBody>
              <a:p><a:pPr algn="r"/><a:r><a:rPr sz="2000"/><a:t>النموذج النازي — ألمانيا بعد 1918</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
        </p:spTree></p:cSld>
      </p:sld>`,
  });

  const deck = await openPptxDeck(pptxBytes);
  assert.equal(deck.slideWidth, 1280);
  assert.equal(deck.slideHeight, 720);
  assert.ok(Math.abs(deck.aspectRatio - 16 / 9) < 0.01);

  const slide1 = await deck.loadSlide(1);
  assert.equal(slide1.elements.length, 2);
  const titleBox = slide1.elements[0].box;
  assert.ok(titleBox.xPct + titleBox.wPct <= 100.001, 'right-edge box must not overflow 100%');
  assert.equal(slide1.elements[0].paragraphs[0].isRtl, true);
  assert.equal(slide1.elements[0].paragraphs[0].align, 'right');
  assert.equal(slide1.elements[1].paragraphs[0].isRtl, true);
  assert.equal(slide1.elements[1].paragraphs[0].align, 'right');

  deck.revokeAll();

  const viewerSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/reader/PptxDocumentViewer.jsx'),
    'utf8'
  );
  assert.ok(viewerSrc.includes('dir="ltr"'));
  assert.ok(viewerSrc.includes("transformOrigin: 'top left'"));
  assert.ok(viewerSrc.includes('minHeight:'));
  assert.ok(viewerSrc.includes("overflow: 'visible'"));
  assert.ok(viewerSrc.includes("unicodeBidi: 'plaintext'"));
  assert.ok(viewerSrc.includes('lineHeight: 1.25'));
});

test('detectIosEnvironment distinguishes iPhone Safari, Instagram in-app browser, and iPadOS desktop UA', () => {
  const iphoneSafari = detectIosEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    isStandalone: false,
  });
  assert.equal(iphoneSafari.isIos, true);
  assert.equal(iphoneSafari.isIpad, false);
  assert.equal(iphoneSafari.isInAppBrowser, false);
  assert.equal(iphoneSafari.needsSafariHint, false);

  const instagramWebview = detectIosEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 Instagram 320.0.0.21',
    platform: 'iPhone',
    maxTouchPoints: 5,
    isStandalone: false,
  });
  assert.equal(instagramWebview.isIos, true);
  assert.equal(instagramWebview.isInAppBrowser, true);
  assert.equal(instagramWebview.needsSafariHint, true);

  const ipadosDesktopUa = detectIosEnvironment({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    isStandalone: false,
  });
  assert.equal(ipadosDesktopUa.isIos, true);
  assert.equal(ipadosDesktopUa.isIpad, true);
});

test('checkLatestGitHubRelease compares semver tags, preserves canonical APK URL, and handles offline gracefully', async () => {
  const mockNewerFetch = async () => ({
    ok: true,
    json: async () => ({
      tag_name: 'v3.1.0',
      html_url: 'https://github.com/Ahmed313paper/Ahmed-Paper-v3/releases/tag/v3.1.0',
      body: 'New features',
      assets: [],
    }),
  });
  const resNew = await checkLatestGitHubRelease({
    fetchImpl: mockNewerFetch,
    localVersion: '3.0.0',
    isOnline: true,
  });
  assert.equal(resNew.status, 'update-available');
  assert.equal(resNew.hasUpdate, true);
  assert.equal(resNew.latestVersion, '3.1.0');
  assert.equal(resNew.downloadUrl, LATEST_ANDROID_APK_URL);

  const mockSameFetch = async () => ({
    ok: true,
    json: async () => ({ tag_name: 'v3.0.0', assets: [] }),
  });
  const resSame = await checkLatestGitHubRelease({
    fetchImpl: mockSameFetch,
    localVersion: '3.0.0',
    isOnline: true,
  });
  assert.equal(resSame.status, 'up-to-date');
  assert.equal(resSame.hasUpdate, false);

  const resOffline = await checkLatestGitHubRelease({
    fetchImpl: mockNewerFetch,
    localVersion: '3.0.0',
    isOnline: false,
  });
  assert.equal(resOffline.status, 'offline');
  assert.equal(resOffline.hasUpdate, false);
});

test('Xodo Smooth zoom mode defaults, persistence, focal camera clamping, and visible tile crop obey limits', () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };

  assert.equal(DEFAULT_PDF_ZOOM_MODE, PDF_ZOOM_MODES.XODO_SMOOTH);
  assert.equal(loadPdfZoomMode(mockStorage), PDF_ZOOM_MODES.XODO_SMOOTH);

  savePdfZoomMode(PDF_ZOOM_MODES.CLASSIC_COMMIT, mockStorage);
  assert.equal(loadPdfZoomMode(mockStorage), PDF_ZOOM_MODES.CLASSIC_COMMIT);

  savePdfZoomMode('unknown-value', mockStorage);
  assert.equal(loadPdfZoomMode(mockStorage), PDF_ZOOM_MODES.XODO_SMOOTH);

  // Focal camera keeps tapped point stationary while clamping inside bounds
  const zoomed = computeXodoFocalCamera({
    scale: 1,
    panX: 0,
    panY: 0,
    nextScale: 2.2,
    focalLocalX: 200,
    focalLocalY: 300,
    viewportWidth: 400,
    viewportHeight: 800,
    contentWidth: 400,
    contentHeight: 2400,
  });
  assert.equal(zoomed.scale, 2.2);
  assert.ok(Math.abs(zoomed.panX - (200 - 200 * 2.2)) < 0.01);
  assert.ok(Math.abs(zoomed.panY - (300 - 300 * 2.2)) < 0.01);

  // At <= 1.0 scale, horizontally centers content inside wider viewport
  const centered = clampXodoCamera({
    scale: 1,
    panX: -50,
    panY: 120,
    viewportWidth: 800,
    viewportHeight: 900,
    contentWidth: 600,
    contentHeight: 2000,
  });
  assert.equal(centered.panX, 100);
  assert.equal(centered.panY, 0);

  // Cropped crisp tile only covers visible viewport region and stays strictly below 10M pixels
  const crop = computeXodoTileCrop({
    surfaceRect: { left: -200, top: -400, right: 1400, bottom: 1800, width: 1600, height: 2200 },
    viewportRect: { left: 0, top: 0, right: 400, bottom: 800, width: 400, height: 800 },
    pageWidth: 400,
    pageHeight: 550,
    scale: 4.0,
    dpr: 2,
    isMobile: true,
  });
  assert.ok(crop);
  assert.ok(crop.cropW < 400);
  assert.ok(crop.cropH < 550);
  assert.ok(crop.totalPixels < 10_000_000);
});

