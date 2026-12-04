/**
 * Ahmed's Paper V3.0 — Built-in & Custom Text Fonts Engine
 * Provides 5 built-in Arabic defaults + 5 built-in English defaults, plus offline
 * runtime registration via the browser FontFace API (`document.fonts.add`) backed
 * by IndexedDB (`fileVault.js`).
 */

import { listCustomFonts } from './fileVault.js';
import {
  ZIP_GUARD_LIMITS,
  detectMagicFileType,
  sanitizeFilename,
  validateZipEntryLimits,
} from './fileSecurityValidator.js';

export const DEFAULT_ARABIC_FONTS = [
  {
    id: 'Cairo',
    name: 'Cairo',
    displayNameAr: 'كايرو (Cairo)',
    displayNameEn: 'Cairo',
    category: 'ar',
    cssFamily: '"Cairo", system-ui, sans-serif',
    isDefault: true,
    sampleAr: "أبجد هوز — ورقة أحمد 2026",
    sampleEn: "Ahmed's Paper — Arabic Sans",
  },
  {
    id: 'Tajawal',
    name: 'Tajawal',
    displayNameAr: 'تجوال (Tajawal)',
    displayNameEn: 'Tajawal',
    category: 'ar',
    cssFamily: '"Tajawal", "Cairo", system-ui, sans-serif',
    isDefault: true,
    sampleAr: "أبجد هوز — ورقة أحمد 2026",
    sampleEn: "Modern Arabic Geometry",
  },
  {
    id: 'Amiri',
    name: 'Amiri',
    displayNameAr: 'أميري (Amiri)',
    displayNameEn: 'Amiri',
    category: 'ar',
    cssFamily: '"Amiri", Georgia, serif',
    isDefault: true,
    sampleAr: "أبجد هوز — نسخ كلاسيكي فاخر",
    sampleEn: "Classical Arabic Naskh",
  },
  {
    id: 'Aref Ruqaa',
    name: 'Aref Ruqaa',
    displayNameAr: 'عارف رقعة (Aref Ruqaa)',
    displayNameEn: 'Aref Ruqaa',
    category: 'ar',
    cssFamily: '"Aref Ruqaa", "Amiri", cursive, serif',
    isDefault: true,
    sampleAr: "أبجد هوز — خط الرقعة العربي",
    sampleEn: "Calligraphic Ruqaa Style",
  },
  {
    id: 'Noto Naskh Arabic',
    name: 'Noto Naskh Arabic',
    displayNameAr: 'نوتو نسخ (Noto Naskh)',
    displayNameEn: 'Noto Naskh Arabic',
    category: 'ar',
    cssFamily: '"Noto Naskh Arabic", "Amiri", serif',
    isDefault: true,
    sampleAr: "أبجد هوز — نص طباعي واضح",
    sampleEn: "Crisp Editorial Naskh",
  },
];

export const DEFAULT_ENGLISH_FONTS = [
  {
    id: 'Inter',
    name: 'Inter',
    displayNameAr: 'Inter',
    displayNameEn: 'Inter',
    category: 'en',
    cssFamily: '"Inter", system-ui, -apple-system, sans-serif',
    isDefault: true,
    sampleAr: 'The quick brown fox — 123',
    sampleEn: 'The quick brown fox — 123',
  },
  {
    id: 'Roboto',
    name: 'Roboto',
    displayNameAr: 'Roboto',
    displayNameEn: 'Roboto',
    category: 'en',
    cssFamily: '"Roboto", "Inter", system-ui, sans-serif',
    isDefault: true,
    sampleAr: 'The quick brown fox — 123',
    sampleEn: 'The quick brown fox — 123',
  },
  {
    id: 'Merriweather',
    name: 'Merriweather',
    displayNameAr: 'Merriweather',
    displayNameEn: 'Merriweather',
    category: 'en',
    cssFamily: '"Merriweather", Georgia, serif',
    isDefault: true,
    sampleAr: 'The quick brown fox — 123',
    sampleEn: 'The quick brown fox — 123',
  },
  {
    id: 'JetBrains Mono',
    name: 'JetBrains Mono',
    displayNameAr: 'JetBrains Mono',
    displayNameEn: 'JetBrains Mono',
    category: 'en',
    cssFamily: '"JetBrains Mono", "Roboto Mono", ui-monospace, monospace',
    isDefault: true,
    sampleAr: 'const pdf = 300_DPI; // 123',
    sampleEn: 'const pdf = 300_DPI; // 123',
  },
  {
    id: 'Playfair Display',
    name: 'Playfair Display',
    displayNameAr: 'Playfair Display',
    displayNameEn: 'Playfair Display',
    category: 'en',
    cssFamily: '"Playfair Display", Georgia, serif',
    isDefault: true,
    sampleAr: 'The quick brown fox — 123',
    sampleEn: 'The quick brown fox — 123',
  },
];

