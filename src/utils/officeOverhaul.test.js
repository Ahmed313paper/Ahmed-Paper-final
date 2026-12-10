import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import {
  OFFICE_MAX_ZOOM,
  OFFICE_MIN_ZOOM,
  VIRTUAL_A4_HEIGHT_PX,
  VIRTUAL_A4_WIDTH_PX,
  clampOfficeZoom,
  computeA4SliceBounds,
  computeOfficeDoubleTapZoom,
  computeOfficeFitMetrics,
  computeOfficeFocalScroll,
  computeOfficePinchCamera,
} from './officeViewportMath.js';
import { openPptxDeck, sanitizePptxDisplayText } from './pptxParser.js';

async function buildZip(entries) {
  const zip = new JSZip();
  for (const [p, content] of Object.entries(entries)) {
    zip.file(p, content);
  }
  return zip.generateAsync({ type: 'uint8array' });
}

test('officeViewportMath enforces strict 1.0x Fit-to-Width floor, 3.5x cap, and 2.0x double-tap toggle', () => {
  assert.equal(OFFICE_MIN_ZOOM, 1.0);
  assert.equal(OFFICE_MAX_ZOOM, 3.5);
  assert.equal(clampOfficeZoom(0.4), 1.0);
  assert.equal(clampOfficeZoom(0.99), 1.0);
  assert.equal(clampOfficeZoom(NaN), 1.0);
  assert.equal(clampOfficeZoom(2.25), 2.25);
  assert.equal(clampOfficeZoom(6.0), 3.5);

  assert.equal(computeOfficeDoubleTapZoom(1.0), 2.0);
  assert.equal(computeOfficeDoubleTapZoom(2.0), 1.0);

  // Mobile 390px viewport with 10px side padding => availableWidth = 370px
  const mob = computeOfficeFitMetrics({
    viewportWidth: 390,
    virtualWidth: VIRTUAL_A4_WIDTH_PX,
    zoom: 1.0,
    sidePad: 10,
  });
  assert.equal(mob.availableWidth, 370);
  assert.equal(mob.displayWidth, 370);
  assert.ok(Math.abs(mob.fitScale - 370 / 794) < 0.0001);
  assert.ok(Math.abs(mob.effectiveScale - 370 / 794) < 0.0001);

  // At 2.0x zoom on mobile, displayWidth doubles cleanly to 740px
  const mobZoomed = computeOfficeFitMetrics({
    viewportWidth: 390,
    virtualWidth: VIRTUAL_A4_WIDTH_PX,
    zoom: 2.0,
    sidePad: 10,
  });
  assert.equal(mobZoomed.displayWidth, 740);
});

test('computeOfficePinchCamera & computeOfficeFocalScroll anchor pinch midpoint without shrinking below 1.0x', () => {
  const pinchOut = computeOfficePinchCamera({
    startDist: 200,
    currentDist: 100,
    startZoom: 1.0,
    startMidX: 195,
    startMidY: 400,
    currentMidX: 195,
    currentMidY: 400,
  });
  assert.equal(pinchOut.targetZoom, 1.0);
  assert.equal(pinchOut.relScale, 1.0);

  const pinchIn = computeOfficePinchCamera({
    startDist: 100,
    currentDist: 200,
    startZoom: 1.0,
    startMidX: 195,
    startMidY: 300,
    currentMidX: 195,
    currentMidY: 300,
    containerLeft: 0,
    containerTop: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });
  assert.equal(pinchIn.targetZoom, 2.0);
  assert.equal(pinchIn.relScale, 2.0);
  assert.equal(pinchIn.tx, -195);
  assert.equal(pinchIn.ty, -300);

  const focal = computeOfficeFocalScroll({
    prevZoom: 1.0,
    nextZoom: 2.0,
    focalClientX: 200,
    focalClientY: 300,
    containerLeft: 0,
    containerTop: 0,
    scrollLeft: 0,
    scrollTop: 0,
    sidePad: 10,
  });
  assert.ok(focal.scrollLeft > 0);
  assert.ok(focal.scrollTop > 0);
});

test('computeA4SliceBounds paginates tall tables cleanly without slicing mid-row', () => {
  // Simulate 30 table rows, each 90px tall (total 2700px)
  const avoidBoxes = Array.from({ length: 30 }, (_, idx) => ({
    top: idx * 90,
    bottom: (idx + 1) * 90,
  }));
  const slices = computeA4SliceBounds({
    totalHeight: 2700,
    pageHeight: VIRTUAL_A4_HEIGHT_PX, // 1123px
    avoidBoxes,
  });

  assert.equal(slices.length, 3);
  // Row 12 ends at 12*90=1080, row 13 is [1080..1170] which straddles 1123 -> snap before 1080!
  assert.equal(slices[0].start, 0);
  assert.equal(slices[0].end, 1080);
  assert.equal(slices[1].start, 1080);
  assert.ok(slices[1].height <= VIRTUAL_A4_HEIGHT_PX);
  assert.equal(slices[slices.length - 1].end, 2700);
});

