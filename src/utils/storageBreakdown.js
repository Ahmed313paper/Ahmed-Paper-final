/**
 * Ahmed's Paper V3.0 (Part 3B) — Local Storage Breakdown & Smart Temp Cache Manager
 *
 * Computes accurate per-category local storage usage (Vault PDFs, Imported Fonts,
 * Cached OCR Language Packs, Temporary Cache) and provides safe 1-tap temp-cache
 * purging that NEVER deletes Vault PDFs, annotations, signatures, stamps, or fonts.
 */

const EMERGENCY_DRAFT_PREFIX = 'ap_v3_emergency_draft_';
const SHARE_CACHE_NAME = 'ahmeds-paper-share-target-v1';
const ACTIVE_SW_CACHE_PREFIX = 'ahmeds-paper-v3.1.0';
const OCR_CACHE_NAME_RE = /tess|tesseract|ocr|traineddata/i;

function estimateStringBytes(str) {
  if (!str) return 0;
  return String(str).length * 2;
}

async function estimateCacheStorageBytes(cachesImpl) {
  let ocrCacheBytes = 0;
  let tempSwCacheBytes = 0;

  if (!cachesImpl || typeof cachesImpl.keys !== 'function') {
    return { ocrCacheBytes, tempSwCacheBytes };
  }

  try {
    const names = await cachesImpl.keys();
    for (const name of names) {
      const isOcrCache = OCR_CACHE_NAME_RE.test(name);
      const isTempCache =
        name === SHARE_CACHE_NAME ||
        (name.startsWith('ahmeds-paper-v') && !name.startsWith(ACTIVE_SW_CACHE_PREFIX));
      if (!isOcrCache && !isTempCache) continue;

      try {
        const cache = await cachesImpl.open(name);
        const requests = await cache.keys();
        for (const req of requests) {
          const res = await cache.match(req);
          if (!res) continue;
          const cl = Number(res.headers?.get?.('content-length'));
          let bytes = Number.isFinite(cl) && cl > 0 ? cl : 0;
          if (!bytes && typeof res.clone === 'function') {
            try {
              const blob = await res.clone().blob();
              bytes = blob.size || 0;
            } catch {
              bytes = 0;
            }
          }
          if (isOcrCache) ocrCacheBytes += bytes;
          else tempSwCacheBytes += bytes;
        }
      } catch {
        // Ignore individual cache read failure
      }
    }
  } catch {
    // Cache Storage unavailable
  }

  return { ocrCacheBytes, tempSwCacheBytes };
}

function estimateEmergencyDraftsBytes(storageImpl) {
  if (!storageImpl || typeof storageImpl.length !== 'number') return 0;
  let bytes = 0;
  try {
    for (let i = 0; i < storageImpl.length; i += 1) {
      const key = storageImpl.key(i);
      if (key && key.startsWith(EMERGENCY_DRAFT_PREFIX)) {
        bytes += estimateStringBytes(key) + estimateStringBytes(storageImpl.getItem(key));
      }
    }
  } catch {
    // Ignore storage inspection restrictions
  }
  return bytes;
}

/**
 * Returns a transparent 4-category breakdown of local device storage:
 * - vaultPdfsBytes: User's IndexedDB Vault PDFs
 * - customFontsBytes: User's Imported Custom Fonts
 * - ocrCacheBytes: Cached Tesseract OCR Language Packs (if downloaded)
 * - tempCacheBytes: Orphaned drafts, thumbnail caches & expired temp caches
 */