export const ALL_DEFAULT_FONTS = [...DEFAULT_ARABIC_FONTS, ...DEFAULT_ENGLISH_FONTS];

const SUPPORTED_FONT_EXTS = ['.ttf', '.otf', '.woff2', '.woff'];

export function isSupportedFontFile(file) {
  if (!file) return false;
  const name = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  if (SUPPORTED_FONT_EXTS.some((ext) => name.endsWith(ext))) return true;
  if (type.includes('font/') || type.includes('ttf') || type.includes('otf') || type.includes('woff')) {
    return true;
  }
  return false;
}

export function inferFontDisplayName(filename = '') {
  const base = String(filename || '')
    .replace(/\.(ttf|otf|woff2?|TTF|OTF|WOFF2?)$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || 'Custom Font';
}

export function sanitizeFontFamilyKey(id, name = '') {
  const slug = String(id || name || 'font')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
  return `APCustom_${slug || Date.now().toString(36)}`;
}

export function detectFontFormat(filename = '') {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.otf')) return 'opentype';
  if (lower.endsWith('.woff')) return 'woff';
  return 'truetype';
}

export function getMergedFontsByCategory(customFonts = [], category = 'ar') {
  const defaults = category === 'en' ? DEFAULT_ENGLISH_FONTS : DEFAULT_ARABIC_FONTS;
  const custom = (Array.isArray(customFonts) ? customFonts : [])
    .filter((f) => (f?.category || 'ar') === category)
    .map((f) => ({
      ...f,
      isDefault: false,
      cssFamily: `"${f.cssFamilyKey || f.id}", "Cairo", "Inter", system-ui, sans-serif`,
      sampleAr: "أبجد هوز — ورقة أحمد 2026",
      sampleEn: 'The quick brown fox — 123',
    }));
  return [...defaults, ...custom];
}

export function resolveFontFamilyCss(fontIdOrName, customFonts = []) {
  const key = String(fontIdOrName || '').trim();
  if (!key) return DEFAULT_ARABIC_FONTS[0].cssFamily;

  // Legacy V2.9 alias support
  if (key === 'Roboto Mono') {
    return '"Roboto Mono", "JetBrains Mono", ui-monospace, monospace';
  }

  const builtIn = ALL_DEFAULT_FONTS.find(
    (f) => f.id === key || f.name.toLowerCase() === key.toLowerCase()
  );
  if (builtIn) return builtIn.cssFamily;

  const custom = (Array.isArray(customFonts) ? customFonts : []).find(
    (f) => f.id === key || f.cssFamilyKey === key || f.name === key
  );
  if (custom) {
    return `"${custom.cssFamilyKey || custom.id}", "Cairo", "Inter", system-ui, sans-serif`;
  }

  // Fallback for direct CSS family keys already stored on an annotation
  if (key.startsWith('APCustom_')) {
    return `"${key}", "Cairo", "Inter", system-ui, sans-serif`;
  }

  return `"${key}", "Cairo", "Inter", system-ui, sans-serif`;
}

export function getFontDisplayLabel(fontIdOrName, customFonts = [], lang = 'ar') {
  const key = String(fontIdOrName || '').trim();
  if (!key) return 'Cairo';

  const builtIn = ALL_DEFAULT_FONTS.find(
    (f) => f.id === key || f.name.toLowerCase() === key.toLowerCase()
  );
  if (builtIn) return lang === 'ar' ? builtIn.name : builtIn.displayNameEn;

  const custom = (Array.isArray(customFonts) ? customFonts : []).find(
    (f) => f.id === key || f.cssFamilyKey === key || f.name === key
  );
  if (custom) return custom.name;

  return key;
}

// Track loaded FontFace instances by family key for clean unloading / deduplication
const registeredFontFaces = new Map();

export async function registerFontFaceInDocument(fontRecord) {
  if (
    typeof document === 'undefined' ||
    typeof FontFace === 'undefined' ||
    !fontRecord?.buffer
  ) {
    return false;
  }

  const familyKey = fontRecord.cssFamilyKey || sanitizeFontFamilyKey(fontRecord.id, fontRecord.name);
  if (registeredFontFaces.has(familyKey)) {
    return true;
  }

  try {
    const buf =
      fontRecord.buffer instanceof ArrayBuffer
        ? fontRecord.buffer.slice(0)
        : ArrayBuffer.isView(fontRecord.buffer)
          ? fontRecord.buffer.buffer.slice(
              fontRecord.buffer.byteOffset,
              fontRecord.buffer.byteOffset + fontRecord.buffer.byteLength
            )
          : null;
    if (!buf || buf.byteLength === 0) return false;

    const face = new FontFace(familyKey, buf);
    const loaded = await face.load();
    document.fonts.add(loaded);
    registeredFontFaces.set(familyKey, loaded);
    return true;
  } catch {
    return false;
  }
}

export function unregisterFontFaceInDocument(fontRecord) {
  if (typeof document === 'undefined' || !fontRecord) return;
  const familyKey = fontRecord.cssFamilyKey || fontRecord.id;
  const face = registeredFontFaces.get(familyKey);
  if (face) {
    try {
      document.fonts.delete(face);
    } catch {
      // Ignore cleanup error
    }
    registeredFontFaces.delete(familyKey);
  }
}

export async function hydrateAllCustomFontsFromVault() {
  const fonts = await listCustomFonts();
  await Promise.all(fonts.map((f) => registerFontFaceInDocument(f)));
  return fonts;
}

export async function waitForDocumentFontsReady() {
  if (typeof document === 'undefined' || !document.fonts?.ready) return;
  try {
    await document.fonts.ready;
  } catch {
    // Ignore restricted font loading environments
  }
}

/* ============================================================================
 * V3.0 Part 3A: Ready Font Pack URL + Dual-Layer Arabic/English Font Classifier
 * + Lazy JSZip Archive Extractor with Deduplication & Safety Limits
 * ============================================================================ */

export const READY_FONTS_PACK_URL = './downloads/mivra-fonts-pack.zip';
export const MAX_ZIP_FONT_FILES = 100;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB

export function isZipArchiveFile(file) {
  if (!file) return false;
  const name = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  return name.endsWith('.zip') || type.includes('zip');
}

export function normalizeFontNameKey(name = '') {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim();
}

export function isIgnoredArchiveEntry(entryPath = '') {
  const normalized = String(entryPath || '').replace(/\\/g, '/');
  if (!normalized || normalized.endsWith('/')) return true;
  const parts = normalized.split('/').filter(Boolean);
  for (const part of parts) {
    if (part === '__MACOSX' || part === '.DS_Store' || part.startsWith('._')) {
      return true;
    }
  }
  const baseName = parts[parts.length - 1] || '';
  return !isSupportedFontFile({ name: baseName, type: '' });
}

/**
 * Priority 1: Folder Path Hint Detection
 * Inspects directory segments inside a ZIP path for Arabic or English hints.
 */
export function detectCategoryFromPath(entryPath = '') {
  const normalized = String(entryPath || '').replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  // Inspect folder segments first (and fall back to full path)
  const dirSegments = segments.length > 1 ? segments.slice(0, -1) : [];

  for (const seg of dirSegments) {
    const lower = seg.toLowerCase();
    if (
      /(^|[^a-z])(arabic|ar)([^a-z]|$)/i.test(lower) ||
      /عربي|عربية|العربية/.test(seg)
    ) {
      return 'ar';
    }
    if (
      /(^|[^a-z])(english|en|latin)([^a-z]|$)/i.test(lower) ||
      /انكليزي|إنجليزي|انجليزي|الإنكليزية|الإنجليزية/.test(seg)
    ) {
      return 'en';
    }
  }
  return null;
}

const ARABIC_PROBE_CODEPOINTS = [
  0x0627, // ا
  0x0628, // ب
  0x062a, // ت
  0x062d, // ح
  0x0631, // ر
  0x0633, // س
  0x0639, // ع
  0x0641, // ف
  0x0644, // ل
  0x0645, // م
  0x0646, // ن
  0x064a, // ي
];

function checkFormat4HasCodepoint(view, subtableOffset, codepoint) {
  if (codepoint > 0xffff) return false;
  if (subtableOffset + 14 > view.byteLength) return false;
  const segCountX2 = view.getUint16(subtableOffset + 6, false);
  const segCount = segCountX2 >> 1;
  if (segCount <= 0 || segCount > 8192) return false;

  const endCodesStart = subtableOffset + 14;
  const startCodesStart = endCodesStart + segCountX2 + 2;
  const idDeltasStart = startCodesStart + segCountX2;
  const idRangeOffsetsStart = idDeltasStart + segCountX2;
  if (idRangeOffsetsStart + segCountX2 > view.byteLength) return false;

  for (let i = 0; i < segCount; i++) {
    const endCode = view.getUint16(endCodesStart + i * 2, false);
    if (codepoint > endCode) continue;
    const startCode = view.getUint16(startCodesStart + i * 2, false);
    if (codepoint < startCode) return false;

    const idDelta = view.getInt16(idDeltasStart + i * 2, false);
    const idRangeOffset = view.getUint16(idRangeOffsetsStart + i * 2, false);
    if (idRangeOffset === 0) {
      const glyphId = (codepoint + idDelta) & 0xffff;
      return glyphId !== 0;
    }
    const glyphAddr =
      idRangeOffsetsStart + i * 2 + idRangeOffset + (codepoint - startCode) * 2;
    if (glyphAddr + 2 > view.byteLength) return false;
    const glyphVal = view.getUint16(glyphAddr, false);
    if (glyphVal === 0) return false;
    return ((glyphVal + idDelta) & 0xffff) !== 0;
  }
  return false;
}

function checkFormat12HasCodepoint(view, subtableOffset, codepoint) {
  if (subtableOffset + 16 > view.byteLength) return false;
  const numGroups = view.getUint32(subtableOffset + 12, false);
  if (numGroups === 0 || numGroups > 100000) return false;
  const groupsStart = subtableOffset + 16;
  if (groupsStart + numGroups * 12 > view.byteLength) return false;

  // Binary search sorted groups
  let lo = 0;
  let hi = numGroups - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const off = groupsStart + mid * 12;
    const startChar = view.getUint32(off, false);
    const endChar = view.getUint32(off + 4, false);
    if (codepoint < startChar) {
      hi = mid - 1;
    } else if (codepoint > endChar) {
      lo = mid + 1;
    } else {
      const startGlyph = view.getUint32(off + 8, false);
      return startGlyph + (codepoint - startChar) !== 0;
    }
  }
  return false;
}

