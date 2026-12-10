/**
 * Ahmed's Paper V2.8 — System "Open With", Web Share Target & Capacitor External File Bridge
 * Supports:
 * 1) File Handling API (`window.launchQueue` / `launchParams.files`)
 * 2) Web Share Target handoff via Service Worker Cache Storage (`POST /share-target`)
 * 3) Safely feature-detected Capacitor listener bridge (`appUrlOpen` / Android file intent URI)
 * Also provides Offline Readiness detection for Account -> Local Storage.
 */

export const EXTERNAL_OPENED_PATH = '/External/Opened';
export const INCOMING_SHARE_CACHE = 'ahmed-paper-shared-incoming';
export const SHARE_TARGET_CACHE = 'ahmeds-paper-share-target-v1';
export const SHARE_IDB_NAME = 'ahmed_paper_share_queue';
export const LEGACY_SHARE_IDB_NAME = 'ahmeds_paper_share_queue';
export const SHARE_IDB_STORE = 'shared-files';
const SHARE_MANIFEST_KEY = '/__shared_pdf__/manifest.json';

function hasPdfMagicHeader(bytes) {
  if (!bytes || bytes.length < 5) return false;
  const limit = Math.min(bytes.length - 4, 1024);
  for (let i = 0; i <= limit; i += 1) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x50 &&
      bytes[i + 2] === 0x44 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 4] === 0x2d
    ) {
      return true;
    }
  }
  return false;
}

function buildNormalizedIncomingFile(buf, rawName, rawMime) {
  const byteArr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const looksLikePdf = hasPdfMagicHeader(byteArr);
  let filename = String(rawName || '').trim() || (looksLikePdf ? 'shared_document.pdf' : 'shared_file');
  let mime = String(rawMime || '').trim() || 'application/octet-stream';

  if (looksLikePdf && (mime === 'application/octet-stream' || !mime)) {
    mime = 'application/pdf';
  }
  if (looksLikePdf && !/\.pdf$/i.test(filename)) {
    filename = `${filename}.pdf`;
  }

  return typeof File === 'function'
    ? new File([byteArr], filename, { type: mime })
    : {
        name: filename,
        type: mime,
        size: byteArr.byteLength,
        arrayBuffer: async () => byteArr.slice().buffer,
      };
}

export function isPdfFileLike(file) {
  if (!file) return false;
  const name = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  return type === 'application/pdf' || name.endsWith('.pdf');
}

export function extractFilenameFromUri(uri, fallback = 'external_document.pdf') {
  try {
    const clean = String(uri || '').split('?')[0].split('#')[0];
    const parts = clean.split('/');
    const raw = decodeURIComponent(parts[parts.length - 1] || '').trim();
    if (!raw) return fallback;
    if (/\.(pdf|docx|pptx|jpe?g|png|webp)$/i.test(raw)) return raw;
    return `${raw}.pdf`;
  } catch {
    return fallback;
  }
}

/**
 * Reads and immediately clears all incoming shared files stored by `public/sw.js`
 * inside the dedicated `ahmed-paper-shared-incoming` Cache Storage bucket.
 */
export async function consumeIncomingShareCache(
  cachesImpl = typeof caches !== 'undefined' ? caches : null
) {
  if (!cachesImpl) return [];
  try {
    const shareCache = await cachesImpl.open(INCOMING_SHARE_CACHE);
    if (!shareCache || typeof shareCache.keys !== 'function') return [];
    const requests = await shareCache.keys();
    if (!Array.isArray(requests) || requests.length === 0) return [];

    const files = [];
    for (const req of requests) {
      try {
        const res = await shareCache.match(req);
        if (!res) continue;
        const buf = await res.arrayBuffer();
        const encodedName = res.headers?.get?.('X-File-Name') || '';
        let decodedName = '';
        if (encodedName) {
          try {
            decodedName = decodeURIComponent(encodedName);
          } catch {
            decodedName = encodedName;
          }
        }
        const mime = res.headers?.get?.('Content-Type') || 'application/octet-stream';
        if (buf && buf.byteLength > 0) {
          files.push(buildNormalizedIncomingFile(buf, decodedName, mime));
        }
      } finally {
        await shareCache.delete(req).catch(() => {});
      }
    }
    return files;
  } catch {
    return [];
  }
}

