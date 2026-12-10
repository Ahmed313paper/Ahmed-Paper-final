/**
 * High-DPI Visual Office-to-PDF Exporter
 *
 * - PPTX -> True 16:9 widescreen PDF (960 x 540 pt or exact slide proportion),
 *   capturing each slide offscreen at native 1280 x 720 (2x high-DPI JPEG 0.92),
 *   edge-to-edge with ZERO reflow, ZERO "Ahmed's Paper" header, and ZERO raw XML.
 * - DOCX -> Clean A4 PDF (595.28 x 841.89 pt), paginating the 794px virtual A4 document
 *   into 1123px slices (snapping breaks away from table rows) at 2x high-DPI JPEG 0.92.
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { PDFDocument } from 'pdf-lib';
import { toJpeg } from 'html-to-image';
import DOMPurify from 'dompurify';
import { openPptxDeck } from './pptxParser.js';
import {
  VIRTUAL_A4_HEIGHT_PX,
  VIRTUAL_A4_WIDTH_PX,
  computeA4SliceBounds,
} from './officeViewportMath.js';
import { isMobileViewport } from './readerViewportEngine.js';
import { PptxSlideContent } from '../components/reader/PptxSlideContent.jsx';

const A4_PT_W = 595.28;
const A4_PT_H = 841.89;

export const DOCX_A4_NORMALIZED_CSS = `
.ap-docx-a4-root {
  width: ${VIRTUAL_A4_WIDTH_PX}px !important;
  max-width: ${VIRTUAL_A4_WIDTH_PX}px !important;
  box-sizing: border-box !important;
  color: #111111 !important;
  font-family: "Cairo", "Inter", system-ui, sans-serif;
}
.ap-docx-a4-root .ap-docx-wrapper {
  background: transparent !important;
  padding: 0 !important;
  margin: 0 !important;
  width: ${VIRTUAL_A4_WIDTH_PX}px !important;
  max-width: ${VIRTUAL_A4_WIDTH_PX}px !important;
}
.ap-docx-a4-root section.ap-docx,
.ap-docx-a4-root article.ap-docx-fallback {
  width: ${VIRTUAL_A4_WIDTH_PX}px !important;
  max-width: ${VIRTUAL_A4_WIDTH_PX}px !important;
  min-height: ${VIRTUAL_A4_HEIGHT_PX}px !important;
  padding: 40px 44px !important;
  margin: 0 !important;
  background: #ffffff !important;
  color: #111111 !important;
  box-sizing: border-box !important;
  overflow-x: hidden !important;
  font-family: "Cairo", "Inter", system-ui, sans-serif;
}
.ap-docx-a4-root table {
  width: 100% !important;
  max-width: 100% !important;
  table-layout: auto !important;
  border-collapse: collapse !important;
}
.ap-docx-a4-root colgroup col {
  width: auto !important;
  max-width: 100% !important;
}
.ap-docx-a4-root td,
.ap-docx-a4-root th {
  padding: 6px 8px;
  word-break: break-word !important;
  overflow-wrap: anywhere !important;
  white-space: normal !important;
  max-width: 100% !important;
  box-sizing: border-box !important;
}
.ap-docx-a4-root p,
.ap-docx-a4-root li,
.ap-docx-a4-root span,
.ap-docx-a4-root h1,
.ap-docx-a4-root h2,
.ap-docx-a4-root h3,
.ap-docx-a4-root h4 {
  overflow-wrap: anywhere;
  word-break: break-word;
  unicode-bidi: plaintext;
}
.ap-docx-a4-root img,
.ap-docx-a4-root svg,
.ap-docx-a4-root canvas {
  max-width: 100% !important;
  height: auto !important;
}
`;

export function normalizeDocxDomElement(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('p, li, td, th, h1, h2, h3, h4, h5, h6').forEach((el) => {
    if (!el.getAttribute('dir')) el.setAttribute('dir', 'auto');
    if (el.style) {
      el.style.unicodeBidi = 'plaintext';
    }
  });
  rootEl.querySelectorAll('table').forEach((tbl) => {
    tbl.style.width = '100%';
    tbl.style.maxWidth = '100%';
    tbl.style.tableLayout = 'auto';
    tbl.style.borderCollapse = 'collapse';
  });
  rootEl.querySelectorAll('td, th').forEach((cell) => {
    cell.style.whiteSpace = 'normal';
    cell.style.wordBreak = 'break-word';
    cell.style.overflowWrap = 'anywhere';
    if (cell.style.minWidth) cell.style.minWidth = '0px';
  });
  rootEl.querySelectorAll('col').forEach((col) => {
    col.style.width = 'auto';
  });
}

function dataUrlToUint8Array(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function waitForFontsAndImages(container) {
  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // ignore
  }
  if (container) {
    const imgs = Array.from(container.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        if (!img.complete) {
          await new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          });
        }
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // ignore
          }
        }
      })
    );
  }
  await new Promise((resolve) =>
    window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))
  );
}

async function captureElementToJpegBytes(el, { width, height, pixelRatio = 2, backgroundColor = '#FFFFFF' }) {
  const options = {
    width,
    height,
    pixelRatio,
    quality: 0.92,
    backgroundColor,
    cacheBust: false,
    style: {
      transform: 'none',
      transformOrigin: 'top left',
      margin: '0',
    },
  };
  let dataUrl;
  try {
    dataUrl = await toJpeg(el, options);
  } catch {
    dataUrl = await toJpeg(el, { ...options, skipFonts: true });
  }
  return dataUrlToUint8Array(dataUrl);
}

function createOffscreenHost(widthPx, heightPx = null) {
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0px';
  host.style.width = `${widthPx}px`;
  if (heightPx) host.style.height = `${heightPx}px`;
  host.style.overflow = 'hidden';
  host.style.pointerEvents = 'none';
  host.style.opacity = '1';
  host.style.zIndex = '-1';
  host.style.background = '#FFFFFF';
  document.body.appendChild(host);
  return host;
}

/**
 * Exports a `.pptx` deck into a true 16:9 widescreen PDF by rendering each slide
 * offscreen at native 1280 x 720 (or slide dimensions) and capturing crisp 2x JPEG pages.
 */
