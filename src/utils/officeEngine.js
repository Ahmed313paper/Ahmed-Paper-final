import { PDFDocument, rgb } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph, TextRun, ImageRun, AlignmentType } from 'docx';
import PptxGenJS from 'pptxgenjs';
import { computeHeaderMetrics, renderCalligraphicHeaderPng } from './blankPdfEngine.js';
import { yieldToMain } from './format.js';

const A4_PT_W = 595.28;
const A4_PT_H = 841.89;
const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

export function hasArabicText(text) {
  return ARABIC_CHAR_RE.test(String(text || ''));
}

/**
 * Parses a .docx ArrayBuffer using mammoth into structured HTML + plain paragraphs
 * for live preview and crisp RTL/LTR PDF pagination.
 */
export async function parseDocxBuffer(arrayBuffer) {
  const mammothMod = await import('mammoth');
  const mammoth = mammothMod?.default || mammothMod;
  const htmlRes = await mammoth.convertToHtml({ arrayBuffer });
  const rawRes = await mammoth.extractRawText({ arrayBuffer });
  const html = htmlRes.value || '';
  const rawText = rawRes.value || '';
  const isRtl = hasArabicText(rawText);

  // Build structured blocks from HTML when in browser, or fallback from rawText in Node tests
  const blocks = [];
  if (typeof DOMParser !== 'undefined' && html) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const children = Array.from(doc.body.children);
    for (const el of children) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'table') {
        const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
          Array.from(tr.querySelectorAll('th,td')).map((td) => (td.textContent || '').trim())
        );
        if (rows.length > 0) blocks.push({ type: 'table', rows });
      } else if (/^h[1-6]$/.test(tag)) {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ type: 'heading', level: Number(tag[1]) || 2, text });
      } else if (tag === 'ul' || tag === 'ol') {
        Array.from(el.querySelectorAll('li')).forEach((li, idx) => {
          const text = (li.textContent || '').trim();
          if (text) {
            blocks.push({
              type: 'paragraph',
              text: tag === 'ol' ? `${idx + 1}. ${text}` : `• ${text}`,
            });
          }
        });
      } else {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ type: 'paragraph', text });
      }
    }
  }

  if (blocks.length === 0 && rawText.trim()) {
    rawText
      .split(/\r?\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => blocks.push({ type: 'paragraph', text: line }));
  }

  return { html, rawText, blocks, isRtl };
}

/**
 * Parses an Excel (.xlsx / .xls / .csv) ArrayBuffer using SheetJS (xlsx)
 * into clean sheet tables + preview HTML.
 */
export function parseSpreadsheetBuffer(arrayBuffer) {
  const wb = XLSX.read(arrayBuffer, { type: 'array' });
  const sheets = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    const cleanedRows = rows
      .filter((r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== ''))
      .map((r) => r.map((cell) => String(cell ?? '').trim()));
    return { name, rows: cleanedRows };
  });

  const sampleText = sheets
    .flatMap((s) => s.rows.slice(0, 15).flat())
    .join(' ');
  const isRtl = hasArabicText(sampleText);

  return { sheets, isRtl };
}

/**
 * Renders structured Word/Excel blocks onto high-DPI A4 HTML5 canvases so Arabic connected glyphs,
 * RTL direction, headings, and Excel table grids render with 100% accuracy into pdf-lib.
 */
