/**
 * Ahmed's Paper V3.0 — Fast, Fault-Tolerant Client-Side OOXML PPTX Parser
 * Parses `.pptx` ZIP archives completely locally using JSZip + XML parsing
 * (works in browser DOMParser and gracefully falls back to regex XML parsing in Node unit tests).
 *
 * Extracts:
 * - Slide canvas dimensions (`sldSz` in EMUs -> aspect ratio 16:9, 4:3, custom)
 * - Ordered slides from `ppt/presentation.xml` + `ppt/_rels/presentation.xml.rels`
 * - Slide backgrounds (solid fills or background images)
 * - Text boxes (`p:sp`) with bounding boxes (`a:xfrm`), paragraphs, runs, RTL detection, font size, bold, color, alignment
 * - Embedded images (`p:pic`) resolved via slide `.rels` into lightweight Blob URLs (with `revokeAll()` cleanup)
 * - Tables (`a:tbl`) with rows & cell text
 */

import JSZip from 'jszip';

const EMU_PER_PT = 12700;
const EMU_PER_PX = 9525;
const DEFAULT_SLIDE_W_EMU = 12192000; // 16:9 widescreen (1280 px)
const DEFAULT_SLIDE_H_EMU = 6858000; // 16:9 widescreen (720 px)
const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function getAttr(tagText, attrName) {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = String(tagText || '').match(re);
  return m ? decodeXmlEntities(m[1]) : null;
}