/**
 * Priority 2: Pure-JS OpenType / TrueType `cmap` Table Inspector
 * Parses sfnt `cmap` subtables (Format 4 & Format 12) to detect Arabic glyphs (U+0621–U+064A).
 * Returns:
 *  - 'ar' if Arabic glyphs are present
 *  - 'en' if valid sfnt cmap was parsed and contains NO Arabic glyphs
 *  - null if compressed (e.g., WOFF2/WOFF) or unparseable (caller falls back to active tab)
 */
export function inspectFontCmapForArabic(inputBytes) {
  if (!inputBytes) return null;
  const bytes =
    inputBytes instanceof Uint8Array
      ? inputBytes
      : inputBytes instanceof ArrayBuffer
        ? new Uint8Array(inputBytes)
        : ArrayBuffer.isView(inputBytes)
          ? new Uint8Array(inputBytes.buffer, inputBytes.byteOffset, inputBytes.byteLength)
          : null;

  if (!bytes || bytes.byteLength < 12) return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sfntTag = view.getUint32(0, false);
  // TrueType (0x00010000), OpenType CFF ('OTTO' = 0x4F54544F), Apple 'true' (0x74727565)
  const isSfnt = sfntTag === 0x00010000 || sfntTag === 0x4f54544f || sfntTag === 0x74727565;
  if (!isSfnt) return null;

  const numTables = view.getUint16(4, false);
  if (numTables === 0 || 12 + numTables * 16 > view.byteLength) return null;

  // Locate 'cmap' table (0x636D6170)
  let cmapOffset = 0;
  let cmapLength = 0;
  for (let i = 0; i < numTables; i++) {
    const recOffset = 12 + i * 16;
    const tag = view.getUint32(recOffset, false);
    if (tag === 0x636d6170) {
      cmapOffset = view.getUint32(recOffset + 8, false);
      cmapLength = view.getUint32(recOffset + 12, false);
      break;
    }
  }

  if (!cmapOffset || cmapOffset + 4 > view.byteLength || cmapLength < 4) {
    return null;
  }

  const numSubtables = view.getUint16(cmapOffset + 2, false);
  if (numSubtables === 0 || cmapOffset + 4 + numSubtables * 8 > view.byteLength) {
    return null;
  }

  let parsedAnyUnicodeSubtable = false;
  let arabicHits = 0;

  for (let i = 0; i < numSubtables; i++) {
    const subRec = cmapOffset + 4 + i * 8;
    const platformId = view.getUint16(subRec, false);
    const encodingId = view.getUint16(subRec + 2, false);
    const relOffset = view.getUint32(subRec + 4, false);
    const subOffset = cmapOffset + relOffset;

    // Only Unicode (platform 0) or Windows Unicode (platform 3, encoding 1 or 10)
    const isUnicode =
      platformId === 0 || (platformId === 3 && (encodingId === 1 || encodingId === 10));
    if (!isUnicode || subOffset + 2 > view.byteLength) continue;

    const format = view.getUint16(subOffset, false);
    if (format === 4) {
      parsedAnyUnicodeSubtable = true;
      for (const cp of ARABIC_PROBE_CODEPOINTS) {
        if (checkFormat4HasCodepoint(view, subOffset, cp)) arabicHits++;
      }
      if (arabicHits >= 3) return 'ar';
    } else if (format === 12) {
      parsedAnyUnicodeSubtable = true;
      for (const cp of ARABIC_PROBE_CODEPOINTS) {
        if (checkFormat12HasCodepoint(view, subOffset, cp)) arabicHits++;
      }
      if (arabicHits >= 3) return 'ar';
    }
  }

  if (!parsedAnyUnicodeSubtable) return null;
  return arabicHits >= 3 ? 'ar' : 'en';
}

