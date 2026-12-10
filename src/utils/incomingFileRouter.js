/**
 * Ahmed's Paper V3.0 Part 2 — Smart Incoming File Router (PWA + Capacitor APK Intent Bridge Ready)
 * Centralizes external files arriving from:
 * 1) PWA File Handling API (`window.launchQueue.setConsumer`)
 * 2) Web Share Target cache handoff (`POST /share-target`)
 * 3) Native Capacitor APK Intent Bridge:
 *    - Global hook `window.__AHMED_PAPER_RECEIVE_FILES__(files)`
 *    - Custom DOM event `window.addEventListener('ahmed-paper-incoming-files', ...)`
 *    - `Capacitor.Plugins.App` (`appUrlOpen` / `getLaunchUrl`)
 * 4) Global Desktop Drag-and-Drop onto the app window.
 */

import {
  EXTERNAL_OPENED_PATH,
  consumeSharedTargetFiles,
  extractFilenameFromUri,
} from './externalFileHandler.js';
import { detectMagicFileType, inspectDocumentFormat } from './fileSecurityValidator.js';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;
const OFFICE_EXT_RE = /\.(docx|pptx|xlsx|xls|csv|txt)$/i;
const PDF_EXT_RE = /\.pdf$/i;

export function detectIncomingFileCategory(file) {
  if (!file) return 'unsupported';
  const name = String(file.name || '').trim();
  const type = String(file.type || '').toLowerCase();

  if (type === 'application/pdf' || PDF_EXT_RE.test(name)) {
    return 'pdf';
  }
  if (
    type === 'image/jpeg' ||
    type === 'image/jpg' ||
    type === 'image/png' ||
    type === 'image/webp' ||
    IMAGE_EXT_RE.test(name)
  ) {
    return 'image';
  }
  if (
    type.includes('wordprocessingml') ||
    type.includes('spreadsheetml') ||
    type.includes('presentationml') ||
    type === 'application/vnd.ms-excel' ||
    type === 'text/csv' ||
    type === 'text/plain' ||
    OFFICE_EXT_RE.test(name)
  ) {
    return 'office';
  }
  return 'unsupported';
}

export async function resolveIncomingFileCategory(file) {
  const quick = detectIncomingFileCategory(file);
  if (quick !== 'unsupported') return quick;
  if (!file || typeof file.arrayBuffer !== 'function') return 'unsupported';

  try {
    const sliceBlob = typeof file.slice === 'function' ? file.slice(0, 1024) : file;
    const headBuf = await sliceBlob.arrayBuffer();
    const headBytes = new Uint8Array(headBuf);
    const magic = detectMagicFileType(headBytes);
    if (magic === 'pdf') return 'pdf';
    if (magic === 'png' || magic === 'jpeg' || magic === 'webp') return 'image';
    if (magic === 'zip') {
      const inspected = await inspectDocumentFormat(file);
      if (inspected?.ok && (inspected.format === 'docx' || inspected.format === 'pptx')) {
        return 'office';
      }
    }
  } catch {
    // ignore unreadable stream
  }
  return 'unsupported';
}

function buildRoutePlanFromBuckets(buckets) {
  const totalSupported = buckets.pdfs.length + buckets.images.length + buckets.office.length;

  if (buckets.pdfs.length > 0) {
    return {
      action: 'quick-open-pdf',
      files: buckets.pdfs,
      ignoredCount: buckets.images.length + buckets.office.length + buckets.unsupported.length,
      unsupportedNames: buckets.unsupported.map((f) => f.name || 'file'),
      mixed: buckets.images.length > 0 || buckets.office.length > 0 || buckets.unsupported.length > 0,
      buckets,
    };
  }

  if (buckets.images.length > 0) {
    return {
      action: 'route-images-to-pdf',
      files: buckets.images,
      ignoredCount: buckets.office.length + buckets.unsupported.length,
      unsupportedNames: buckets.unsupported.map((f) => f.name || 'file'),
      mixed: buckets.office.length > 0 || buckets.unsupported.length > 0,
      buckets,
    };
  }

  if (buckets.office.length > 0) {
    return {
      action: 'route-office-converter',
      files: buckets.office,
      ignoredCount: buckets.unsupported.length,
      unsupportedNames: buckets.unsupported.map((f) => f.name || 'file'),
      mixed: buckets.unsupported.length > 0,
      buckets,
    };
  }

  return {
    action: totalSupported === 0 ? 'unsupported-only' : 'noop',
    files: [],
    ignoredCount: buckets.unsupported.length,
    unsupportedNames: buckets.unsupported.map((f) => f.name || 'file'),
    mixed: false,
    buckets,
  };
}

