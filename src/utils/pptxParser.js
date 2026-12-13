/**
 * Ahmed's Paper V3.2 — Client-Side OOXML PPTX Parser (Strict DOM XML Parsing)
 *
 * Uses native browser `DOMParser` (`application/xml`) with a pure-JS DOM tree parser fallback
 * for Node unit-test environments (NEVER regex string-slicing on `<a:tbl>` or `<p:sp>`).
 *
 * Extracts:
 * - Slide canvas dimensions (`<p:sldSz cx cy>`, px = emu / 9525, defaulting to 1280 x 720 16:9)
 * - Ordered slides from `ppt/presentation.xml` + `ppt/_rels/presentation.xml.rels`
 * - Theme color scheme (`ppt/theme/theme1.xml`) + tint/shade/lumMod adjustments
 * - Slide backgrounds (slide -> slideLayout -> slideMaster fallback: solid, gradient, image)
 * - Ordered `<p:spTree>` elements preserving z-index, including recursive `<p:grpSp>` groups
 * - Rich text frames (`<p:sp>`) with `<a:xfrm>`, `<a:p>`, `<a:r>`, `<a:t>`, RTL detection & bullets
 * - Full PowerPoint tables (`<p:graphicFrame>` -> `<a:tbl>`) with `<a:tblGrid>`, `<a:gridCol>`,
 *   `<a:tr>`, `<a:tc>`, `gridSpan`/`rowSpan`, cell fills, borders, and rich cell paragraphs
 * - Embedded images (`<p:pic>`) resolved via slide `.rels` into Blob URLs or Data URLs
 */

const EMU_PER_PT = 12700;
const EMU_PER_PX = 9525;
const DEFAULT_SLIDE_W_EMU = 12192000; // 16:9 widescreen (1280 px = 960 pt)
const DEFAULT_SLIDE_H_EMU = 6858000; // 16:9 widescreen (720 px = 540 pt)
const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const STRAY_OOXML_TAG_RE = /<\??\/?(?:a|p|r|mc|xdr|pic|c|dgm|wp|o|v|w):[a-zA-Z0-9_.-]+(?:\s[^>]*)?\/?>/gi;

const DEFAULT_THEME_COLORS = {
  dk1: '#111827',
  lt1: '#FFFFFF',
  dk2: '#1E293B',
  lt2: '#F1F5F9',
  accent1: '#2563EB',
  accent2: '#E52521',
  accent3: '#10B981',
  accent4: '#F59E0B',
  accent5: '#8B5CF6',
  accent6: '#06B6D4',
  hlink: '#2563EB',
  folhlink: '#7C3AED',
  bg1: '#FFFFFF',
  tx1: '#111827',
  bg2: '#F1F5F9',
  tx2: '#334155',
};

export function sanitizePptxDisplayText(text) {
  return String(text || '')
    .replace(STRAY_OOXML_TAG_RE, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '');
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

/**
 * Pure-JS lightweight XML DOM tree builder used ONLY when native browser `DOMParser`
 * is unavailable (e.g., Node.js unit tests). Mirrors the browser Element API used below.
 */
function parseXmlToLightDom(xmlString) {
  const xml = String(xmlString || '');
  const root = { nodeName: '#document', localName: '#document', attributes: {}, children: [], textParts: [] };
  const stack = [root];

  let i = 0;
  const len = xml.length;

  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      const tail = decodeXmlEntities(xml.slice(i));
      if (tail) stack[stack.length - 1].textParts.push(tail);
      break;
    }

    if (lt > i) {
      const txt = decodeXmlEntities(xml.slice(i, lt));
      if (txt) stack[stack.length - 1].textParts.push(txt);
    }

    if (xml.startsWith('<!--', lt)) {
      const endComment = xml.indexOf('-->', lt + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    if (xml.startsWith('<![CDATA[', lt)) {
      const endCdata = xml.indexOf(']]>', lt + 9);
      const body = endCdata === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, endCdata);
      stack[stack.length - 1].textParts.push(body);
      i = endCdata === -1 ? len : endCdata + 3;
      continue;
    }

    if (xml.startsWith('<?', lt) || xml.startsWith('<!', lt)) {
      const endPi = xml.indexOf('>', lt + 2);
      i = endPi === -1 ? len : endPi + 1;
      continue;
    }

    // Find closing '>' respecting quoted attributes
    let gt = lt + 1;
    let quote = null;
    while (gt < len) {
      const ch = xml[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt += 1;
    }
    if (gt >= len) break;

    const rawTag = xml.slice(lt + 1, gt).trim();
    i = gt + 1;
    if (!rawTag) continue;

    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s -= 1) {
        if (stack[s].nodeName.toLowerCase() === closeName || stack[s].localName.toLowerCase() === closeName) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const tagBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceMatch = tagBody.match(/^([^\s/>]+)([\s\S]*)$/);
    if (!spaceMatch) continue;

    const nodeName = spaceMatch[1];
    const attrStr = spaceMatch[2] || '';
    const colonIdx = nodeName.indexOf(':');
    const localName = colonIdx >= 0 ? nodeName.slice(colonIdx + 1) : nodeName;

    const attributes = {};
    const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      attributes[am[1]] = decodeXmlEntities(am[2] ?? am[3] ?? '');
    }

    const node = {
      nodeName,
      localName,
      attributes,
      children: [],
      textParts: [],
      getAttribute(name) {
        if (Object.prototype.hasOwnProperty.call(attributes, name)) return attributes[name];
        const short = name.includes(':') ? name.split(':').pop() : null;
        if (short && Object.prototype.hasOwnProperty.call(attributes, short)) return attributes[short];
        return null;
      },
      get textContent() {
        const own = this.textParts.join('');
        if (this.children.length === 0) return own;
        return own + this.children.map((c) => c.textContent).join('');
      },
    };

    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  return {
    documentElement: root.children[0] || null,
  };
}

function parseXmlDocument(xmlString) {
  if (!xmlString || !String(xmlString).trim()) return null;
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(xmlString, 'application/xml');
      if (doc && doc.documentElement && !doc.getElementsByTagName('parsererror')?.length) {
        return doc;
      }
    } catch {
      // fall through
    }
  }
  return parseXmlToLightDom(xmlString);
}