export async function computeStorageBreakdown({
  vaultFiles = [],
  customFonts = [],
  navigatorStorage = typeof navigator !== 'undefined' ? navigator.storage : null,
  cachesImpl = typeof caches !== 'undefined' ? caches : null,
  localStorageImpl = typeof window !== 'undefined' ? window.localStorage : null,
} = {}) {
  // Count every single-copy vault document strictly once by unique id
  const uniqueFiles = [];
  const seenIds = new Set();
  for (const item of Array.isArray(vaultFiles) ? vaultFiles : []) {
    if (!item) continue;
    const key = item.id ? String(item.id) : null;
    if (key && seenIds.has(key)) continue;
    if (key) seenIds.add(key);
    uniqueFiles.push(item);
  }

  const vaultPdfsBytes = uniqueFiles.reduce(
    (sum, item) => sum + (Number(item?.size) || 0),
    0
  );

  const thumbnailCacheBytes = uniqueFiles.reduce(
    (sum, item) => sum + estimateStringBytes(item?.thumbnailDataUrl),
    0
  );

  const customFontsBytes = (Array.isArray(customFonts) ? customFonts : []).reduce(
    (sum, font) => sum + (Number(font?.size) || 0),
    0
  );

  const { ocrCacheBytes, tempSwCacheBytes } = await estimateCacheStorageBytes(cachesImpl);
  const emergencyDraftsBytes = estimateEmergencyDraftsBytes(localStorageImpl);

  let estimatedUsageBytes = 0;
  let estimatedQuotaBytes = 0;
  if (navigatorStorage && typeof navigatorStorage.estimate === 'function') {
    try {
      const est = await navigatorStorage.estimate();
      estimatedUsageBytes = Number(est?.usage) || 0;
      estimatedQuotaBytes = Number(est?.quota) || 0;
    } catch {
      // Ignore estimate restrictions
    }
  }

  const tempCacheBytes = tempSwCacheBytes + emergencyDraftsBytes + thumbnailCacheBytes;
  const accountedTotal = vaultPdfsBytes + customFontsBytes + ocrCacheBytes + tempCacheBytes;

  return {
    vaultPdfsBytes,
    customFontsBytes,
    ocrCacheBytes,
    tempCacheBytes,
    emergencyDraftsBytes,
    accountedTotal,
    totalBytes: accountedTotal,
    estimatedUsageBytes: Math.max(estimatedUsageBytes, accountedTotal),
    estimatedQuotaBytes,
  };
}

/**
 * Safely clears ONLY temporary caches (expired/orphaned emergency drafts, share-target handoff cache,
 * and stale pre-3.0 service worker caches).
 * GUARANTEED NEVER to delete Vault PDFs, annotations, signatures, stamps, or imported fonts.
 */
export async function clearTemporaryCache({
  activeDocIds = [],
  localStorageImpl = typeof window !== 'undefined' ? window.localStorage : null,
  cachesImpl = typeof caches !== 'undefined' ? caches : null,
} = {}) {
  const activeSet = new Set(Array.isArray(activeDocIds) ? activeDocIds : []);
  let clearedDrafts = 0;
  let clearedCaches = 0;
  let freedBytesEstimate = 0;

  // 1) Purge orphaned or stale emergency drafts (keep drafts for currently open tabs)
  if (localStorageImpl && typeof localStorageImpl.length === 'number') {
    const keysToDelete = [];
    try {
      for (let i = 0; i < localStorageImpl.length; i += 1) {
        const key = localStorageImpl.key(i);
        if (!key || !key.startsWith(EMERGENCY_DRAFT_PREFIX)) continue;
        const docId = key.slice(EMERGENCY_DRAFT_PREFIX.length);
        if (!activeSet.has(docId)) {
          keysToDelete.push(key);
        }
      }
      for (const key of keysToDelete) {
        freedBytesEstimate += estimateStringBytes(localStorageImpl.getItem(key));
        localStorageImpl.removeItem(key);
        clearedDrafts += 1;
      }
    } catch {
      // Ignore storage restrictions
    }
  }

  // 2) Purge Share Target temp handoff cache & stale old SW caches (keep active v3.0.0 shell & OCR packs intact)
  if (cachesImpl && typeof cachesImpl.keys === 'function') {
    try {
      const names = await cachesImpl.keys();
      for (const name of names) {
        const isStaleTemp =
          name === SHARE_CACHE_NAME ||
          (name.startsWith('ahmeds-paper-v') && !name.startsWith(ACTIVE_SW_CACHE_PREFIX));
        if (isStaleTemp) {
          await cachesImpl.delete(name);
          clearedCaches += 1;
        }
      }
    } catch {
      // Ignore Cache API errors
    }
  }

  return {
    clearedDrafts,
    clearedCaches,
    freedBytesEstimate,
  };
}