/**
 * Classifies an array/FileList of incoming files cleanly by supported type.
 */
export function classifyIncomingFiles(fileList) {
  const arr = Array.from(fileList || []).filter(Boolean);
  const pdfs = [];
  const images = [];
  const office = [];
  const unsupported = [];

  for (const file of arr) {
    const kind = detectIncomingFileCategory(file);
    if (kind === 'pdf') pdfs.push(file);
    else if (kind === 'image') images.push(file);
    else if (kind === 'office') office.push(file);
    else unsupported.push(file);
  }

  return { pdfs, images, office, unsupported };
}

export async function classifyIncomingFilesAsync(fileList) {
  const arr = Array.from(fileList || []).filter(Boolean);
  const pdfs = [];
  const images = [];
  const office = [];
  const unsupported = [];

  for (const file of arr) {
    const kind = await resolveIncomingFileCategory(file);
    if (kind === 'pdf') pdfs.push(file);
    else if (kind === 'image') images.push(file);
    else if (kind === 'office') office.push(file);
    else unsupported.push(file);
  }

  return { pdfs, images, office, unsupported };
}

/**
 * Builds an explicit deterministic routing plan from incoming files.
 * Priority:
 * 1) PDFs -> Focus PDF Reader directly (saved to library)
 * 2) Images -> Image-to-PDF Creator pre-populated in exact order
 * 3) Office / TXT -> Direct Reader (.docx/.pptx) or Office Converter
 * 4) Unsupported -> polite feedback notice only
 */
export function buildIncomingRoutePlan(fileList) {
  return buildRoutePlanFromBuckets(classifyIncomingFiles(fileList));
}

export async function buildIncomingRoutePlanAsync(fileList) {
  return buildRoutePlanFromBuckets(await classifyIncomingFilesAsync(fileList));
}

function guessMimeFromFilename(filename = '') {
  const lower = String(filename).toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.pptx')) {
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

async function readCapacitorIntentUriAny(uri, win = typeof window !== 'undefined' ? window : null) {
  if (!uri || !win) return null;
  try {
    const cap = win.Capacitor;
    const fetchUrl =
      typeof cap?.convertFileSrc === 'function' ? cap.convertFileSrc(uri) : String(uri);
    if (!fetchUrl) return null;
    const res = await fetch(fetchUrl);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0) return null;
    const rawName = decodeURIComponent(String(uri).split('?')[0].split('#')[0].split('/').pop() || '').trim();
    const filename = rawName || extractFilenameFromUri(uri);
    const mime = res.headers?.get?.('content-type') || guessMimeFromFilename(filename);
    return typeof File === 'function'
      ? new File([buf], filename, { type: mime })
      : { name: filename, type: mime, size: buf.byteLength, arrayBuffer: async () => buf };
  } catch {
    return null;
  }
}

/**
 * Installs ALL incoming file listeners (PWA File Handling API, Web Share Target,
 * Capacitor APK Intent Bridge hook + custom event, and `Capacitor.Plugins.App`).
 * Returns a clean teardown function.
 */