function localTag(el) {
  if (!el) return '';
  if (el.localName) return String(el.localName).toLowerCase();
  const name = String(el.nodeName || el.tagName || '');
  const idx = name.indexOf(':');
  return (idx >= 0 ? name.slice(idx + 1) : name).toLowerCase();
}

function childElements(el, localNameFilter = null) {
  if (!el || !el.children) return [];
  const arr = Array.from(el.children);
  if (!localNameFilter) return arr;
  const target = localNameFilter.toLowerCase();
  return arr.filter((c) => localTag(c) === target);
}

function firstChild(el, localName) {
  if (!el || !el.children) return null;
  const target = localName.toLowerCase();
  for (let i = 0; i < el.children.length; i += 1) {
    if (localTag(el.children[i]) === target) return el.children[i];
  }
  return null;
}

function findDescendants(el, localName, out = []) {
  if (!el || !el.children) return out;
  const target = localName.toLowerCase();
  for (let i = 0; i < el.children.length; i += 1) {
    const child = el.children[i];
    if (localTag(child) === target) out.push(child);
    findDescendants(child, target, out);
  }
  return out;
}

function findFirstDescendant(el, localName) {
  if (!el || !el.children) return null;
  const target = localName.toLowerCase();
  for (let i = 0; i < el.children.length; i += 1) {
    const child = el.children[i];
    if (localTag(child) === target) return child;
    const nested = findFirstDescendant(child, target);
    if (nested) return nested;
  }
  return null;
}