/**
 * Reads and clears any shared files (PDF, DOCX, PPTX, images) queued in IndexedDB
 * (`ahmed_paper_share_queue` / `shared-files`).
 */
export async function consumeSharedFilesFromIdb(
  idbImpl = typeof indexedDB !== 'undefined' ? indexedDB : null,
  dbName = SHARE_IDB_NAME
) {
  if (!idbImpl) return [];
  try {
    const db = await new Promise((resolve, reject) => {
      const req = idbImpl.open(dbName, 1);
      req.onupgradeneeded = (event) => {
        const d = event.target.result;
        if (!d.objectStoreNames.contains(SHARE_IDB_STORE)) {
          d.createObjectStore(SHARE_IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    const records = await new Promise((resolve) => {
      try {
        const tx = db.transaction(SHARE_IDB_STORE, 'readonly');
        const store = tx.objectStore(SHARE_IDB_STORE);
        const getReq = store.getAll();
        getReq.onsuccess = () => resolve(Array.isArray(getReq.result) ? getReq.result : []);
        getReq.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    if (records.length > 0) {
      await new Promise((resolve) => {
        try {
          const tx = db.transaction(SHARE_IDB_STORE, 'readwrite');
          tx.objectStore(SHARE_IDB_STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
        } catch {
          resolve();
        }
      });
    }

    try {
      db.close();
    } catch {
      // ignore
    }

    return records
      .slice()
      .sort((a, b) => Number(a?.timestamp || 0) - Number(b?.timestamp || 0))
      .map((rec) => {
        const rawBuf = rec?.arrayBuffer || rec?.buffer;
        if (!rawBuf || rawBuf.byteLength === 0) return null;
        return buildNormalizedIncomingFile(rawBuf, rec.name, rec.type);
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Reads any files queued by `public/sw.js` during a Web Share Target POST (`POST /share-target`),
 * checking IndexedDB (`ahmed_paper_share_queue`) first, then legacy IDB / Cache Storage fallbacks,
 * immediately deleting consumed entries from the temporary queues.
 */
export async function consumeSharedTargetFiles(
  cachesImpl = typeof caches !== 'undefined' ? caches : null,
  idbImpl = typeof indexedDB !== 'undefined' ? indexedDB : null
) {
  const idbFiles = await consumeSharedFilesFromIdb(idbImpl, SHARE_IDB_NAME);
  if (idbFiles.length > 0) {
    return idbFiles;
  }

  const legacyIdbFiles = await consumeSharedFilesFromIdb(idbImpl, LEGACY_SHARE_IDB_NAME);
  if (legacyIdbFiles.length > 0) {
    return legacyIdbFiles;
  }

  const incomingCacheFiles = await consumeIncomingShareCache(cachesImpl);
  if (incomingCacheFiles.length > 0) {
    return incomingCacheFiles;
  }

  if (!cachesImpl) return [];
  try {
    const shareCache = await cachesImpl.open(SHARE_TARGET_CACHE);
    const manifestRes = await shareCache.match(SHARE_MANIFEST_KEY);
    if (!manifestRes) return [];

    const manifest = await manifestRes.json().catch(() => []);
    const files = [];

    if (Array.isArray(manifest)) {
      for (const entry of manifest) {
        if (!entry?.key) continue;
        const itemRes = await shareCache.match(entry.key);
        if (!itemRes) continue;
        const buf = await itemRes.arrayBuffer();
        if (buf.byteLength > 0) {
          const filename = entry.name || 'shared.pdf';
          const fileObj =
            typeof File === 'function'
              ? new File([buf], filename, { type: 'application/pdf' })
              : { name: filename, type: 'application/pdf', arrayBuffer: async () => buf };
          files.push(fileObj);
        }
        await shareCache.delete(entry.key).catch(() => {});
      }
    }

    await shareCache.delete(SHARE_MANIFEST_KEY).catch(() => {});
    return files;
  } catch {
    return [];
  }
}

/**
 * Safely converts a Capacitor / Android intent URI (content:// or file://) into a File object.
 */
async function readCapacitorIntentUri(uri, win = typeof window !== 'undefined' ? window : null) {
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
    const filename = extractFilenameFromUri(uri);
    return typeof File === 'function'
      ? new File([buf], filename, { type: 'application/pdf' })
      : { name: filename, type: 'application/pdf', arrayBuffer: async () => buf };
  } catch {
    return null;
  }
}

/**
 * Wires all external PDF open/share listeners on app startup.
 * Returns a cleanup function.
 */
export function setupExternalPdfLaunchListeners({
  onExternalPdfFiles,
  win = typeof window !== 'undefined' ? window : null,
  cachesImpl = typeof caches !== 'undefined' ? caches : null,
} = {}) {
  if (!win || typeof onExternalPdfFiles !== 'function') {
    return () => {};
  }

  let disposed = false;
  let capacitorRemoveHandle = null;

  const deliverFiles = async (files) => {
    if (disposed || !Array.isArray(files) || files.length === 0) return;
    const pdfs = files.filter(isPdfFileLike);
    if (pdfs.length === 0) return;
    await onExternalPdfFiles(pdfs, {
      pathLabel: EXTERNAL_OPENED_PATH,
      sourceType: 'external',
      openFirstInReader: true,
    });
  };

  // 1) Web File Handling API ("Open With" from OS file manager / desktop / Android TWA)
  if (win.launchQueue && typeof win.launchQueue.setConsumer === 'function') {
    try {
      win.launchQueue.setConsumer(async (launchParams) => {
        if (disposed || !launchParams?.files?.length) return;
        const loaded = [];
        for (const handle of launchParams.files) {
          try {
            if (typeof handle?.getFile === 'function') {
              const file = await handle.getFile();
              if (isPdfFileLike(file)) loaded.push(file);
            } else if (isPdfFileLike(handle)) {
              loaded.push(handle);
            }
          } catch {
            // Skip unreadable handle safely
          }
        }
        await deliverFiles(loaded);
      });
    } catch {
      // Ignore unsupported launchQueue errors
    }
  }

  // 2) Web Share Target handoff from Service Worker Cache Storage
  const checkShareTarget = async () => {
    const shared = await consumeSharedTargetFiles(cachesImpl);
    if (shared.length > 0) {
      await deliverFiles(shared);
      // Clean ?shared-target=1 query param without reloading
      try {
        const url = new URL(win.location.href);
        if (url.searchParams.has('shared-target')) {
          url.searchParams.delete('shared-target');
          win.history?.replaceState?.({}, '', url.pathname + url.search + url.hash);
        }
      } catch {
        // Ignore history restriction
      }
    }
  };
  checkShareTarget();

  // 3) Safely feature-detected Capacitor App bridge (`appUrlOpen` / `getLaunchUrl`)
  const capApp = win.Capacitor?.Plugins?.App;
  if (capApp) {
    const handleCapUrl = async (payload) => {
      const url = typeof payload === 'string' ? payload : payload?.url;
      if (!url) return;
      const lower = String(url).toLowerCase();
      if (
        lower.startsWith('content://') ||
        lower.startsWith('file://') ||
        lower.endsWith('.pdf')
      ) {
        const file = await readCapacitorIntentUri(url, win);
        if (file) await deliverFiles([file]);
      }
    };

    if (typeof capApp.addListener === 'function') {
      try {
        const maybePromise = capApp.addListener('appUrlOpen', handleCapUrl);
        Promise.resolve(maybePromise)
          .then((handle) => {
            if (disposed) handle?.remove?.();
            else capacitorRemoveHandle = handle;
          })
          .catch(() => {});
      } catch {
        // Ignore non-native Capacitor stub errors
      }
    }

    if (typeof capApp.getLaunchUrl === 'function') {
      Promise.resolve(capApp.getLaunchUrl())
        .then((res) => handleCapUrl(res))
        .catch(() => {});
    }
  }

  return () => {
    disposed = true;
    try {
      capacitorRemoveHandle?.remove?.();
    } catch {
      // ignore
    }
  };
}

/**
 * Checks local offline vault & service worker readiness for Account -> Local Storage badge.
 */
export async function detectOfflineReadiness() {
  const hasVault = typeof indexedDB !== 'undefined' && indexedDB !== null;
  const hasCacheStorage = typeof caches !== 'undefined' && caches !== null;
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  let hasServiceWorker = false;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      hasServiceWorker = Boolean(navigator.serviceWorker.controller || reg?.active);
    } catch {
      hasServiceWorker = false;
    }
  }

  return {
    isOfflineReady: hasVault && (hasServiceWorker || hasCacheStorage),
    hasVault,
    hasServiceWorker,
    hasCacheStorage,
    isOnline,
  };
}