/**
 * Combines Priority 1 (Folder Path Hint) -> Priority 2 (SFNT cmap Inspection) -> Fallback tab.
 */
export function classifyImportedFont({ path = '', bytes = null, fallbackCategory = 'ar' } = {}) {
  const fromPath = detectCategoryFromPath(path);
  if (fromPath) {
    return { category: fromPath, reason: 'folder-hint' };
  }

  const fromCmap = inspectFontCmapForArabic(bytes);
  if (fromCmap === 'ar') {
    return { category: 'ar', reason: 'cmap-arabic' };
  }
  if (fromCmap === 'en') {
    return { category: 'en', reason: 'cmap-latin' };
  }

  return {
    category: fallbackCategory === 'en' ? 'en' : 'ar',
    reason: 'fallback',
  };
}

/**
 * Lazy-loads JSZip on demand and extracts all valid font files from a .ZIP archive locally.
 * Skips macOS/hidden artifacts (__MACOSX, ._*, .DS_Store), deduplicates against existing fonts,
 * and enforces safe limits (max 100 font files / 50 MB uncompressed).
 */
export async function extractFontsFromZipBuffer(
  zipBytes,
  {
    fallbackCategory = 'ar',
    existingNames = [],
    maxFiles = MAX_ZIP_FONT_FILES,
    maxTotalBytes = MAX_ZIP_UNCOMPRESSED_BYTES,
    maxSingleBytes = ZIP_GUARD_LIMITS.maxSingleEntryBytes,
  } = {}
) {
  // Reject non-ZIP spoofed files via magic header inspection before decompressing
  const zipSig = detectMagicFileType(zipBytes);
  if (zipSig !== 'zip') {
    return {
      items: [],
      skippedDuplicates: 0,
      skippedInvalid: 1,
      limitReached: false,
      securityRejected: true,
      totalUncompressed: 0,
    };
  }

  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(zipBytes);

  const seenNormalized = new Set(
    (Array.isArray(existingNames) ? existingNames : [])
      .map((n) => normalizeFontNameKey(n))
      .filter(Boolean)
  );

  const items = [];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;
  let limitReached = false;
  let securityRejected = false;
  let totalUncompressed = 0;

  const customLimits = {
    ...ZIP_GUARD_LIMITS,
    maxEntries: maxFiles,
    maxTotalUncompressedBytes: maxTotalBytes,
    maxSingleEntryBytes: maxSingleBytes,
  };

  const entries = Object.values(zip.files || {});
  for (const entry of entries) {
    if (!entry || entry.dir) continue;
    const entryPath = String(entry.name || '');

    if (isIgnoredArchiveEntry(entryPath)) {
      if (
        !entryPath.includes('__MACOSX') &&
        !entryPath.endsWith('.DS_Store') &&
        !entryPath.split('/').pop()?.startsWith('._')
      ) {
        skippedInvalid++;
      }
      continue;
    }

    // Pre-decompression metadata zip-bomb check when JSZip exposes uncompressedSize
    const metaUncompressed = Number(entry?._data?.uncompressedSize) || 0;
    const metaCompressed = Number(entry?._data?.compressedSize) || 0;
    if (metaUncompressed > 0) {
      const preCheck = validateZipEntryLimits({
        entryCount: items.length,
        uncompressedBytes: metaUncompressed,
        compressedBytes: metaCompressed,
        totalUncompressedBytes: totalUncompressed,
        limits: customLimits,
      });
      if (!preCheck.ok) {
        if (preCheck.reason === 'zip-bomb-ratio-exceeded') {
          securityRejected = true;
          skippedInvalid++;
          continue;
        }
        if (preCheck.reason === 'single-entry-too-large') {
          skippedInvalid++;
          continue;
        }
        limitReached = true;
        break;
      }
    }

    if (items.length >= maxFiles) {
      limitReached = true;
      break;
    }

    const rawBaseName = entryPath.replace(/\\/g, '/').split('/').pop() || entryPath;
    const baseFileName = sanitizeFilename(rawBaseName, 'font.ttf');
    const displayName = inferFontDisplayName(baseFileName);
    const normKey = normalizeFontNameKey(displayName);
    if (normKey && seenNormalized.has(normKey)) {
      skippedDuplicates++;
      continue;
    }

    const bytes = await entry.async('uint8array');
    if (!bytes || bytes.byteLength === 0) {
      skippedInvalid++;
      continue;
    }

    // Post-decompression size & ratio guard
    const postCheck = validateZipEntryLimits({
      entryCount: items.length,
      uncompressedBytes: bytes.byteLength,
      compressedBytes: metaCompressed,
      totalUncompressedBytes: totalUncompressed,
      limits: customLimits,
    });
    if (!postCheck.ok) {
      if (postCheck.reason === 'zip-bomb-ratio-exceeded') {
        securityRejected = true;
        skippedInvalid++;
        continue;
      }
      if (postCheck.reason === 'single-entry-too-large') {
        skippedInvalid++;
        continue;
      }
      limitReached = true;
      break;
    }

    // Magic-bytes font header verification (TTF / OTF / WOFF / WOFF2)
    const detectedFontType = detectMagicFileType(bytes);
    if (
      detectedFontType !== 'ttf' &&
      detectedFontType !== 'otf' &&
      detectedFontType !== 'woff' &&
      detectedFontType !== 'woff2'
    ) {
      skippedInvalid++;
      continue;
    }

    totalUncompressed += bytes.byteLength;
    if (normKey) seenNormalized.add(normKey);

    const { category, reason } = classifyImportedFont({
      path: entryPath,
      bytes,
      fallbackCategory,
    });

    items.push({
      tempId: `zipfont-${items.length}-${Math.random().toString(36).slice(2, 6)}`,
      fileName: baseFileName,
      entryPath,
      name: displayName,
      format: detectFontFormat(baseFileName),
      category,
      classificationReason: reason,
      size: bytes.byteLength,
      bytes,
    });
  }

  return {
    items,
    skippedDuplicates,
    skippedInvalid,
    limitReached,
    securityRejected,
    totalUncompressed,
  };
}