async function renderBlocksToA4PngPages(blocks, { isRtl = true, topReservedRatio = 0.085 } = {}) {
  if (typeof document === 'undefined') {
    return [];
  }
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // ignore
  }

  const pageW = 1240; // ~150 DPI A4 width
  const pageH = 1754; // ~150 DPI A4 height
  const padX = 88;
  const topY = Math.round(pageH * topReservedRatio) + 46;
  const bottomLimit = pageH - 86;
  const contentW = pageW - padX * 2;
  const fontFamily = isRtl
    ? '"Cairo", system-ui, sans-serif'
    : '"Inter", system-ui, sans-serif';

  const pages = [];

  const createPageCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageW, pageH);
    ctx.textBaseline = 'top';
    pages.push(canvas);
    return { canvas, ctx, cursorY: topY };
  };

  let cur = createPageCanvas();

  const ensureSpace = (neededH) => {
    if (cur.cursorY + neededH > bottomLimit) {
      cur = createPageCanvas();
    }
  };

  const wrapTextLines = (ctx, text, maxWidth) => {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let currentLine = '';
    for (const word of words) {
      const test = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        currentLine = test;
      }
    }
    if (currentLine) lines.push(currentLine);
    return lines.length > 0 ? lines : [''];
  };

  for (const block of blocks) {
    if (block.type === 'sheet-title') {
      ensureSpace(64);
      cur.ctx.font = `700 32px ${fontFamily}`;
      cur.ctx.fillStyle = '#E52521';
      cur.ctx.textAlign = isRtl ? 'right' : 'left';
      cur.ctx.direction = isRtl ? 'rtl' : 'ltr';
      cur.ctx.fillText(block.text, isRtl ? pageW - padX : padX, cur.cursorY);
      cur.cursorY += 52;
      continue;
    }

    if (block.type === 'heading') {
      const size = block.level === 1 ? 38 : block.level === 2 ? 31 : 26;
      const lineH = Math.round(size * 1.48);
      cur.ctx.font = `700 ${size}px ${fontFamily}`;
      const lines = wrapTextLines(cur.ctx, block.text, contentW);
      ensureSpace(lines.length * lineH + 18);
      cur.ctx.fillStyle = '#09090B';
      cur.ctx.textAlign = isRtl ? 'right' : 'left';
      cur.ctx.direction = isRtl ? 'rtl' : 'ltr';
      for (const line of lines) {
        cur.ctx.fillText(line, isRtl ? pageW - padX : padX, cur.cursorY);
        cur.cursorY += lineH;
      }
      cur.cursorY += 14;
      continue;
    }

    if (block.type === 'paragraph') {
      const size = 23;
      const lineH = 38;
      cur.ctx.font = `400 ${size}px ${fontFamily}`;
      const blockRtl = hasArabicText(block.text) || isRtl;
      const lines = wrapTextLines(cur.ctx, block.text, contentW);
      cur.ctx.fillStyle = '#18181B';
      cur.ctx.textAlign = blockRtl ? 'right' : 'left';
      cur.ctx.direction = blockRtl ? 'rtl' : 'ltr';
      for (const line of lines) {
        ensureSpace(lineH);
        cur.ctx.font = `400 ${size}px ${fontFamily}`;
        cur.ctx.fillStyle = '#18181B';
        cur.ctx.textAlign = blockRtl ? 'right' : 'left';
        cur.ctx.direction = blockRtl ? 'rtl' : 'ltr';
        cur.ctx.fillText(line, blockRtl ? pageW - padX : padX, cur.cursorY);
        cur.cursorY += lineH;
      }
      cur.cursorY += 12;
      continue;
    }

    if (block.type === 'table' && Array.isArray(block.rows) && block.rows.length > 0) {
      const maxCols = Math.max(1, Math.min(10, Math.max(...block.rows.map((r) => r.length))));
      const colW = contentW / maxCols;
      const rowH = 44;

      for (let rIdx = 0; rIdx < block.rows.length; rIdx++) {
        ensureSpace(rowH + 2);
        const row = block.rows[rIdx];
        const isHeader = rIdx === 0;

        for (let cIdx = 0; cIdx < maxCols; cIdx++) {
          const visualCol = isRtl ? maxCols - 1 - cIdx : cIdx;
          const cellX = padX + visualCol * colW;
          const cellY = cur.cursorY;

          cur.ctx.fillStyle = isHeader ? '#F4F4F5' : rIdx % 2 === 0 ? '#FFFFFF' : '#FAFAFA';
          cur.ctx.fillRect(cellX, cellY, colW, rowH);
          cur.ctx.strokeStyle = '#D4D4D8';
          cur.ctx.lineWidth = 1.2;
          cur.ctx.strokeRect(cellX, cellY, colW, rowH);

          const rawVal = String(row[cIdx] ?? '');
          cur.ctx.font = `${isHeader ? '700' : '400'} 19px ${fontFamily}`;
          cur.ctx.fillStyle = '#09090B';
          cur.ctx.textAlign = isRtl ? 'right' : 'left';
          cur.ctx.direction = isRtl ? 'rtl' : 'ltr';

          // Truncate gracefully inside cell
          let displayVal = rawVal;
          while (displayVal.length > 1 && cur.ctx.measureText(displayVal).width > colW - 16) {
            displayVal = `${displayVal.slice(0, -2)}…`;
          }
          cur.ctx.fillText(
            displayVal,
            isRtl ? cellX + colW - 8 : cellX + 8,
            cellY + 11
          );
        }

        cur.cursorY += rowH;
      }
      cur.cursorY += 24;
    }
  }

  const pngPages = [];
  for (const canvas of pages) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      pngPages.push(new Uint8Array(await blob.arrayBuffer()));
    }
    await yieldToMain();
  }
  return pngPages;
}