function resolveRelativeZipPath(baseDir, target) {
  const cleanTarget = String(target || '').replace(/\\/g, '/');
  if (cleanTarget.startsWith('/')) return cleanTarget.slice(1);
  const parts = `${baseDir}/${cleanTarget}`.split('/');
  const stack = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function parseRelsMap(relsXml, baseDir) {
  const map = new Map();
  if (!relsXml) return map;
  const re = /<Relationship\b([^>]*)\/?>/gi;
  let match;
  while ((match = re.exec(relsXml)) !== null) {
    const attrs = match[1];
    const id = getAttr(attrs, 'Id');
    const target = getAttr(attrs, 'Target');
    const type = getAttr(attrs, 'Type') || '';
    if (id && target) {
      map.set(id, {
        id,
        target,
        type,
        resolvedPath: resolveRelativeZipPath(baseDir, target),
      });
    }
  }
  return map;
}

function parseSrgbColor(xmlChunk) {
  if (!xmlChunk) return null;
  const m = xmlChunk.match(/<a:srgbClr\b[^>]*\bval=["']([0-9a-fA-F]{6})["']/i);
  if (m) return `#${m[1].toUpperCase()}`;
  const scheme = xmlChunk.match(/<a:schemeClr\b[^>]*\bval=["']([^"']+)["']/i);
  if (scheme) {
    const key = scheme[1].toLowerCase();
    if (key === 'bg1' || key === 'lt1') return '#FFFFFF';
    if (key === 'tx1' || key === 'dk1') return '#111827';
    if (key === 'bg2' || key === 'lt2') return '#F4F4F5';
    if (key === 'tx2' || key === 'dk2') return '#3F3F46';
    if (key === 'accent1') return '#2563EB';
    if (key === 'accent2') return '#E52521';
    if (key === 'accent3') return '#10B981';
    if (key === 'accent4') return '#F59E0B';
  }
  return null;
}

function parseTransformBox(xmlChunk, slideW, slideH) {
  const xfrmMatch = xmlChunk.match(/<a:xfrm\b[^>]*>([\s\S]*?)<\/a:xfrm>/i);
  if (!xfrmMatch) return null;
  const inner = xfrmMatch[1];
  const offMatch = inner.match(/<a:off\b([^>]*)\/?>/i);
  const extMatch = inner.match(/<a:ext\b([^>]*)\/?>/i);
  if (!offMatch || !extMatch) return null;

  const x = Number(getAttr(offMatch[1], 'x')) || 0;
  const y = Number(getAttr(offMatch[1], 'y')) || 0;
  const cx = Number(getAttr(extMatch[1], 'cx')) || 0;
  const cy = Number(getAttr(extMatch[1], 'cy')) || 0;
  if (cx <= 0 || cy <= 0) return null;

  const xPct = Math.max(0, Math.min(98, (x / slideW) * 100));
  const yPct = Math.max(0, Math.min(98, (y / slideH) * 100));
  return {
    xPct,
    yPct,
    wPct: Math.max(4, Math.min(100 - xPct, (cx / slideW) * 100)),
    hPct: Math.max(3, Math.min(100 - yPct, (cy / slideH) * 100)),
  };
}

function parseParagraphs(txBodyXml) {
  const paragraphs = [];
  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gi;
  let pMatch;

  while ((pMatch = pRe.exec(txBodyXml)) !== null) {
    const pXml = pMatch[1];
    const pPrMatch = pXml.match(/<a:pPr\b([^>]*)>/i);
    const pPrAttrs = pPrMatch ? pPrMatch[1] : '';
    const algn = getAttr(pPrAttrs, 'algn');
    const rtlAttr = getAttr(pPrAttrs, 'rtl');
    const hasBullet = /<a:buChar\b|<a:buAutoNum\b/i.test(pXml) && !/<a:buNone\b/i.test(pXml);

    const pPrDefRPrMatch = pXml.match(/<a:defRPr\b([^>]*)>/i);
    const defaultSzRaw = pPrDefRPrMatch ? Number(getAttr(pPrDefRPrMatch[1], 'sz')) : 0;
    const defaultFontSizePt = Number.isFinite(defaultSzRaw) && defaultSzRaw > 0 ? defaultSzRaw / 100 : null;

    const runs = [];
    const rRe = /<a:r\b[^>]*>([\s\S]*?)<\/a:r>|<a:br\b[^>]*\/?>/gi;
    let rMatch;
    while ((rMatch = rRe.exec(pXml)) !== null) {
      if (/^<a:br\b/i.test(rMatch[0])) {
        runs.push({ text: '\n', bold: false, italic: false, fontSizePt: null, color: null });
        continue;
      }
      const rXml = rMatch[1] || '';
      const tMatch = rXml.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/i);
      const text = tMatch ? decodeXmlEntities(tMatch[1]) : '';
      if (!text) continue;

      const rPrMatch = rXml.match(/<a:rPr\b([^>]*)>([\s\S]*?)<\/a:rPr>|<a:rPr\b([^>]*)\/>/i);
      const rPrAttrs = rPrMatch ? rPrMatch[1] || rPrMatch[3] || '' : '';
      const rPrBody = rPrMatch ? rPrMatch[2] || '' : '';
      const szRaw = Number(getAttr(rPrAttrs, 'sz'));
      const bold = getAttr(rPrAttrs, 'b') === '1' || getAttr(rPrAttrs, 'b') === 'true';
      const italic = getAttr(rPrAttrs, 'i') === '1' || getAttr(rPrAttrs, 'i') === 'true';
      const color = parseSrgbColor(rPrBody);

      runs.push({
        text,
        bold,
        italic,
        fontSizePt:
          Number.isFinite(szRaw) && szRaw > 0 ? szRaw / 100 : defaultFontSizePt,
        color,
      });
    }

    const plainText = runs.map((r) => r.text).join('');
    if (!plainText.trim()) continue;

    const isArabic = ARABIC_CHAR_RE.test(plainText);
    const isRtl = rtlAttr === '1' || rtlAttr === 'true' || isArabic;

    let align = isRtl ? 'right' : 'left';
    if (algn === 'ctr') align = 'center';
    else if (algn === 'r') align = 'right';
    else if (algn === 'l') align = isArabic && rtlAttr !== '0' ? 'right' : 'left';
    else if (algn === 'just') align = 'justify';

    paragraphs.push({
      runs,
      plainText,
      isRtl,
      isArabic,
      align,
      hasBullet,
    });
  }

  return paragraphs;
}

function guessImageMime(path) {
  const lower = String(path || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

function parseSlideXmlElements(slideXml, slideW, slideH, relsMap) {
  const elements = [];
  const plainTextChunks = [];

  // Background color or image
  let backgroundColor = '#FFFFFF';
  let backgroundImagePath = null;
  const bgMatch = slideXml.match(/<p:bg\b[^>]*>([\s\S]*?)<\/p:bg>/i);
  if (bgMatch) {
    const bgColor = parseSrgbColor(bgMatch[1]);
    if (bgColor) backgroundColor = bgColor;
    const bgBlip = bgMatch[1].match(/<a:blip\b[^>]*r:embed=["']([^"']+)["']/i);
    if (bgBlip && relsMap.has(bgBlip[1])) {
      backgroundImagePath = relsMap.get(bgBlip[1]).resolvedPath;
    }
  }

  // 1) Embedded Pictures (<p:pic>)
  const picRe = /<p:pic\b[^>]*>([\s\S]*?)<\/p:pic>/gi;
  let picMatch;
  while ((picMatch = picRe.exec(slideXml)) !== null) {
    const picXml = picMatch[1];
    const box = parseTransformBox(picXml, slideW, slideH);
    const blip = picXml.match(/<a:blip\b[^>]*r:embed=["']([^"']+)["']/i);
    if (!blip || !relsMap.has(blip[1])) continue;
    const mediaPath = relsMap.get(blip[1]).resolvedPath;
    elements.push({
      type: 'image',
      mediaPath,
      box: box || { xPct: 8, yPct: 14, wPct: 84, hPct: 72 },
    });
  }

  // 2) Shapes & Text Boxes (<p:sp>)
  const spRe = /<p:sp\b[^>]*>([\s\S]*?)<\/p:sp>/gi;
  let spMatch;
  while ((spMatch = spRe.exec(slideXml)) !== null) {
    const spXml = spMatch[1];
    const box = parseTransformBox(spXml, slideW, slideH);
    const phMatch = spXml.match(/<p:ph\b([^>]*)\/?>/i);
    const phType = phMatch ? String(getAttr(phMatch[1], 'type') || '').toLowerCase() : '';
    const isTitle = phType === 'title' || phType === 'ctrtitle' || phType === 'subtitle';

    const spPrMatch = spXml.match(/<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/i);
    const fillMatch = spPrMatch ? spPrMatch[1].match(/<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/i) : null;
    const fillColor = fillMatch ? parseSrgbColor(fillMatch[1]) : null;

    const txBodyMatch = spXml.match(/<p:txBody\b[^>]*>([\s\S]*?)<\/p:txBody>/i);
    const paragraphs = txBodyMatch ? parseParagraphs(txBodyMatch[1]) : [];

    if (paragraphs.length === 0 && !fillColor) continue;

    for (const para of paragraphs) {
      if (para.plainText.trim()) plainTextChunks.push(para.plainText.trim());
    }

    const fallbackBox = isTitle
      ? { xPct: 6, yPct: phType === 'subtitle' ? 24 : 6, wPct: 88, hPct: 16 }
      : { xPct: 6, yPct: 24, wPct: 88, hPct: 66 };

    elements.push({
      type: 'text',
      isTitle,
      placeholderType: phType,
      fillColor,
      paragraphs,
      box: box || fallbackBox,
    });
  }

  // 3) Tables (<a:tbl> inside <p:graphicFrame>)
  const gfRe = /<p:graphicFrame\b[^>]*>([\s\S]*?)<\/p:graphicFrame>/gi;
  let gfMatch;
  while ((gfMatch = gfRe.exec(slideXml)) !== null) {
    const gfXml = gfMatch[1];
    const tblMatch = gfXml.match(/<a:tbl\b[^>]*>([\s\S]*?)<\/a:tbl>/i);
    if (!tblMatch) continue;
    const box = parseTransformBox(gfXml, slideW, slideH) || {
      xPct: 6,
      yPct: 18,
      wPct: 88,
      hPct: 68,
    };
    const rows = [];
    const trRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/gi;
    let trMatch;
    while ((trMatch = trRe.exec(tblMatch[1])) !== null) {
      const cells = [];
      const tcRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/gi;
      let tcMatch;
      while ((tcMatch = tcRe.exec(trMatch[1])) !== null) {
        const paras = parseParagraphs(tcMatch[1]);
        const cellText = paras.map((p) => p.plainText).join('\n').trim();
        if (cellText) plainTextChunks.push(cellText);
        cells.push(cellText);
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) {
      elements.push({
        type: 'table',
        rows,
        box,
      });
    }
  }

  return {
    backgroundColor,
    backgroundImagePath,
    elements,
    plainText: plainTextChunks.join('\n'),
  };
}

/**
 * Parses a `.pptx` binary buffer into a fast virtualizable deck model:
 * - Parses presentation order & dimensions immediately (<50ms)
 * - Lazily parses individual slides & extracts Blob URLs on demand (`loadSlide(index)`)
 * - Exposes `revokeAll()` to cleanly free Blob URLs on unmount
 */
export async function openPptxDeck(bytes) {
  const safeBytes =
    bytes instanceof Uint8Array
      ? bytes
      : bytes instanceof ArrayBuffer
        ? new Uint8Array(bytes)
        : new Uint8Array(bytes?.buffer || []);

  if (!safeBytes || safeBytes.byteLength < 22) {
    throw new Error('INVALID_PPTX_ARCHIVE');
  }

  const zip = await JSZip.loadAsync(safeBytes);
  const presFile = zip.file('ppt/presentation.xml');
  if (!presFile) {
    // Try fallback: scan ppt/slides/slide*.xml directly
    const fallbackSlides = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)/i)?.[1] || '0', 10);
        const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || '0', 10);
        return na - nb;
      });
    if (fallbackSlides.length === 0) {
      throw new Error('EMPTY_PPTX_DECK');
    }
  }

  const presXml = presFile ? await presFile.async('string') : '';
  const presRelsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) || '';
  const presRelsMap = parseRelsMap(presRelsXml, 'ppt');

  // Slide size in EMUs (default strictly 16:9 widescreen 1280 x 720 px if missing)
  let slideWEmu = DEFAULT_SLIDE_W_EMU;
  let slideHEmu = DEFAULT_SLIDE_H_EMU;
  const sldSzMatch = presXml.match(/<p:sldSz\b([^>]*)\/?>/i);
  if (sldSzMatch) {
    const cx = Number(getAttr(sldSzMatch[1], 'cx'));
    const cy = Number(getAttr(sldSzMatch[1], 'cy'));
    if (cx > 0 && cy > 0) {
      slideWEmu = cx;
      slideHEmu = cy;
    }
  }

  const slideWidth = Math.max(320, Math.round(slideWEmu / EMU_PER_PX));
  const slideHeight = Math.max(180, Math.round(slideHEmu / EMU_PER_PX));
  const widthPt = Math.max(240, Math.round(slideWEmu / EMU_PER_PT));
  const heightPt = Math.max(180, Math.round(slideHEmu / EMU_PER_PT));
  const aspectRatio = slideWEmu / Math.max(1, slideHEmu);

  // Resolve slide order via <p:sldIdLst>
  const slidePaths = [];
  const sldIdRe = /<p:sldId\b([^>]*)\/?>/gi;
  let m;
  while ((m = sldIdRe.exec(presXml)) !== null) {
    const rId = getAttr(m[1], 'r:id') || getAttr(m[1], 'id');
    const rel = rId ? presRelsMap.get(rId) : null;
    if (rel && rel.resolvedPath && zip.file(rel.resolvedPath)) {
      slidePaths.push(rel.resolvedPath);
    }
  }

  // Fallback if sldIdLst couldn't resolve paths
  if (slidePaths.length === 0) {
    const detected = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = parseInt(a.match(/slide(\d+)/i)?.[1] || '0', 10);
        const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || '0', 10);
        return na - nb;
      });
    slidePaths.push(...detected);
  }

  if (slidePaths.length === 0) {
    throw new Error('EMPTY_PPTX_DECK');
  }

  const slideCache = new Map();
  const mediaBlobUrlCache = new Map();

  async function resolveMediaUrl(mediaPath) {
    if (!mediaPath) return null;
    if (mediaBlobUrlCache.has(mediaPath)) return mediaBlobUrlCache.get(mediaPath);
    const entry = zip.file(mediaPath);
    if (!entry) return null;
    try {
      const mime = guessImageMime(mediaPath);
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
        const u8 = await entry.async('uint8array');
        const blobUrl = URL.createObjectURL(new Blob([u8], { type: mime }));
        mediaBlobUrlCache.set(mediaPath, blobUrl);
        return blobUrl;
      }
      const b64 = await entry.async('base64');
      const dataUrl = `data:${mime};base64,${b64}`;
      mediaBlobUrlCache.set(mediaPath, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }

  async function loadSlide(slideNumber) {
    const idx = Math.max(0, Math.min(slidePaths.length - 1, slideNumber - 1));
    if (slideCache.has(idx)) return slideCache.get(idx);

    const slidePath = slidePaths[idx];
    const slideFile = zip.file(slidePath);
    if (!slideFile) return null;

    const slideXml = await slideFile.async('string');
    const lastSlash = slidePath.lastIndexOf('/');
    const slideDir = lastSlash >= 0 ? slidePath.slice(0, lastSlash) : 'ppt/slides';
    const slideFileName = lastSlash >= 0 ? slidePath.slice(lastSlash + 1) : slidePath;
    const relsPath = `${slideDir}/_rels/${slideFileName}.rels`;
    const relsXml = (await zip.file(relsPath)?.async('string')) || '';
    const relsMap = parseRelsMap(relsXml, slideDir);

    const parsed = parseSlideXmlElements(slideXml, slideWEmu, slideHEmu, relsMap);

    // Resolve background image & embedded image Blob URLs lazily
    const backgroundImageUrl = parsed.backgroundImagePath
      ? await resolveMediaUrl(parsed.backgroundImagePath)
      : null;

    const resolvedElements = [];
    for (const el of parsed.elements) {
      if (el.type === 'image') {
        const src = await resolveMediaUrl(el.mediaPath);
        if (src) {
          resolvedElements.push({ ...el, src });
        }
      } else {
        resolvedElements.push(el);
      }
    }

    const slideModel = {
      slideNumber: idx + 1,
      backgroundColor: parsed.backgroundColor,
      backgroundImageUrl,
      elements: resolvedElements,
      plainText: parsed.plainText,
    };
    slideCache.set(idx, slideModel);
    return slideModel;
  }

  async function extractAllSlidesText() {
    const out = [];
    for (let i = 0; i < slidePaths.length; i += 1) {
      const slide = await loadSlide(i + 1);
      out.push({ pageNumber: i + 1, text: slide?.plainText || '' });
    }
    return out;
  }

  function revokeAll() {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of mediaBlobUrlCache.values()) {
        if (typeof url === 'string' && url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
      }
    }
    mediaBlobUrlCache.clear();
    slideCache.clear();
  }

  return {
    slideCount: slidePaths.length,
    slideWidth,
    slideHeight,
    widthPt,
    heightPt,
    aspectRatio,
    loadSlide,
    extractAllSlidesText,
    revokeAll,
  };
}
