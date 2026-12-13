/**
 * Formatting, Arabic pluralization, and browser/native download helpers.
 */
import { isNativeAndroid, saveOutputDocument } from './ahmedPaperNative.ts';

export function yieldToMain() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function stripPdfExtension(filename = 'ملف') {
  return String(filename).replace(/\.pdf$/i, '').trim() || 'ملف';
}

/**
 * Smart middle-truncation for long unbroken filenames while ALWAYS preserving the extension
 * (e.g. "Architecture_Lec…2026.pdf"). Original full filename remains untouched for downloads/saves.
 */
export function formatDisplayFilename(name, maxLength = 30) {
  const raw = String(name || '').trim();
  const limit = Math.max(12, Math.floor(Number(maxLength) || 30));
  if (!raw || raw.length <= limit) return raw;

  const lastDot = raw.lastIndexOf('.');
  const hasExt = lastDot > 0 && lastDot < raw.length - 1 && raw.length - lastDot <= 8;
  const ext = hasExt ? raw.slice(lastDot) : '';
  const base = hasExt ? raw.slice(0, lastDot) : raw;

  const available = limit - ext.length - 1; // 1 char for ellipsis
  if (available <= 4) {
    return `${raw.slice(0, Math.max(4, limit - 1))}…`;
  }

  const headLen = Math.ceil(available * 0.62);
  const tailLen = Math.max(2, available - headLen);
  if (base.length <= headLen + tailLen) {
    return `${base}${ext}`;
  }
  return `${base.slice(0, headLen)}…${base.slice(base.length - tailLen)}${ext}`;
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 كيلوبايت';
  if (bytes < 1024) return `${bytes} بايت`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} كيلوبايت`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} ميجابايت`;
}

export function formatArabicPages(count) {
  const n = Number(count) || 0;
  if (n === 0) return '0 صفحة';
  if (n === 1) return 'صفحة واحدة';
  if (n === 2) return 'صفحتان';
  if (n >= 3 && n <= 10) return `${n} صفحات`;
  return `${n} صفحة`;
}

export function formatArabicChunksCount(count) {
  const n = Number(count) || 0;
  if (n === 1) return 'قسم واحد';
  if (n === 2) return 'قسمين';
  if (n >= 3 && n <= 10) return `${n} أقسام`;
  return `${n} قسماً`;
}

export function normalizeArabicDigits(str = '') {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const extendedArabic = '۰۱۲۳۴۵۶۷۸۹';
  return String(str).replace(/[٠-٩۰-۹]/g, (ch) => {
    const idx1 = arabicIndic.indexOf(ch);
    if (idx1 !== -1) return String(idx1);
    const idx2 = extendedArabic.indexOf(ch);
    return idx2 !== -1 ? String(idx2) : ch;
  });
}

export function createBlobUrl(bytes, mimeType = 'application/pdf') {
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export function triggerBlobDownload(blobUrl, filename) {
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function downloadBytesDirect(bytes, filename, mimeType = 'application/pdf') {
  if (isNativeAndroid()) {
    const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    saveOutputDocument(safeBytes, filename || 'document.pdf').catch(() => {});
    return;
  }
  const url = createBlobUrl(bytes, mimeType);
  triggerBlobDownload(url, filename);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
}

export function downloadBlobDirect(blob, filename) {
  const url = URL.createObjectURL(blob);
  triggerBlobDownload(url, filename);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
}

export function revokeUrlList(urls = []) {
  for (const url of urls) {
    if (url && typeof url === 'string' && url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked URLs
      }
    }
  }
}

export function getFriendlyPdfError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  if (
    msg.includes('encrypt') ||
    msg.includes('password') ||
    error?.name === 'PasswordException'
  ) {
    return 'هذا الملف محمي بكلمة مرور أو مشفّر ولا يمكن معالجته مباشرة. يرجى إزالة الحماية أولاً ثم المحاولة مجدداً.';
  }
  if (
    msg.includes('invalid pdf') ||
    msg.includes('no pdf header') ||
    msg.includes('failed to parse') ||
    msg.includes('corrupt')
  ) {
    return 'ملف PDF تالف أو غير صالح. تأكد من أن الملف سليم وغير معطوب.';
  }
  if (msg.includes('empty') || msg.includes('0 pages')) {
    return 'الملف لا يحتوي على أي صفحات صالحة للمعالجة.';
  }
  return 'تعذّر قراءة ملف PDF. تأكد من سلامة الملف وحاول مرة أخرى.';
}