export async function exportPptxToVisualPdf(bytes, { onProgress } = {}) {
  const deck = await openPptxDeck(bytes);
  const stageW = deck.slideWidth || 1280;
  const stageH = deck.slideHeight || 720;
  const pageWidthPt = deck.widthPt || 960;
  const pageHeightPt = deck.heightPt || 540;
  const pixelRatio = isMobileViewport() ? 1.5 : 2;

  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // ignore
  }

  const host = createOffscreenHost(stageW, stageH);
  const stage = document.createElement('div');
  stage.style.width = `${stageW}px`;
  stage.style.height = `${stageH}px`;
  stage.style.position = 'relative';
  stage.style.overflow = 'hidden';
  stage.style.transform = 'none';
  host.appendChild(stage);

  const root = createRoot(stage);
  const pdfDoc = await PDFDocument.create();

  try {
    for (let i = 1; i <= deck.slideCount; i += 1) {
      onProgress?.({
        current: i,
        total: deck.slideCount,
        percent: Math.min(95, Math.round(((i - 0.5) / deck.slideCount) * 92)),
        label: `جاري تحويل الشريحة ${i} من ${deck.slideCount}...`,
      });

      const slideModel = await deck.loadSlide(i, { asDataUrl: true });
      flushSync(() => {
        root.render(
          React.createElement(PptxSlideContent, {
            slide: slideModel,
            slideNumber: i,
            showSlideNumberChip: false,
          })
        );
      });

      await waitForFontsAndImages(stage);
      const jpgBytes = await captureElementToJpegBytes(stage, {
        width: stageW,
        height: stageH,
        pixelRatio,
        backgroundColor: slideModel?.backgroundColor || '#FFFFFF',
      });

      const embedded = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([pageWidthPt, pageHeightPt]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: pageWidthPt,
        height: pageHeightPt,
      });

      await new Promise((r) => setTimeout(r, 20));
    }

    onProgress?.({
      current: deck.slideCount,
      total: deck.slideCount,
      percent: 98,
      label: `جاري حفظ ملف PDF (${deck.slideCount} شريحة)...`,
    });

    const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
    onProgress?.({
      current: deck.slideCount,
      total: deck.slideCount,
      percent: 100,
      label: 'تم التحويل بنجاح!',
    });

    return {
      bytes: pdfBytes,
      pageCount: deck.slideCount,
      widthPt: pageWidthPt,
      heightPt: pageHeightPt,
    };
  } finally {
    try {
      root.unmount();
    } catch {
      // ignore
    }
    host.remove();
    deck.revokeAll();
  }
}

