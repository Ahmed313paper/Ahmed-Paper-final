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

function isIosOrMobileShareHost() {
  if (typeof navigator === 'undefined') return false;
  const ua = String(navigator.userAgent || '');
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && Number(navigator.maxTouchPoints || 0) > 1)
  );
}

/**
 * Unified MIRVA Three-Tier File Exporter:
 * - Tier 1 (Capacitor Android APK): saves directly to /storage/emulated/0/Download/MIRVA/AhmedsPaper/
 * - Tier 2 (iOS Safari / Mobile Web with Web Share Files): invokes native share sheet for "Save to Files"
 * - Tier 3 (Desktop Web / Fallback): triggers standard Blob download with safe URL revocation
 */
export async function exportMirvaFile(
  bytesOrBlob,
  filename = 'document.pdf',
  mimeType = 'application/pdf',
  { subFolder = '', preferShareOnIos = true } = {}
) {
  const safeName = String(filename || 'document.pdf').trim() || 'document.pdf';

  // Tier 1: Native Capacitor Android APK
  if (isNativeAndroid()) {
    try {
      const safeBytes =
        bytesOrBlob instanceof Blob
          ? new Uint8Array(await bytesOrBlob.arrayBuffer())
          : bytesOrBlob instanceof Uint8Array
            ? bytesOrBlob
            : new Uint8Array(bytesOrBlob);
      const saved = await saveOutputDocument(safeBytes, safeName, subFolder);
      if (saved?.path) {
        return { ok: true, tier: 'native-android', path: saved.path, name: saved.name || safeName };
      }
    } catch {
      // fall through gracefully if native storage call fails
    }
  }

  const blob =
    bytesOrBlob instanceof Blob
      ? bytesOrBlob
      : new Blob([bytesOrBlob], { type: mimeType || 'application/octet-stream' });

  // Tier 2: iOS Safari / iPadOS native share sheet ("Save to Files" / AirDrop)
  if (
    preferShareOnIos &&
    isIosOrMobileShareHost() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File === 'function'
  ) {
    try {
      const file = new File([blob], safeName, { type: blob.type || mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: safeName });
        return { ok: true, tier: 'ios-web-share', name: safeName };
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { ok: false, tier: 'ios-web-share', cancelled: true, name: safeName };
      }
      // fallback cleanly to Blob download
    }
  }

  // Tier 3: Standard Desktop/Mobile Web Blob Download
  const url = URL.createObjectURL(blob);
  triggerBlobDownload(url, safeName);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
  return { ok: true, tier: 'web-blob', name: safeName };
}

export function downloadBytesDirect(bytes, filename, mimeType = 'application/pdf') {
  void exportMirvaFile(bytes, filename, mimeType);
}

export function downloadBlobDirect(blob, filename) {
  void exportMirvaFile(blob, filename, blob?.type || 'application/octet-stream');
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