/**
 * Converts parsed Word (.docx) or Excel (.xlsx/.xls/.csv) blocks into a crisp A4 PDF
 * with optional signature "Ahmed's Paper ©" top page header.
 */
export async function convertOfficeBlocksToPdf(
  blocks,
  { isRtl = true, includeHeader = true } = {},
  onProgress = () => {}
) {
  onProgress({ percent: 20, label: isRtl ? 'جاري تنسيق الصفحات...' : 'Laying out pages...' });
  const pngPages = await renderBlocksToA4PngPages(blocks, {
    isRtl,
    topReservedRatio: includeHeader ? 0.082 : 0.04,
  });

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setProducer("Ahmed's Paper V2.5");

  let embeddedHeaderImg = null;
  let headerAspect = 360 / 64;
  const metrics = computeHeaderMetrics(A4_PT_W, A4_PT_H);

  if (includeHeader) {
    try {
      const rendered = await renderCalligraphicHeaderPng('white');
      if (rendered?.bytes) {
        embeddedHeaderImg = await pdfDoc.embedPng(rendered.bytes);
        headerAspect = rendered.aspectRatio || headerAspect;
      }
    } catch {
      embeddedHeaderImg = null;
    }
  }

  const headerImgH = Math.min(metrics.headerHeight * 0.72, metrics.titleFontPt * 1.48);
  const headerImgW = headerImgH * headerAspect;
  const headerImgX = (A4_PT_W - headerImgW) / 2;
  const headerImgY = metrics.dividerY + (metrics.headerHeight - headerImgH) * 0.45;

  const total = Math.max(1, pngPages.length);
  if (pngPages.length === 0) {
    pdfDoc.addPage([A4_PT_W, A4_PT_H]);
  } else {
    for (let i = 0; i < pngPages.length; i++) {
      onProgress({
        percent: Math.min(95, Math.round(30 + ((i + 1) / total) * 65)),
        label: isRtl
          ? `جاري بناء الصفحة ${i + 1} من ${total}...`
          : `Building page ${i + 1} of ${total}...`,
      });
      const page = pdfDoc.addPage([A4_PT_W, A4_PT_H]);
      const img = await pdfDoc.embedPng(pngPages[i]);
      page.drawImage(img, { x: 0, y: 0, width: A4_PT_W, height: A4_PT_H });

      if (includeHeader) {
        if (embeddedHeaderImg) {
          page.drawImage(embeddedHeaderImg, {
            x: headerImgX,
            y: headerImgY,
            width: headerImgW,
            height: headerImgH,
          });
        }
        page.drawLine({
          start: { x: metrics.sidePad, y: metrics.dividerY },
          end: { x: A4_PT_W - metrics.sidePad, y: metrics.dividerY },
          thickness: metrics.dividerThickness,
          color: rgb(0, 0, 0),
        });
      }
      await yieldToMain();
    }
  }

  const bytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress({ percent: 100, label: isRtl ? 'تم التحويل بنجاح!' : 'Conversion complete!' });
  return { bytes, outputPageCount: pdfDoc.getPageCount() };
}

/**
 * PDF → Word (.docx) — Exact Layout Mode (Recommended)
 * Renders each page at high DPI via pdfjs-dist and embeds cleanly in .docx so Arabic/tables never break.
 */
export async function convertPdfToDocxExact(pdfBytes, openPdfJsDocFn, onProgress = () => {}) {
  const pdfJsDoc = await openPdfJsDocFn(pdfBytes);
  const totalPages = pdfJsDoc.numPages;
  const children = [];

  for (let p = 1; p <= totalPages; p++) {
    onProgress({
      percent: Math.round(((p - 0.5) / totalPages) * 90),
      label: `Rendering page ${p} / ${totalPages}...`,
    });
    const page = await pdfJsDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const imgData = new Uint8Array(await blob.arrayBuffer());

    // Fit cleanly inside standard A4 Word content width (~600px) preserving aspect ratio
    const maxWordW = 600;
    const ratio = viewport.height / viewport.width;
    const targetW = maxWordW;
    const targetH = Math.min(840, Math.round(targetW * ratio));

    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        pageBreakBefore: p > 1,
        children: [
          new ImageRun({
            data: imgData,
            transformation: { width: targetW, height: targetH },
            type: 'png',
          }),
        ],
      })
    );
    await yieldToMain();
  }

  try {
    await pdfJsDoc.destroy();
  } catch {
    // ignore
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: { top: 500, right: 500, bottom: 500, left: 500 },
          },
        },
        children,
      },
    ],
  });

  onProgress({ percent: 96, label: 'Packaging Word (.docx)...' });
  const blob = await Packer.toBlob(doc);
  onProgress({ percent: 100, label: 'Done!' });
  return { blob, pageCount: totalPages };
}