function getXmlAttr(el, name) {
  if (!el || typeof el.getAttribute !== 'function') return null;
  const direct = el.getAttribute(name);
  if (direct !== null && direct !== undefined) return direct;
  if (name.includes(':')) {
    const local = name.split(':').pop();
    const byLocal = el.getAttribute(local);
    if (byLocal !== null && byLocal !== undefined) return byLocal;
  }
  if (el.attributes) {
    const targetLocal = (name.includes(':') ? name.split(':').pop() : name).toLowerCase();
    for (let i = 0; i < el.attributes.length; i += 1) {
      const attr = el.attributes[i];
      const attrLocal = (attr.localName || attr.name?.split(':').pop() || '').toLowerCase();
      if (attrLocal === targetLocal) return attr.value;
    }
  }
  return null;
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
  const doc = parseXmlDocument(relsXml);
  const root = doc?.documentElement;
  if (!root) return map;
  const rels = findDescendants(root, 'relationship');
  for (const rel of rels) {
    const id = getXmlAttr(rel, 'Id');
    const target = getXmlAttr(rel, 'Target');
    const type = getXmlAttr(rel, 'Type') || '';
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

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function adjustHexColor(hex, colorNode) {
  if (!hex || !colorNode) return hex;
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hex;
  let r = parseInt(clean.slice(0, 2), 16);
  let g = parseInt(clean.slice(2, 4), 16);
  let b = parseInt(clean.slice(4, 6), 16);

  const lumModEl = firstChild(colorNode, 'lumMod');
  const lumOffEl = firstChild(colorNode, 'lumOff');
  const tintEl = firstChild(colorNode, 'tint');
  const shadeEl = firstChild(colorNode, 'shade');

  if (tintEl) {
    const t = Math.max(0, Math.min(1, (Number(getXmlAttr(tintEl, 'val')) || 100000) / 100000));
    r = r * t + 255 * (1 - t);
    g = g * t + 255 * (1 - t);
    b = b * t + 255 * (1 - t);
  }
  if (shadeEl) {
    const s = Math.max(0, Math.min(1, (Number(getXmlAttr(shadeEl, 'val')) || 100000) / 100000));
    r *= s;
    g *= s;
    b *= s;
  }
  if (lumModEl || lumOffEl) {
    const mod = lumModEl ? (Number(getXmlAttr(lumModEl, 'val')) || 100000) / 100000 : 1;
    const off = lumOffEl ? (Number(getXmlAttr(lumOffEl, 'val')) || 0) / 100000 : 0;
    r = r * mod + 255 * off;
    g = g * mod + 255 * off;
    b = b * mod + 255 * off;
  }

  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

function parseColorFromContainer(containerNode, themeColors = DEFAULT_THEME_COLORS) {
  if (!containerNode) return null;
  const srgb = firstChild(containerNode, 'srgbClr') || findFirstDescendant(containerNode, 'srgbClr');
  if (srgb) {
    const val = getXmlAttr(srgb, 'val');
    if (val && /^[0-9a-fA-F]{6}$/.test(val.trim())) {
      return adjustHexColor(`#${val.trim().toUpperCase()}`, srgb);
    }
  }
  const scheme = firstChild(containerNode, 'schemeClr') || findFirstDescendant(containerNode, 'schemeClr');
  if (scheme) {
    const key = String(getXmlAttr(scheme, 'val') || '').toLowerCase();
    const base = themeColors[key] || DEFAULT_THEME_COLORS[key] || null;
    if (base) return adjustHexColor(base, scheme);
  }
  const sys = firstChild(containerNode, 'sysClr') || findFirstDescendant(containerNode, 'sysClr');
  if (sys) {
    const lastClr = getXmlAttr(sys, 'lastClr');
    if (lastClr && /^[0-9a-fA-F]{6}$/.test(lastClr.trim())) {
      return `#${lastClr.trim().toUpperCase()}`;
    }
  }
  return null;
}

function parseSolidOrGradFill(parentNode, themeColors) {
  if (!parentNode) return { fillColor: null, gradientCss: null, explicitNoFill: false };
  if (firstChild(parentNode, 'noFill')) {
    return { fillColor: null, gradientCss: null, explicitNoFill: true };
  }
  const solidFill = firstChild(parentNode, 'solidFill');
  if (solidFill) {
    return {
      fillColor: parseColorFromContainer(solidFill, themeColors),
      gradientCss: null,
      explicitNoFill: false,
    };
  }
  const gradFill = firstChild(parentNode, 'gradFill');
  if (gradFill) {
    const gsList = firstChild(gradFill, 'gsLst');
    const stops = gsList ? childElements(gsList, 'gs') : [];
    const parsedStops = stops
      .map((gs) => {
        const pos = Math.max(0, Math.min(100, Math.round((Number(getXmlAttr(gs, 'pos')) || 0) / 1000)));
        const c = parseColorFromContainer(gs, themeColors);
        return c ? { pos, color: c } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.pos - b.pos);
    if (parsedStops.length >= 2) {
      const lin = firstChild(gradFill, 'lin');
      const angRaw = lin ? Number(getXmlAttr(lin, 'ang')) : 5400000;
      const deg = Number.isFinite(angRaw) ? Math.round(angRaw / 60000) + 90 : 180;
      const gradientCss = `linear-gradient(${deg}deg, ${parsedStops
        .map((s) => `${s.color} ${s.pos}%`)
        .join(', ')})`;
      return {
        fillColor: parsedStops[0].color,
        gradientCss,
        explicitNoFill: false,
      };
    }
    if (parsedStops.length === 1) {
      return { fillColor: parsedStops[0].color, gradientCss: null, explicitNoFill: false };
    }
  }
  return { fillColor: null, gradientCss: null, explicitNoFill: false };
}

function parseThemeColors(themeXml) {
  const map = { ...DEFAULT_THEME_COLORS };
  if (!themeXml) return map;
  const doc = parseXmlDocument(themeXml);
  const clrScheme = doc?.documentElement ? findFirstDescendant(doc.documentElement, 'clrScheme') : null;
  if (!clrScheme) return map;

  for (const child of childElements(clrScheme)) {
    const key = localTag(child);
    const col = parseColorFromContainer(child, map);
    if (col) map[key] = col;
  }
  map.bg1 = map.lt1 || map.bg1;
  map.tx1 = map.dk1 || map.tx1;
  map.bg2 = map.lt2 || map.bg2;
  map.tx2 = map.dk2 || map.tx2;
  return map;
}

function parseXfrmRectEmu(xfrmNode) {
  if (!xfrmNode) return null;
  const off = firstChild(xfrmNode, 'off');
  const ext = firstChild(xfrmNode, 'ext');
  if (!off || !ext) return null;
  const x = Number(getXmlAttr(off, 'x')) || 0;
  const y = Number(getXmlAttr(off, 'y')) || 0;
  const cx = Number(getXmlAttr(ext, 'cx')) || 0;
  const cy = Number(getXmlAttr(ext, 'cy')) || 0;
  if (cx <= 0 || cy <= 0) return null;

  const chOff = firstChild(xfrmNode, 'chOff');
  const chExt = firstChild(xfrmNode, 'chExt');
  const chX = chOff ? Number(getXmlAttr(chOff, 'x')) || 0 : 0;
  const chY = chOff ? Number(getXmlAttr(chOff, 'y')) || 0 : 0;
  const chCx = chExt ? Number(getXmlAttr(chExt, 'cx')) || cx : cx;
  const chCy = chExt ? Number(getXmlAttr(chExt, 'cy')) || cy : cy;

  const rotRaw = Number(getXmlAttr(xfrmNode, 'rot'));
  const rotDeg = Number.isFinite(rotRaw) && rotRaw !== 0 ? Math.round((rotRaw / 60000) * 10) / 10 : 0;

  return { x, y, cx, cy, chX, chY, chCx: Math.max(1, chCx), chCy: Math.max(1, chCy), rotDeg };
}

function transformRectToBox(rectEmu, slideWEmu, slideHEmu, groupCtx = null) {
  if (!rectEmu) return null;
  let absX = rectEmu.x;
  let absY = rectEmu.y;
  let absW = rectEmu.cx;
  let absH = rectEmu.cy;

  if (groupCtx) {
    const sx = groupCtx.cx / groupCtx.chCx;
    const sy = groupCtx.cy / groupCtx.chCy;
    absX = groupCtx.x + (rectEmu.x - groupCtx.chX) * sx;
    absY = groupCtx.y + (rectEmu.y - groupCtx.chY) * sy;
    absW = rectEmu.cx * sx;
    absH = rectEmu.cy * sy;
  }

  const xPct = Math.max(0, Math.min(98, (absX / slideWEmu) * 100));
  const yPct = Math.max(0, Math.min(98, (absY / slideHEmu) * 100));
  return {
    xPct,
    yPct,
    wPct: Math.max(2, Math.min(100 - xPct, (absW / slideWEmu) * 100)),
    hPct: Math.max(2, Math.min(100 - yPct, (absH / slideHEmu) * 100)),
    rotDeg: rectEmu.rotDeg || 0,
  };
}

function extractTextFromRunNode(runNode) {
  const tNodes = childElements(runNode, 't');
  if (tNodes.length === 0) return '';
  return sanitizePptxDisplayText(tNodes.map((t) => t.textContent || '').join(''));
}

function parseParagraphsFromNode(txBodyNode, themeColors = DEFAULT_THEME_COLORS) {
  if (!txBodyNode) return [];
  const paragraphs = [];
  const pNodes = childElements(txBodyNode, 'p');

  for (const pNode of pNodes) {
    const pPr = firstChild(pNode, 'pPr');
    const algn = pPr ? getXmlAttr(pPr, 'algn') : null;
    const rtlAttr = pPr ? getXmlAttr(pPr, 'rtl') : null;

    const buNone = pPr ? Boolean(firstChild(pPr, 'buNone')) : false;
    const buChar = pPr ? firstChild(pPr, 'buChar') : null;
    const buAuto = pPr ? firstChild(pPr, 'buAutoNum') : null;
    const hasBullet = !buNone && Boolean(buChar || buAuto);
    const bulletChar = buChar ? getXmlAttr(buChar, 'char') || '•' : '•';

    const defRPr = pPr ? firstChild(pPr, 'defRPr') : null;
    const defaultSzRaw = defRPr ? Number(getXmlAttr(defRPr, 'sz')) : 0;
    const defaultFontSizePt =
      Number.isFinite(defaultSzRaw) && defaultSzRaw > 0 ? defaultSzRaw / 100 : null;
    const defaultColor = defRPr ? parseSolidOrGradFill(defRPr, themeColors).fillColor : null;

    const runs = [];
    for (const child of childElements(pNode)) {
      const tag = localTag(child);
      if (tag === 'br') {
        runs.push({ text: '\n', bold: false, italic: false, underline: false, fontSizePt: null, color: null });
        continue;
      }
      if (tag !== 'r' && tag !== 'fld') continue;

      const text = extractTextFromRunNode(child);
      if (!text) continue;

      const rPr = firstChild(child, 'rPr');
      const szRaw = rPr ? Number(getXmlAttr(rPr, 'sz')) : 0;
      const bAttr = rPr ? getXmlAttr(rPr, 'b') : null;
      const iAttr = rPr ? getXmlAttr(rPr, 'i') : null;
      const uAttr = rPr ? getXmlAttr(rPr, 'u') : null;
      const bold = bAttr === '1' || bAttr === 'true';
      const italic = iAttr === '1' || iAttr === 'true';
      const underline = Boolean(uAttr && uAttr !== 'none');
      const color = (rPr ? parseSolidOrGradFill(rPr, themeColors).fillColor : null) || defaultColor;

      runs.push({
        text,
        bold,
        italic,
        underline,
        fontSizePt:
          Number.isFinite(szRaw) && szRaw > 0 ? szRaw / 100 : defaultFontSizePt,
        color,
      });
    }

    const plainText = sanitizePptxDisplayText(runs.map((r) => r.text).join(''));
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
      bulletChar,
    });
  }

  return paragraphs;
}

function parseBorderInfo(tcPrNode, themeColors) {
  if (!tcPrNode) return null;
  for (const side of ['lnT', 'lnB', 'lnL', 'lnR']) {
    const ln = firstChild(tcPrNode, side);
    if (!ln) continue;
    if (firstChild(ln, 'noFill')) continue;
    const col = parseSolidOrGradFill(ln, themeColors).fillColor;
    if (col) return col;
  }
  return null;
}

function parseTableElement(tblNode, box, themeColors, plainTextChunks) {
  const tblPr = firstChild(tblNode, 'tblPr');
  const tblRtlAttr = tblPr ? getXmlAttr(tblPr, 'rtl') : null;
  const firstRowFlag = tblPr ? getXmlAttr(tblPr, 'firstRow') === '1' : false;
  const bandRowFlag = tblPr ? getXmlAttr(tblPr, 'bandRow') === '1' : false;

  const tblGrid = firstChild(tblNode, 'tblGrid');
  const gridCols = tblGrid ? childElements(tblGrid, 'gridCol') : [];
  const rawColWidths = gridCols.map((gc) => Math.max(1, Number(getXmlAttr(gc, 'w')) || 1));
  const totalGridW = rawColWidths.reduce((acc, w) => acc + w, 0);
  const colWidthsPct =
    totalGridW > 0
      ? rawColWidths.map((w) => Math.round((w / totalGridW) * 10000) / 100)
      : [];

  const trNodes = childElements(tblNode, 'tr');
  const rows = [];
  let arabicCellHits = 0;
  let totalCellHits = 0;

  for (let rIdx = 0; rIdx < trNodes.length; rIdx += 1) {
    const tr = trNodes[rIdx];
    const rowHeightEmu = Number(getXmlAttr(tr, 'h')) || 0;
    const tcNodes = childElements(tr, 'tc');
    const cells = [];

    for (let cIdx = 0; cIdx < tcNodes.length; cIdx += 1) {
      const tc = tcNodes[cIdx];
      const hMerge = getXmlAttr(tc, 'hMerge') === '1' || getXmlAttr(tc, 'hMerge') === 'true';
      const vMerge = getXmlAttr(tc, 'vMerge') === '1' || getXmlAttr(tc, 'vMerge') === 'true';
      if (hMerge || vMerge) continue;

      const colSpan = Math.max(1, Number(getXmlAttr(tc, 'gridSpan')) || 1);
      const rowSpan = Math.max(1, Number(getXmlAttr(tc, 'rowSpan')) || 1);

      const tcPr = firstChild(tc, 'tcPr');
      const fillRes = parseSolidOrGradFill(tcPr, themeColors);
      const borderColor = parseBorderInfo(tcPr, themeColors);
      const anchor = tcPr ? getXmlAttr(tcPr, 'anchor') : null;
      const verticalAlign =
        anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top';

      const txBody = firstChild(tc, 'txBody');
      const paragraphs = parseParagraphsFromNode(txBody, themeColors);
      const cellText = sanitizePptxDisplayText(
        paragraphs.map((p) => p.plainText).join('\n').trim()
      );

      if (cellText) {
        plainTextChunks.push(cellText);
        totalCellHits += 1;
        if (ARABIC_CHAR_RE.test(cellText)) arabicCellHits += 1;
      }

      let bgColor = fillRes.fillColor;
      if (!bgColor && !fillRes.explicitNoFill) {
        if (firstRowFlag && rIdx === 0) bgColor = '#E2E8F0';
        else if (bandRowFlag && rIdx % 2 === 1) bgColor = '#F8FAFC';
        else bgColor = '#FFFFFF';
      }

      cells.push({
        text: cellText,
        paragraphs,
        colSpan,
        rowSpan,
        bgColor: bgColor || 'transparent',
        borderColor: borderColor || '#CBD5E1',
        verticalAlign,
      });
    }

    if (cells.length > 0) {
      rows.push({
        heightPx: rowHeightEmu > 0 ? Math.max(24, Math.round(rowHeightEmu / EMU_PER_PX)) : null,
        cells,
      });
    }
  }

  if (rows.length === 0) return null;

  const isRtl =
    tblRtlAttr === '1' ||
    tblRtlAttr === 'true' ||
    (totalCellHits > 0 && arabicCellHits / totalCellHits >= 0.4);

  return {
    type: 'table',
    box,
    isRtl,
    firstRow: firstRowFlag,
    colWidthsPct,
    rows,
  };
}

function parseBackgroundFromRoot(rootNode, relsMap, themeColors) {
  if (!rootNode) return { backgroundColor: null, backgroundGradient: null, backgroundImagePath: null };
  const cSld = firstChild(rootNode, 'cSld') || findFirstDescendant(rootNode, 'cSld');
  const bg = cSld ? firstChild(cSld, 'bg') : findFirstDescendant(rootNode, 'bg');
  if (!bg) return { backgroundColor: null, backgroundGradient: null, backgroundImagePath: null };

  const bgPr = firstChild(bg, 'bgPr');
  let backgroundColor = null;
  let backgroundGradient = null;
  let backgroundImagePath = null;

  if (bgPr) {
    const fill = parseSolidOrGradFill(bgPr, themeColors);
    backgroundColor = fill.fillColor;
    backgroundGradient = fill.gradientCss;
    const blipFill = firstChild(bgPr, 'blipFill');
    const blip = blipFill ? findFirstDescendant(blipFill, 'blip') : null;
    const embedId = blip ? getXmlAttr(blip, 'r:embed') : null;
    if (embedId && relsMap?.has(embedId)) {
      backgroundImagePath = relsMap.get(embedId).resolvedPath;
    }
  } else {
    const bgRef = firstChild(bg, 'bgRef');
    if (bgRef) {
      backgroundColor = parseColorFromContainer(bgRef, themeColors);
    }
  }

  return { backgroundColor, backgroundGradient, backgroundImagePath };
}

function parseSpTreeChildren(spTreeNode, slideWEmu, slideHEmu, relsMap, themeColors, elements, plainTextChunks, groupCtx = null) {
  if (!spTreeNode) return;

  for (const child of childElements(spTreeNode)) {
    const tag = localTag(child);

    if (tag === 'grpsp') {
      const grpSpPr = firstChild(child, 'grpSpPr');
      const xfrm = grpSpPr ? firstChild(grpSpPr, 'xfrm') : null;
      const rect = parseXfrmRectEmu(xfrm);
      let nextCtx = groupCtx;
      if (rect) {
        if (groupCtx) {
          const sx = groupCtx.cx / groupCtx.chCx;
          const sy = groupCtx.cy / groupCtx.chCy;
          nextCtx = {
            x: groupCtx.x + (rect.x - groupCtx.chX) * sx,
            y: groupCtx.y + (rect.y - groupCtx.chY) * sy,
            cx: rect.cx * sx,
            cy: rect.cy * sy,
            chX: rect.chX,
            chY: rect.chY,
            chCx: rect.chCx,
            chCy: rect.chCy,
          };
        } else {
          nextCtx = rect;
        }
      }
      parseSpTreeChildren(child, slideWEmu, slideHEmu, relsMap, themeColors, elements, plainTextChunks, nextCtx);
      continue;
    }

    if (tag === 'pic') {
      const spPr = firstChild(child, 'spPr');
      const xfrm = spPr ? firstChild(spPr, 'xfrm') : findFirstDescendant(child, 'xfrm');
      const box = transformRectToBox(parseXfrmRectEmu(xfrm), slideWEmu, slideHEmu, groupCtx) || {
        xPct: 8,
        yPct: 14,
        wPct: 84,
        hPct: 72,
        rotDeg: 0,
      };
      const blipFill = firstChild(child, 'blipFill');
      const blip = blipFill ? findFirstDescendant(blipFill, 'blip') : findFirstDescendant(child, 'blip');
      const embedId = blip ? getXmlAttr(blip, 'r:embed') : null;
      if (embedId && relsMap.has(embedId)) {
        elements.push({
          type: 'image',
          mediaPath: relsMap.get(embedId).resolvedPath,
          box,
        });
      }
      continue;
    }

    if (tag === 'graphicframe') {
      const xfrm = firstChild(child, 'xfrm') || findFirstDescendant(child, 'xfrm');
      const box = transformRectToBox(parseXfrmRectEmu(xfrm), slideWEmu, slideHEmu, groupCtx) || {
        xPct: 6,
        yPct: 18,
        wPct: 88,
        hPct: 68,
        rotDeg: 0,
      };
      const tblNode = findFirstDescendant(child, 'tbl');
      if (tblNode) {
        const tblEl = parseTableElement(tblNode, box, themeColors, plainTextChunks);
        if (tblEl) elements.push(tblEl);
      }
      continue;
    }

    if (tag === 'sp') {
      const nvSpPr = firstChild(child, 'nvSpPr');
      const nvPr = nvSpPr ? firstChild(nvSpPr, 'nvPr') : null;
      const ph = nvPr ? firstChild(nvPr, 'ph') : null;
      const phType = ph ? String(getXmlAttr(ph, 'type') || '').toLowerCase() : '';
      const isTitle = phType === 'title' || phType === 'ctrtitle' || phType === 'subtitle';

      const spPr = firstChild(child, 'spPr');
      const xfrm = spPr ? firstChild(spPr, 'xfrm') : null;
      const box = transformRectToBox(parseXfrmRectEmu(xfrm), slideWEmu, slideHEmu, groupCtx);

      const fillRes = parseSolidOrGradFill(spPr, themeColors);
      const ln = spPr ? firstChild(spPr, 'ln') : null;
      const lnNoFill = ln ? Boolean(firstChild(ln, 'noFill')) : false;
      const borderColor = !lnNoFill && ln ? parseSolidOrGradFill(ln, themeColors).fillColor : null;
      const borderWidthPx = ln && !lnNoFill
        ? Math.max(1, Math.round((Number(getXmlAttr(ln, 'w')) || 12700) / EMU_PER_PX))
        : 0;

      const txBody = firstChild(child, 'txBody');
      const bodyPr = txBody ? firstChild(txBody, 'bodyPr') : null;
      const anchor = bodyPr ? getXmlAttr(bodyPr, 'anchor') : null;
      const verticalAlign =
        anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';

      const paragraphs = parseParagraphsFromNode(txBody, themeColors);
      if (paragraphs.length === 0 && !fillRes.fillColor && !fillRes.gradientCss && !borderColor) {
        continue;
      }

      for (const para of paragraphs) {
        if (para.plainText.trim()) plainTextChunks.push(para.plainText.trim());
      }

      const fallbackBox = isTitle
        ? { xPct: 6, yPct: phType === 'subtitle' ? 24 : 6, wPct: 88, hPct: 16, rotDeg: 0 }
        : { xPct: 6, yPct: 24, wPct: 88, hPct: 66, rotDeg: 0 };

      elements.push({
        type: 'text',
        isTitle,
        placeholderType: phType,
        fillColor: fillRes.fillColor,
        gradientCss: fillRes.gradientCss,
        borderColor,
        borderWidthPx,
        verticalAlign,
        paragraphs,
        box: box || fallbackBox,
      });
    }
  }
}

function parseSlideXmlElements(slideXml, slideW, slideH, relsMap, themeColors) {
  const elements = [];
  const plainTextChunks = [];
  const doc = parseXmlDocument(slideXml);
  const root = doc?.documentElement;

  if (!root) {
    return {
      backgroundColor: null,
      backgroundGradient: null,
      backgroundImagePath: null,
      elements,
      plainText: '',
    };
  }

  const bgInfo = parseBackgroundFromRoot(root, relsMap, themeColors);
  const cSld = firstChild(root, 'cSld') || findFirstDescendant(root, 'cSld');
  const spTree = cSld ? firstChild(cSld, 'spTree') : findFirstDescendant(root, 'spTree');

  if (spTree) {
    parseSpTreeChildren(spTree, slideW, slideH, relsMap, themeColors, elements, plainTextChunks);
  }

  return {
    backgroundColor: bgInfo.backgroundColor,
    backgroundGradient: bgInfo.backgroundGradient,
    backgroundImagePath: bgInfo.backgroundImagePath,
    elements,
    plainText: sanitizePptxDisplayText(plainTextChunks.join('\n')),
  };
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

function splitDirAndFile(zipPath) {
  const idx = zipPath.lastIndexOf('/');
  return {
    dir: idx >= 0 ? zipPath.slice(0, idx) : '',
    file: idx >= 0 ? zipPath.slice(idx + 1) : zipPath,
  };
}

/**
 * Parses a `.pptx` binary buffer into a fast virtualizable deck model:
 * - Parses presentation order, theme colors, & dimensions immediately (<50ms)
 * - Lazily parses individual slides & extracts Blob/Data URLs on demand (`loadSlide(index)`)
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

  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(safeBytes);
  const presFile = zip.file('ppt/presentation.xml');
  if (!presFile) {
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
  const presDoc = parseXmlDocument(presXml);
  const presRoot = presDoc?.documentElement;
  const presRelsXml = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) || '';
  const presRelsMap = parseRelsMap(presRelsXml, 'ppt');

  // Theme colors (theme1.xml or linked theme)
  let themeXml = (await zip.file('ppt/theme/theme1.xml')?.async('string')) || '';
  if (!themeXml) {
    for (const rel of presRelsMap.values()) {
      if (rel.type.toLowerCase().includes('/theme') && zip.file(rel.resolvedPath)) {
        themeXml = await zip.file(rel.resolvedPath).async('string');
        break;
      }
    }
  }
  const themeColors = parseThemeColors(themeXml);

  // Slide size in EMUs (default strictly 16:9 widescreen 1280 x 720 px if missing)
  let slideWEmu = DEFAULT_SLIDE_W_EMU;
  let slideHEmu = DEFAULT_SLIDE_H_EMU;
  const sldSz = presRoot ? firstChild(presRoot, 'sldSz') || findFirstDescendant(presRoot, 'sldSz') : null;
  if (sldSz) {
    const cx = Number(getXmlAttr(sldSz, 'cx'));
    const cy = Number(getXmlAttr(sldSz, 'cy'));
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

  // Resolve slide order via <p:sldIdLst> -> <p:sldId r:id="..."/>
  const slidePaths = [];
  if (presRoot) {
    const sldIdLst = firstChild(presRoot, 'sldIdLst') || findFirstDescendant(presRoot, 'sldIdLst');
    const sldIds = sldIdLst ? childElements(sldIdLst, 'sldId') : [];
    for (const sldId of sldIds) {
      const rId = getXmlAttr(sldId, 'r:id') || getXmlAttr(sldId, 'id');
      const rel = rId ? presRelsMap.get(rId) : null;
      if (rel && rel.resolvedPath && zip.file(rel.resolvedPath)) {
        slidePaths.push(rel.resolvedPath);
      }
    }
  }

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
  const mediaDataUrlCache = new Map();

  async function resolveMediaUrl(mediaPath, asDataUrl = false) {
    if (!mediaPath) return null;
    if (asDataUrl && mediaDataUrlCache.has(mediaPath)) return mediaDataUrlCache.get(mediaPath);
    if (!asDataUrl && mediaBlobUrlCache.has(mediaPath)) return mediaBlobUrlCache.get(mediaPath);

    const entry = zip.file(mediaPath);
    if (!entry) return null;
    try {
      const mime = guessImageMime(mediaPath);
      if (!asDataUrl && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
        const u8 = await entry.async('uint8array');
        const blobUrl = URL.createObjectURL(new Blob([u8], { type: mime }));
        mediaBlobUrlCache.set(mediaPath, blobUrl);
        return blobUrl;
      }
      const b64 = await entry.async('base64');
      const dataUrl = `data:${mime};base64,${b64}`;
      mediaDataUrlCache.set(mediaPath, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }

  async function resolveFallbackBackground(relsMap) {
    for (const rel of relsMap.values()) {
      if (!rel.type.toLowerCase().includes('slidelayout')) continue;
      const layoutPath = rel.resolvedPath;
      const layoutXml = (await zip.file(layoutPath)?.async('string')) || '';
      const { dir, file } = splitDirAndFile(layoutPath);
      const layoutRelsXml = (await zip.file(`${dir}/_rels/${file}.rels`)?.async('string')) || '';
      const layoutRelsMap = parseRelsMap(layoutRelsXml, dir);

      const layoutDoc = parseXmlDocument(layoutXml);
      const layoutBg = parseBackgroundFromRoot(layoutDoc?.documentElement, layoutRelsMap, themeColors);
      if (layoutBg.backgroundColor || layoutBg.backgroundGradient || layoutBg.backgroundImagePath) {
        return layoutBg;
      }

      for (const lRel of layoutRelsMap.values()) {
        if (!lRel.type.toLowerCase().includes('slidemaster')) continue;
        const masterPath = lRel.resolvedPath;
        const masterXml = (await zip.file(masterPath)?.async('string')) || '';
        const mParts = splitDirAndFile(masterPath);
        const masterRelsXml = (await zip.file(`${mParts.dir}/_rels/${mParts.file}.rels`)?.async('string')) || '';
        const masterRelsMap = parseRelsMap(masterRelsXml, mParts.dir);
        const masterDoc = parseXmlDocument(masterXml);
        const masterBg = parseBackgroundFromRoot(masterDoc?.documentElement, masterRelsMap, themeColors);
        if (masterBg.backgroundColor || masterBg.backgroundGradient || masterBg.backgroundImagePath) {
          return masterBg;
        }
      }
    }
    return { backgroundColor: '#FFFFFF', backgroundGradient: null, backgroundImagePath: null };
  }

  async function loadSlide(slideNumber, { asDataUrl = false } = {}) {
    const idx = Math.max(0, Math.min(slidePaths.length - 1, slideNumber - 1));
    const cacheKey = `${idx}:${asDataUrl ? 'data' : 'blob'}`;
    if (slideCache.has(cacheKey)) return slideCache.get(cacheKey);

    const slidePath = slidePaths[idx];
    const slideFile = zip.file(slidePath);
    if (!slideFile) return null;

    const slideXml = await slideFile.async('string');
    const { dir: slideDir, file: slideFileName } = splitDirAndFile(slidePath);
    const relsPath = `${slideDir}/_rels/${slideFileName}.rels`;
    const relsXml = (await zip.file(relsPath)?.async('string')) || '';
    const relsMap = parseRelsMap(relsXml, slideDir);

    const parsed = parseSlideXmlElements(slideXml, slideWEmu, slideHEmu, relsMap, themeColors);

    let backgroundColor = parsed.backgroundColor;
    let backgroundGradient = parsed.backgroundGradient;
    let backgroundImagePath = parsed.backgroundImagePath;

    if (!backgroundColor && !backgroundGradient && !backgroundImagePath) {
      const fb = await resolveFallbackBackground(relsMap);
      backgroundColor = fb.backgroundColor || '#FFFFFF';
      backgroundGradient = fb.backgroundGradient || null;
      backgroundImagePath = fb.backgroundImagePath || null;
    }

    const backgroundImageUrl = backgroundImagePath
      ? await resolveMediaUrl(backgroundImagePath, asDataUrl)
      : null;

    const resolvedElements = [];
    for (const el of parsed.elements) {
      if (el.type === 'image') {
        const src = await resolveMediaUrl(el.mediaPath, asDataUrl);
        if (src) {
          resolvedElements.push({ ...el, src });
        }
      } else {
        resolvedElements.push(el);
      }
    }

    const slideModel = {
      slideNumber: idx + 1,
      backgroundColor: backgroundColor || '#FFFFFF',
      backgroundGradient: backgroundGradient || null,
      backgroundImageUrl,
      elements: resolvedElements,
      plainText: parsed.plainText,
    };
    slideCache.set(cacheKey, slideModel);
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
    mediaDataUrlCache.clear();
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
