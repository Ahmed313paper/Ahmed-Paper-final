/**
 * Pure PDF.js document security & offline font/CMap/WASM configuration.
 * Decoupled from Vite's `?url` worker asset import so it is cleanly testable in Node.
 */
export const PDFJS_FONT_CONFIG = {
  standardFontDataUrl: './pdfjs/standard_fonts/',
  cMapUrl: './pdfjs/cmaps/',
  wasmUrl: './pdfjs/wasm/',
  cMapPacked: true,
};

function resolveLocalAssetUrl(relPath) {
  if (typeof window !== 'undefined' && window.location?.href && window.location.origin !== 'null') {
    try {
      return new URL(relPath, window.location.href).href;
    } catch {
      return relPath;
    }
  }
  return relPath;
}

export function isMobileOrWebViewEnv(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  const touch = Number(nav.maxTouchPoints || 0);
  return (
    /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|wv\b/i.test(ua) ||
    (/Macintosh/i.test(ua) && touch > 1)
  );
}

/**
 * Safely clones binary input into a fresh Uint8Array so PDF.js worker transfer
 * NEVER detaches the caller's cached ArrayBuffer / Uint8Array.
 */
function clonePdfBytesSafely(bytes) {
  if (!bytes) return new Uint8Array(0);
  if (bytes instanceof Uint8Array) {
    return bytes.slice(0);
  }
  if (bytes instanceof ArrayBuffer) {
    return new Uint8Array(bytes.slice(0));
  }
  if (ArrayBuffer.isView(bytes)) {
    return new Uint8Array(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    );
  }
  return new Uint8Array(bytes);
}

/**
 * Builds hardened PDF.js document parameters supporting both:
 * - Zero-copy URL streaming (`Capacitor.convertFileSrc(path)` / `webUrl`) with `rangeChunkSize: 65536`
 * - In-memory `Uint8Array` / `ArrayBuffer` binary inputs (cloned safely to prevent worker detachment)
 * - `enableScripting: false` & `isEvalSupported: false` strictly block embedded PDF JavaScript
 * - Local bundled standard fonts, CMaps, and WASM decoders (JBIG2/OpenJPEG/QCMS) for zero blank pages
 * - `useSystemFonts: true` prevents missing glyph boxes on Arabic/custom documents
 * - `isOffscreenCanvasSupported: false` on mobile/WebViews prevents blank white canvas bugs
 */
export function buildPdfJsDocumentParams(source, extra = {}) {
  const isMobile = isMobileOrWebViewEnv();
  const baseParams = {
    standardFontDataUrl: resolveLocalAssetUrl(PDFJS_FONT_CONFIG.standardFontDataUrl),
    cMapUrl: resolveLocalAssetUrl(PDFJS_FONT_CONFIG.cMapUrl),
    wasmUrl: resolveLocalAssetUrl(PDFJS_FONT_CONFIG.wasmUrl),
    cMapPacked: PDFJS_FONT_CONFIG.cMapPacked,
    enableScripting: false,
    isEvalSupported: false,
    useSystemFonts: true,
    isOffscreenCanvasSupported: !isMobile,
  };

  if (typeof source === 'string' && source.trim().length > 0) {
    return {
      url: source,
      disableAutoFetch: false,
      rangeChunkSize: 65536,
      ...baseParams,
      ...extra,
    };
  }

  return {
    data: clonePdfBytesSafely(source),
    ...baseParams,
    ...extra,
  };
}
