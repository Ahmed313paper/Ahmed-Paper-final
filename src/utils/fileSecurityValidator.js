/**
 * Ahmed's Paper V3.0 (Part 3B) — Production Client-Side Security & Validation Engine
 *
 * 1) Magic Bytes File Signature Validation (never trust file extensions alone)
 * 2) XSS / Bidi-Spoofing Text & Filename Sanitization
 * 3) Zip Bomb & Resource Exhaustion Ceilings for Font Pack Archives
 */

export const ZIP_GUARD_LIMITS = {
  maxEntries: 100,
  maxTotalUncompressedBytes: 50 * 1024 * 1024, // 50 MB total
  maxSingleEntryBytes: 10 * 1024 * 1024, // 10 MB per single font file
  maxCompressionRatio: 100, // Reject >100:1 decompression ratio on entries > 64 KB
  ratioCheckThresholdBytes: 64 * 1024,
};

function toUint8Array(input) {
  if (!input) return null;
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return null;
}

function matchBytesAt(bytes, offset, sig) {
  if (!bytes || offset < 0 || bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

const PDF_HEADER_SCAN_BYTES = 1024;

/**
 * Checks whether the first 1024 bytes contain the standard PDF header "%PDF-"
 * (bytes [0x25, 0x50, 0x44, 0x46, 0x2D]) per ISO 32000, avoiding any endianness issues.
 */
export function hasPdfMagicHeader(inputBytes) {
  const bytes = toUint8Array(inputBytes);
  if (!bytes || bytes.length < 5) return false;
  const headerSlice = bytes.subarray(0, Math.min(bytes.length, PDF_HEADER_SCAN_BYTES));

  if (typeof TextDecoder === 'function') {
    try {
      if (new TextDecoder('latin1').decode(headerSlice).includes('%PDF-')) {
        return true;
      }
    } catch {
      // Fall through to direct byte sequence scan
    }
  }

  const limit = headerSlice.length - 5;
  for (let i = 0; i <= limit; i += 1) {
    if (
      headerSlice[i] === 0x25 &&
      headerSlice[i + 1] === 0x50 &&
      headerSlice[i + 2] === 0x44 &&
      headerSlice[i + 3] === 0x46 &&
      headerSlice[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Inspects binary header bytes to determine the genuine file format.
 * Supports: pdf, png, jpeg, webp, zip, ttf, otf, woff, woff2, txt, unknown.
 */
export function detectMagicFileType(inputBytes) {
  const bytes = toUint8Array(inputBytes);
  if (!bytes || bytes.length < 4) return 'unknown';

  // PDF: "%PDF-" (25 50 44 46 2D) anywhere within the first 1024 bytes per PDF spec
  if (hasPdfMagicHeader(bytes)) {
    return 'pdf';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchBytesAt(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (matchBytesAt(bytes, 0, [0xff, 0xd8, 0xff])) {
    return 'jpeg';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes.length >= 12 &&
    matchBytesAt(bytes, 0, [0x52, 0x49, 0x46, 0x46]) &&
    matchBytesAt(bytes, 8, [0x57, 0x45, 0x42, 0x50])
  ) {
    return 'webp';
  }

  // ZIP / OOXML (DOCX, XLSX, PPTX): PK\x03\x04 or empty archive PK\x05\x06
  if (
    matchBytesAt(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) ||
    matchBytesAt(bytes, 0, [0x50, 0x4b, 0x05, 0x06])
  ) {
    return 'zip';
  }

  // Legacy OLE2 Office (.xls / .doc / .ppt): D0 CF 11 E0 A1 B1 1A E1
  if (matchBytesAt(bytes, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return 'ole2';
  }

  // TrueType Font (TTF): 00 01 00 00 or 'true' (74 72 75 65)
  if (
    matchBytesAt(bytes, 0, [0x00, 0x01, 0x00, 0x00]) ||
    matchBytesAt(bytes, 0, [0x74, 0x72, 0x75, 0x65])
  ) {
    return 'ttf';
  }

  // OpenType Font (OTF): 'OTTO' (4F 54 54 4F)
  if (matchBytesAt(bytes, 0, [0x4f, 0x54, 0x54, 0x4f])) {
    return 'otf';
  }

  // WOFF2: 'wOF2' (77 4F 46 32)
  if (matchBytesAt(bytes, 0, [0x77, 0x4f, 0x46, 0x32])) {
    return 'woff2';
  }

  // WOFF: 'wOFF' (77 4F 46 46)
  if (matchBytesAt(bytes, 0, [0x77, 0x4f, 0x46, 0x46])) {
    return 'woff';
  }

  // Plain text / CSV heuristic (no NUL bytes in sample window)
  const sampleLen = Math.min(bytes.length, 512);
  let hasNul = false;
  let printableCount = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const b = bytes[i];
    if (b === 0) {
      hasNul = true;
      break;
    }
    if (b === 9 || b === 10 || b === 13 || (b >= 32 && b <= 126) || b >= 128) {
      printableCount += 1;
    }
  }
  if (!hasNul && sampleLen > 0 && printableCount / sampleLen >= 0.9) {
    return 'txt';
  }

  return 'unknown';
}

const EXPECTED_GROUP_TYPES = {
  pdf: new Set(['pdf']),
  image: new Set(['png', 'jpeg', 'webp']),
  zip: new Set(['zip']),
  font: new Set(['ttf', 'otf', 'woff', 'woff2']),
  office: new Set(['zip', 'ole2', 'txt']),
};

function makeSignatureResult(isValid, detectedType, reason) {
  return {
    ok: isValid,
    valid: isValid,
    detectedType,
    reason,
  };
}

/**
 * Reads up to the first 1024 header bytes from a File/Blob (via non-destructive `slice(0, 1024).arrayBuffer()`)
 * or accepts raw bytes directly without ever consuming or detaching the caller's File/ArrayBuffer,
 * then validates against the expected format group ('pdf' | 'image' | 'zip' | 'font' | 'office').
 * Never rejects solely because `file.type` is empty or `application/octet-stream`.
 */
export async function validateFileSignature(fileOrBytes, expectedGroup = 'pdf') {
  if (!fileOrBytes) {
    return makeSignatureResult(false, 'unknown', 'empty-input');
  }

  let headerBytes = null;
  const rawView = toUint8Array(fileOrBytes);
  if (rawView) {
    // Non-destructive read-only window (never transfers or detaches caller's ArrayBuffer)
    headerBytes = rawView.subarray(0, Math.min(rawView.byteLength, PDF_HEADER_SCAN_BYTES));
  } else {
    try {
      if (typeof fileOrBytes.slice === 'function') {
        const slicedBlob = fileOrBytes.slice(0, PDF_HEADER_SCAN_BYTES);
        const buf = await slicedBlob.arrayBuffer();
        headerBytes = new Uint8Array(buf);
      } else if (typeof fileOrBytes.arrayBuffer === 'function') {
        const buf = await fileOrBytes.arrayBuffer();
        headerBytes = new Uint8Array(buf, 0, Math.min(buf.byteLength, PDF_HEADER_SCAN_BYTES));
      }
    } catch {
      return makeSignatureResult(false, 'unknown', 'unreadable-file');
    }
  }

  if (!headerBytes || headerBytes.byteLength < 4) {
    return makeSignatureResult(false, 'unknown', 'file-too-small');
  }

  const detectedType = detectMagicFileType(headerBytes);
  const allowed = EXPECTED_GROUP_TYPES[expectedGroup];
  if (!allowed) {
    return makeSignatureResult(false, detectedType, 'unknown-expected-group');
  }

  // Extra check for office plain-text: only accept 'txt' if filename ends with .csv or .txt
  if (expectedGroup === 'office' && detectedType === 'txt') {
    const name = String(fileOrBytes.name || '').toLowerCase();
    if (name && !/\.(csv|txt)$/i.test(name)) {
      return makeSignatureResult(false, detectedType, 'spoofed-office-extension');
    }
  }

  if (!allowed.has(detectedType)) {
    return makeSignatureResult(
      false,
      detectedType,
      `magic-mismatch:expected-${expectedGroup}:got-${detectedType}`
    );
  }

  return makeSignatureResult(true, detectedType, 'valid');
}

/**
 * Universal Magic-Byte Document Format Inspector (PDF, DOCX, PPTX, Legacy OLE2, Corrupted).
 * - PDF: `%PDF-` anywhere in first 1024 bytes -> `format: 'pdf'`
 * - OOXML ZIP (`50 4B 03 04`): inspects internal ZIP entries via JSZip:
 *     - `word/document.xml` -> `format: 'docx'`
 *     - `ppt/presentation.xml` -> `format: 'pptx'`
 * - Legacy binary Office OLE2 (`D0 CF 11 E0 A1 B1 1A E1`) -> `format: 'legacy-office'`
 * Never mutates or detaches the caller's File/ArrayBuffer.
 */
export async function inspectDocumentFormat(fileOrBytes, fileName = '') {
  if (!fileOrBytes) {
    return { ok: false, format: 'invalid', reason: 'empty-input' };
  }

  let rawBytes = toUint8Array(fileOrBytes);
  const nameHint = String(fileName || fileOrBytes?.name || '').toLowerCase();

  // Fast 1024-byte header sniff first without reading huge files needlessly if invalid
  let headerBytes = null;
  if (rawBytes) {
    headerBytes = rawBytes.subarray(0, Math.min(rawBytes.byteLength, PDF_HEADER_SCAN_BYTES));
  } else {
    try {
      if (typeof fileOrBytes.slice === 'function') {
        const buf = await fileOrBytes.slice(0, PDF_HEADER_SCAN_BYTES).arrayBuffer();
        headerBytes = new Uint8Array(buf);
      } else if (typeof fileOrBytes.arrayBuffer === 'function') {
        const fullBuf = await fileOrBytes.arrayBuffer();
        rawBytes = new Uint8Array(fullBuf);
        headerBytes = rawBytes.subarray(0, Math.min(rawBytes.byteLength, PDF_HEADER_SCAN_BYTES));
      }
    } catch {
      return { ok: false, format: 'invalid', reason: 'unreadable-file' };
    }
  }

  if (!headerBytes || headerBytes.byteLength < 4) {
    return { ok: false, format: 'invalid', reason: 'file-too-small' };
  }

  const magic = detectMagicFileType(headerBytes);

  if (magic === 'pdf') {
    return { ok: true, format: 'pdf', reason: 'valid-pdf' };
  }

  if (magic === 'ole2') {
    return { ok: false, format: 'legacy-office', reason: 'legacy-ole2-office' };
  }

  if (magic === 'zip') {
    try {
      let archiveBytes = rawBytes;
      if (!archiveBytes && typeof fileOrBytes.arrayBuffer === 'function') {
        const fullBuf = await fileOrBytes.arrayBuffer();
        archiveBytes = new Uint8Array(fullBuf);
      }
      if (!archiveBytes || archiveBytes.byteLength < 22) {
        return { ok: false, format: 'invalid', reason: 'corrupted-zip' };
      }
      const { default: JSZip } = await import('jszip');
      const zip = await JSZip.loadAsync(archiveBytes);
      const entryNames = Object.keys(zip.files).map((k) => k.toLowerCase());

      if (entryNames.some((k) => k === 'word/document.xml' || k.startsWith('word/document'))) {
        return { ok: true, format: 'docx', reason: 'valid-docx' };
      }
      if (
        entryNames.some(
          (k) => k === 'ppt/presentation.xml' || k.startsWith('ppt/slides/slide')
        )
      ) {
        return { ok: true, format: 'pptx', reason: 'valid-pptx' };
      }
      if (entryNames.some((k) => k === 'xl/workbook.xml')) {
        return { ok: false, format: 'xlsx', reason: 'spreadsheet-not-reader-doc' };
      }
      return { ok: false, format: 'invalid', reason: 'unsupported-zip-archive' };
    } catch {
      return { ok: false, format: 'invalid', reason: 'corrupted-ooxml' };
    }
  }

  if (/\.(doc|ppt)$/i.test(nameHint)) {
    return { ok: false, format: 'legacy-office', reason: 'legacy-extension' };
  }

  return { ok: false, format: 'invalid', reason: `unsupported-magic:${magic}` };
}

/**
 * Strips dangerous control characters, NUL bytes, Unicode bidi-override spoofing chars,
 * and raw HTML tags from untrusted strings (PDF titles, OCR output, annotations, filenames).
 */
export function sanitizeTextInput(raw, { maxLength = 4000, preserveNewlines = true } = {}) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);

  // Remove NUL and C0/C1 control characters (keeping \n and \t when preserveNewlines is true)
  if (preserveNewlines) {
    text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
  } else {
    text = text.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ');
  }

  // Neutralize Unicode Bidi override/isolate spoofing characters (Trojan Source / filename spoofing)
  text = text.replace(/[\u202A-\u202E\u2066-\u2069\u200E\u200F]/g, '');

  // Strip executable script/style blocks and angle-bracket HTML tags cleanly
  text = text
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, '');

  // Neutralize javascript: / vbscript: URI prefixes if injected as plain text
  text = text.replace(/\b(?:javascript|vbscript)\s*:/gi, '');

  if (Number.isFinite(maxLength) && maxLength > 0 && text.length > maxLength) {
    text = text.slice(0, maxLength);
  }

  return preserveNewlines ? text : text.replace(/\s+/g, ' ').trim();
}

/**
 * Sanitizes filenames against path traversal, bidi spoofing, and invalid filesystem characters.
 */
export function sanitizeFilename(rawName, fallback = 'document.pdf') {
  const cleaned = sanitizeTextInput(rawName, { maxLength: 180, preserveNewlines: false })
    .replace(/[\\/]+/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim();
  return cleaned || fallback;
}

/**
 * Enforces Zip Bomb & Resource Exhaustion limits on archive entries before decompression/commit.
 */
export function validateZipEntryLimits({
  entryCount = 0,
  uncompressedBytes = 0,
  compressedBytes = 0,
  totalUncompressedBytes = 0,
  limits = ZIP_GUARD_LIMITS,
} = {}) {
  if (entryCount >= limits.maxEntries) {
    return { ok: false, reason: 'max-entries-exceeded' };
  }
  if (uncompressedBytes > limits.maxSingleEntryBytes) {
    return { ok: false, reason: 'single-entry-too-large' };
  }
  if (totalUncompressedBytes + uncompressedBytes > limits.maxTotalUncompressedBytes) {
    return { ok: false, reason: 'total-size-exceeded' };
  }
  if (
    uncompressedBytes >= limits.ratioCheckThresholdBytes &&
    compressedBytes > 0 &&
    uncompressedBytes / compressedBytes > limits.maxCompressionRatio
  ) {
    return { ok: false, reason: 'zip-bomb-ratio-exceeded' };
  }
  return { ok: true, reason: 'ok' };
}