/**
 * Exports a `.docx` document (either from an already-rendered virtual A4 DOM element
 * or directly from raw `.docx` bytes) into clean, uncropped A4 PDF pages (595.28 x 841.89 pt).
 */
export async function exportDocxToVisualPdf({ bytes, sourceElement, onProgress } = {}) {
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // ignore
  }

  const host = createOffscreenHost(VIRTUAL_A4_WIDTH_PX);
  const styleTag = document.createElement('style');
  styleTag.textContent = DOCX_A4_NORMALIZED_CSS;
  host.appendChild(styleTag);

  const measureRoot = document.createElement('div');
  measureRoot.className = 'ap-docx-a4-root';
  measureRoot.style.width = `${VIRTUAL_A4_WIDTH_PX}px`;
  measureRoot.style.background = '#FFFFFF';
  host.appendChild(measureRoot);

  try {
    if (sourceElement) {
      const sections = sourceElement.querySelectorAll('section.ap-docx');
      if (sections.length > 0) {
        sections.forEach((sec) => {
          const cloned = sec.cloneNode(true);
          cloned.style.margin = '0';
          cloned.style.borderRadius = '0';
          cloned.style.boxShadow = 'none';
          measureRoot.appendChild(cloned);
        });
      } else {
        const cloned = sourceElement.cloneNode(true);
        cloned.style.transform = 'none';
        cloned.style.margin = '0';
        cloned.style.borderRadius = '0';
        cloned.style.boxShadow = 'none';
        measureRoot.appendChild(cloned);
      }
    } else if (bytes) {
      const safeBuf =
        bytes instanceof Uint8Array
          ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
          : bytes instanceof ArrayBuffer
            ? bytes.slice(0)
            : new Uint8Array(bytes).buffer;

      let renderedPrimary = false;
      try {
        const docxPreview = await import('docx-preview');
        const renderAsync = docxPreview?.renderAsync || docxPreview?.default?.renderAsync;
        if (typeof renderAsync === 'function') {
          await renderAsync(safeBuf, measureRoot, undefined, {
            className: 'ap-docx',
            inWrapper: true,
            ignoreWidth: false,
            ignoreHeight: false,
            ignoreFonts: false,
            breakPages: true,
            useBase64URL: true,
          });
          renderedPrimary = Boolean(measureRoot.textContent?.trim() || measureRoot.querySelector('img, table'));
        }
      } catch {
        renderedPrimary = false;
      }

      if (!renderedPrimary) {
        const mammothMod = await import('mammoth');
        const mammoth = mammothMod?.default || mammothMod;
        const result = await mammoth.convertToHtml({ arrayBuffer: safeBuf });
        const cleanHtml = DOMPurify.sanitize(result?.value || '', {
          USE_PROFILES: { html: true },
        });
        measureRoot.innerHTML = '';
        const article = document.createElement('article');
        article.className = 'ap-docx-fallback';
        article.setAttribute('dir', 'auto');
        article.innerHTML = cleanHtml;
        measureRoot.appendChild(article);
      }
    } else {
      throw new Error('NO_DOCX_SOURCE');
    }

    normalizeDocxDomElement(measureRoot);
    await waitForFontsAndImages(measureRoot);

    // Collect logical section blocks (either docx-preview <section.ap-docx> pages or single fallback article)
    const sectionNodes = Array.from(measureRoot.querySelectorAll('section.ap-docx'));
    const logicalBlocks =
      sectionNodes.length > 0
        ? sectionNodes
        : Array.from(measureRoot.children).filter((el) => el.nodeType === 1);

    if (logicalBlocks.length === 0) {
      logicalBlocks.push(measureRoot);
    }

    const pageTasks = [];
    for (const block of logicalBlocks) {
      const blockRect = block.getBoundingClientRect();
      const totalH = Math.max(1, Math.ceil(block.scrollHeight || blockRect.height));
      if (totalH <= VIRTUAL_A4_HEIGHT_PX + 12) {
        pageTasks.push({
          block,
          start: 0,
          end: Math.min(VIRTUAL_A4_HEIGHT_PX, totalH),
          height: Math.min(VIRTUAL_A4_HEIGHT_PX, totalH),
        });
      } else {
        const avoidBoxes = Array.from(
          block.querySelectorAll('tr, p, h1, h2, h3, h4, h5, h6, li, img')
        ).map((el) => {
          const r = el.getBoundingClientRect();
          return {
            top: r.top - blockRect.top,
            bottom: r.bottom - blockRect.top,
          };
        });
        const slices = computeA4SliceBounds({
          totalHeight: totalH,
          pageHeight: VIRTUAL_A4_HEIGHT_PX,
          avoidBoxes,
        });
        for (const s of slices) {
          pageTasks.push({ block, start: s.start, end: s.end, height: s.height });
        }
      }
    }

    const totalPages = Math.max(1, pageTasks.length);
    const pixelRatio = isMobileViewport() ? 1.75 : 2;
    const pdfDoc = await PDFDocument.create();

    // Dedicated 794 x 1123 page capture frame
    const pageFrame = document.createElement('div');
    pageFrame.className = 'ap-docx-a4-root';
    pageFrame.style.width = `${VIRTUAL_A4_WIDTH_PX}px`;
    pageFrame.style.height = `${VIRTUAL_A4_HEIGHT_PX}px`;
    pageFrame.style.background = '#FFFFFF';
    pageFrame.style.overflow = 'hidden';
    pageFrame.style.position = 'relative';

    const clipBox = document.createElement('div');
    clipBox.style.width = `${VIRTUAL_A4_WIDTH_PX}px`;
    clipBox.style.overflow = 'hidden';
    clipBox.style.position = 'relative';
    pageFrame.appendChild(clipBox);
    host.appendChild(pageFrame);

    let lastBlock = null;
    let mountedClone = null;

    for (let i = 0; i < totalPages; i += 1) {
      const task = pageTasks[i];
      onProgress?.({
        current: i + 1,
        total: totalPages,
        percent: Math.min(95, Math.round(((i + 0.5) / totalPages) * 92)),
        label: `جاري تحويل الصفحة ${i + 1} من ${totalPages}...`,
      });

      if (task.block !== lastBlock) {
        clipBox.innerHTML = '';
        mountedClone = task.block.cloneNode(true);
        mountedClone.style.margin = '0';
        mountedClone.style.boxShadow = 'none';
        mountedClone.style.borderRadius = '0';
        clipBox.appendChild(mountedClone);
        lastBlock = task.block;
      }

      clipBox.style.height = `${Math.min(VIRTUAL_A4_HEIGHT_PX, Math.max(1, task.height))}px`;
      if (mountedClone) {
        mountedClone.style.transform = `translateY(-${task.start}px)`;
      }

      await waitForFontsAndImages(pageFrame);
      const jpgBytes = await captureElementToJpegBytes(pageFrame, {
        width: VIRTUAL_A4_WIDTH_PX,
        height: VIRTUAL_A4_HEIGHT_PX,
        pixelRatio,
        backgroundColor: '#FFFFFF',
      });

      const embedded = await pdfDoc.embedJpg(jpgBytes);
      const page = pdfDoc.addPage([A4_PT_W, A4_PT_H]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: A4_PT_W,
        height: A4_PT_H,
      });

      await new Promise((r) => setTimeout(r, 20));
    }

    const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
    onProgress?.({
      current: totalPages,
      total: totalPages,
      percent: 100,
      label: 'تم التحويل بنجاح!',
    });

    return {
      bytes: pdfBytes,
      pageCount: totalPages,
      widthPt: A4_PT_W,
      heightPt: A4_PT_H,
    };
  } finally {
    host.remove();
  }
}