/**
 * PDF → Word (.docx) — Editable Text Mode
 * Extracts text content per page and creates editable RTL/LTR Word paragraphs.
 */
export async function convertPdfToDocxEditable(pdfBytes, openPdfJsDocFn, onProgress = () => {}) {
  const pdfJsDoc = await openPdfJsDocFn(pdfBytes);
  const totalPages = pdfJsDoc.numPages;
  const children = [];

  for (let p = 1; p <= totalPages; p++) {
    onProgress({
      percent: Math.round(((p - 0.5) / totalPages) * 90),
      label: `Extracting text from page ${p} / ${totalPages}...`,
    });
    const page = await pdfJsDoc.getPage(p);
    const textContent = await page.getTextContent();

    // Group items by approximate Y coordinate into logical lines
    const linesMap = [];
    for (const item of textContent.items || []) {
      const str = String(item.str || '');
      if (!str.trim()) continue;
      const y = Math.round((item.transform?.[5] ?? 0) / 6) * 6;
      const existing = linesMap.find((l) => Math.abs(l.y - y) <= 6);
      if (existing) {
        existing.parts.push(str);
      } else {
        linesMap.push({ y, parts: [str] });
      }
    }

    linesMap.sort((a, b) => b.y - a.y);

    if (linesMap.length === 0) {
      children.push(
        new Paragraph({
          pageBreakBefore: p > 1,
          children: [new TextRun({ text: '' })],
        })
      );
    } else {
      linesMap.forEach((lineObj, idx) => {
        const lineText = lineObj.parts.join(' ').replace(/\s+/g, ' ').trim();
        const rtlLine = hasArabicText(lineText);
        children.push(
          new Paragraph({
            pageBreakBefore: p > 1 && idx === 0,
            bidirectional: rtlLine,
            alignment: rtlLine ? AlignmentType.RIGHT : AlignmentType.LEFT,
            children: [
              new TextRun({
                text: lineText,
                rightToLeft: rtlLine,
                size: 24,
              }),
            ],
          })
        );
      });
    }
    await yieldToMain();
  }

  try {
    await pdfJsDoc.destroy();
  } catch {
    // ignore
  }

  const doc = new Document({
    sections: [{ children }],
  });

  onProgress({ percent: 96, label: 'Packaging Word (.docx)...' });
  const blob = await Packer.toBlob(doc);
  onProgress({ percent: 100, label: 'Done!' });
  return { blob, pageCount: totalPages };
}

/**
 * PDF → PowerPoint (.pptx)
 * Renders each PDF page as a high-res image slide inside a real .pptx file.
 */
export async function convertPdfToPptx(pdfBytes, openPdfJsDocFn, onProgress = () => {}) {
  const pdfJsDoc = await openPdfJsDocFn(pdfBytes);
  const totalPages = pdfJsDoc.numPages;

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.author = "Ahmed's Paper V2.5";

  const slideW = 10;
  const slideH = 5.625;

  for (let p = 1; p <= totalPages; p++) {
    onProgress({
      percent: Math.round(((p - 0.5) / totalPages) * 90),
      label: `Building slide ${p} / ${totalPages}...`,
    });
    const page = await pdfJsDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;

    const dataUrl = canvas.toDataURL('image/png');
    const slide = pptx.addSlide();

    const imgAspect = canvas.width / canvas.height;
    const slideAspect = slideW / slideH;
    let drawW;
    let drawH;
    if (imgAspect > slideAspect) {
      drawW = slideW;
      drawH = slideW / imgAspect;
    } else {
      drawH = slideH;
      drawW = slideH * imgAspect;
    }
    const x = (slideW - drawW) / 2;
    const y = (slideH - drawH) / 2;

    slide.addImage({
      data: dataUrl,
      x,
      y,
      w: drawW,
      h: drawH,
    });
    await yieldToMain();
  }

  try {
    await pdfJsDoc.destroy();
  } catch {
    // ignore
  }

  onProgress({ percent: 96, label: 'Packaging PowerPoint (.pptx)...' });
  const blob = await pptx.write({ outputType: 'blob' });
  onProgress({ percent: 100, label: 'Done!' });
  return { blob, pageCount: totalPages };
}