test('openPptxDeck parses <p:graphicFrame> -> <a:tbl> via DOM with gridCol widths, fills, RTL cells, and ZERO raw XML', async () => {
  const pptxBytes = await buildZip({
    'ppt/presentation.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      </Relationships>`,
    'ppt/theme/theme1.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <a:themeElements>
          <a:clrScheme name="Custom">
            <a:dk1><a:srgbClr val="111111"/></a:dk1>
            <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
            <a:accent1><a:srgbClr val="0F766E"/></a:accent1>
          </a:clrScheme>
        </a:themeElements>
      </a:theme>`,
    'ppt/slides/slide1.xml': `<?xml version="1.0" encoding="UTF-8"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
              <p:spPr>
                <a:xfrm><a:off x="609600" y="300000"/><a:ext cx="10972800" cy="800000"/></a:xfrm>
              </p:spPr>
              <p:txBody>
                <a:p><a:pPr algn="r" rtl="1"/><a:r><a:rPr b="1" sz="2800"/><a:t>جدول البيانات</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
            <p:graphicFrame>
              <p:xfrm><a:off x="609600" y="1400000"/><a:ext cx="10972800" cy="4200000"/></p:xfrm>
              <a:graphic>
                <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">
                  <a:tbl>
                    <a:tblPr rtl="1" firstRow="1" bandRow="1"/>
                    <a:tblGrid>
                      <a:gridCol w="3000000"/>
                      <a:gridCol w="7000000"/>
                    </a:tblGrid>
                    <a:tr h="500000">
                      <a:tc>
                        <a:txBody><a:p><a:r><a:rPr b="1"/><a:t>الاسم</a:t></a:r></a:p></a:txBody>
                        <a:tcPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:tcPr>
                      </a:tc>
                      <a:tc>
                        <a:txBody><a:p><a:r><a:t>البريد الإلكتروني</a:t></a:r></a:p></a:txBody>
                        <a:tcPr><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:tcPr>
                      </a:tc>
                    </a:tr>
                    <a:tr h="500000">
                      <a:tc>
                        <a:txBody><a:p><a:r><a:t>أحمد محمد</a:t></a:r></a:p></a:txBody>
                      </a:tc>
                      <a:tc>
                        <a:txBody><a:p><a:r><a:t>ahmed@example.com</a:t></a:r></a:p></a:txBody>
                      </a:tc>
                    </a:tr>
                  </a:tbl>
                </a:graphicData>
              </a:graphic>
            </p:graphicFrame>
          </p:spTree>
        </p:cSld>
      </p:sld>`,
  });

  const deck = await openPptxDeck(pptxBytes);
  assert.equal(deck.slideWidth, 1280);
  assert.equal(deck.slideHeight, 720);
  assert.equal(deck.widthPt, 960);
  assert.equal(deck.heightPt, 540);

  const slide1 = await deck.loadSlide(1);
  assert.equal(slide1.elements.length, 2);
  assert.equal(slide1.elements[0].type, 'text');
  assert.equal(slide1.elements[1].type, 'table');

  const tbl = slide1.elements[1];
  assert.equal(tbl.isRtl, true);
  assert.deepEqual(tbl.colWidthsPct, [30, 70]);
  assert.equal(tbl.rows.length, 2);
  assert.equal(tbl.rows[0].cells[0].text, 'الاسم');
  assert.equal(tbl.rows[0].cells[0].bgColor, '#0F766E'); // Resolved from theme1.xml!
  assert.equal(tbl.rows[0].cells[1].bgColor, '#1E293B');
  assert.equal(tbl.rows[1].cells[1].text, 'ahmed@example.com');

  // Verify ZERO raw XML anywhere in extracted plainText
  assert.ok(!slide1.plainText.includes('<a:tblPr'));
  assert.ok(!slide1.plainText.includes('<a:gridCol'));
  assert.ok(!slide1.plainText.includes('<a:srgbClr'));

  // Defensive sanitizer test
  assert.equal(
    sanitizePptxDisplayText('مرحبا <a:tblPr rtl="1"/><a:gridCol w="123"/> عالم'),
    'مرحبا  عالم'
  );

  deck.revokeAll();
});