export function setupIncomingFileRouter({
  onRouteFiles,
  win = typeof window !== 'undefined' ? window : null,
  cachesImpl = typeof caches !== 'undefined' ? caches : null,
  idbImpl = typeof indexedDB !== 'undefined' ? indexedDB : null,
} = {}) {
  if (!win || typeof onRouteFiles !== 'function') {
    return () => {};
  }

  let disposed = false;
  let capacitorRemoveHandle = null;

  let checkInFlight = null;

  const dispatchIncoming = async (files, source = 'external') => {
    if (disposed) return null;
    const list = Array.from(files || []).filter(Boolean);
    if (list.length === 0) return null;
    const plan = await buildIncomingRoutePlanAsync(list);
    await onRouteFiles(plan, {
      source,
      pathLabel: EXTERNAL_OPENED_PATH,
    });
    return plan;
  };

  const cleanIncomingQueryParams = () => {
    try {
      const url = new URL(win.location.href);
      let changed = false;
      for (const param of ['shared', 'shared-target', 'source']) {
        if (url.searchParams.has(param)) {
          url.searchParams.delete(param);
          changed = true;
        }
      }
      if (url.pathname === '/open-file' || url.pathname === '/share-target') {
        url.pathname = '/';
        changed = true;
      }
      if (changed) {
        win.history?.replaceState?.({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history restrictions
    }
  };

  const checkIncomingSharedFiles = () => {
    if (disposed) return Promise.resolve([]);
    if (checkInFlight) return checkInFlight;

    checkInFlight = (async () => {
      try {
        const shared = await consumeSharedTargetFiles(cachesImpl, idbImpl);
        if (!disposed && shared.length > 0) {
          await dispatchIncoming(shared, 'share-target');
        }
        if (win.location?.search?.includes('shared=1') || win.location?.search?.includes('shared-target')) {
          cleanIncomingQueryParams();
        }
        return shared;
      } finally {
        checkInFlight = null;
      }
    })();

    return checkInFlight;
  };

  // 1) Native Capacitor APK Bridge Hook: `window.__AHMED_PAPER_RECEIVE_FILES__(files)`
  const globalHook = (files, meta = {}) =>
    dispatchIncoming(files, meta?.source || 'capacitor-intent');
  win.__AHMED_PAPER_RECEIVE_FILES__ = globalHook;

  // 2) Custom DOM Event Listener: `ahmed-paper-incoming-files`
  const customEventHandler = (event) => {
    const payload = event?.detail?.files || event?.detail;
    if (payload) {
      dispatchIncoming(Array.isArray(payload) ? payload : [payload], 'capacitor-event');
    }
  };
  win.addEventListener?.('ahmed-paper-incoming-files', customEventHandler);

  // 3) PWA File Handling API (`window.launchQueue.setConsumer`)
  if (win.launchQueue && typeof win.launchQueue.setConsumer === 'function') {
    try {
      win.launchQueue.setConsumer(async (launchParams) => {
        if (disposed || !launchParams?.files?.length) return;
        const loaded = [];
        for (const handle of launchParams.files) {
          try {
            if (typeof handle?.getFile === 'function') {
              const file = await handle.getFile();
              if (file) loaded.push(file);
            } else if (handle) {
              loaded.push(handle);
            }
          } catch {
            // Skip unreadable file handle safely
          }
        }
        cleanIncomingQueryParams();
        await dispatchIncoming(loaded, 'launch-queue');
      });
    } catch {
      // Ignore unsupported launchQueue errors
    }
  }

  // 4) Web Share Target Cache / IndexedDB Handoff on mount + foreground resume + ?shared=1
  checkIncomingSharedFiles();

  const onVisibilityChange = () => {
    const doc = win.document || (typeof document !== 'undefined' ? document : null);
    if (!doc || doc.visibilityState === 'visible') {
      checkIncomingSharedFiles();
    }
  };
  const onFocusOrPageShow = () => {
    checkIncomingSharedFiles();
  };
  const docTarget = win.document || (typeof document !== 'undefined' ? document : null);
  docTarget?.addEventListener?.('visibilitychange', onVisibilityChange);
  win.addEventListener?.('focus', onFocusOrPageShow);
  win.addEventListener?.('pageshow', onFocusOrPageShow);

  // 5) Feature-detected Capacitor Plugins App (`appUrlOpen` / `getLaunchUrl`)
  const capApp = win.Capacitor?.Plugins?.App;
  if (capApp) {
    const handleCapUrl = async (payload) => {
      const url = typeof payload === 'string' ? payload : payload?.url;
      if (!url) return;
      const lower = String(url).toLowerCase();
      if (
        lower.startsWith('content://') ||
        lower.startsWith('file://') ||
        PDF_EXT_RE.test(lower) ||
        IMAGE_EXT_RE.test(lower) ||
        OFFICE_EXT_RE.test(lower)
      ) {
        const file = await readCapacitorIntentUriAny(url, win);
        if (file) await dispatchIncoming([file], 'capacitor-url');
      }
    };

    if (typeof capApp.addListener === 'function') {
      try {
        Promise.resolve(capApp.addListener('appUrlOpen', handleCapUrl))
          .then((handle) => {
            if (disposed) handle?.remove?.();
            else capacitorRemoveHandle = handle;
          })
          .catch(() => {});
      } catch {
        // ignore non-native stub
      }
    }

    if (typeof capApp.getLaunchUrl === 'function') {
      Promise.resolve(capApp.getLaunchUrl())
        .then((res) => handleCapUrl(res))
        .catch(() => {});
    }
  }

  const cleanup = () => {
    disposed = true;
    win.removeEventListener?.('ahmed-paper-incoming-files', customEventHandler);
    docTarget?.removeEventListener?.('visibilitychange', onVisibilityChange);
    win.removeEventListener?.('focus', onFocusOrPageShow);
    win.removeEventListener?.('pageshow', onFocusOrPageShow);
    if (win.__AHMED_PAPER_RECEIVE_FILES__ === globalHook) {
      delete win.__AHMED_PAPER_RECEIVE_FILES__;
    }
    try {
      capacitorRemoveHandle?.remove?.();
    } catch {
      // ignore
    }
  };
  cleanup.checkIncomingSharedFiles = checkIncomingSharedFiles;
  return cleanup;
}
