/**
 * Ahmed's Paper v4.0 — 25-Page In-Memory LRU Cache + Prioritized Visible Render Queue
 *
 * - Keeps the last 25 rendered full-resolution pages alive in memory (native WebP URLs on
 *   Android APK or blob ObjectURL snapshots on Web/iOS) so back-and-forth scrolling renders in 0ms.
 * - Keeps up to 160 lightweight 220px instant previews alive so rapid scrollbar scrubbing across
 *   long multi-hundred-page books never exposes blank dark gray boxes.
 * - Prioritizes `currentPage` first, then `±1`, `±2`, `±3`, cancelling stale off-screen queued
 *   tasks immediately when the user scrubs rapidly to a distant page.
 */

export const DEFAULT_PDF_LRU_CAPACITY = 30;
export const DEFAULT_PREVIEW_LRU_CAPACITY = 160;

export function createPdfPageLruCache({
  maxFullPages = DEFAULT_PDF_LRU_CAPACITY,
  maxPreviews = DEFAULT_PREVIEW_LRU_CAPACITY,
} = {}) {
  const fullMap = new Map(); // key -> { url, width, isObjectUrl, updatedAt }
  const previewMap = new Map(); // key -> { url, isObjectUrl, updatedAt }

  const revokeEntry = (entry) => {
    if (entry?.isObjectUrl && typeof entry.url === 'string' && entry.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(entry.url);
      } catch {
        // ignore
      }
    }
  };

  const getFull = (key) => {
    if (!fullMap.has(key)) return null;
    const val = fullMap.get(key);
    // Promote to most-recently-used
    fullMap.delete(key);
    fullMap.set(key, val);
    return val;
  };

  const setFull = (key, entry) => {
    if (!key || !entry?.url) return;
    const prev = fullMap.get(key);
    if (prev) {
      if (prev.url !== entry.url) revokeEntry(prev);
      fullMap.delete(key);
    }
    fullMap.set(key, {
      url: entry.url,
      width: Number(entry.width) || 0,
      isObjectUrl: Boolean(entry.isObjectUrl),
      updatedAt: Date.now(),
    });
    while (fullMap.size > maxFullPages) {
      const oldestKey = fullMap.keys().next().value;
      const oldestVal = fullMap.get(oldestKey);
      fullMap.delete(oldestKey);
      revokeEntry(oldestVal);
    }
  };

  const getPreview = (key) => {
    if (!previewMap.has(key)) return null;
    const val = previewMap.get(key);
    previewMap.delete(key);
    previewMap.set(key, val);
    return val;
  };

  const setPreview = (key, entry) => {
    if (!key || !entry?.url) return;
    const prev = previewMap.get(key);
    if (prev) {
      if (prev.url !== entry.url) revokeEntry(prev);
      previewMap.delete(key);
    }
    previewMap.set(key, {
      url: entry.url,
      isObjectUrl: Boolean(entry.isObjectUrl),
      updatedAt: Date.now(),
    });
    while (previewMap.size > maxPreviews) {
      const oldestKey = previewMap.keys().next().value;
      const oldestVal = previewMap.get(oldestKey);
      previewMap.delete(oldestKey);
      revokeEntry(oldestVal);
    }
  };

  const clearDoc = (docPrefix) => {
    if (!docPrefix) return;
    for (const [k, v] of Array.from(fullMap.entries())) {
      if (k.startsWith(docPrefix)) {
        fullMap.delete(k);
        revokeEntry(v);
      }
    }
    for (const [k, v] of Array.from(previewMap.entries())) {
      if (k.startsWith(docPrefix)) {
        previewMap.delete(k);
        revokeEntry(v);
      }
    }
  };

  const clearAll = () => {
    for (const v of fullMap.values()) revokeEntry(v);
    for (const v of previewMap.values()) revokeEntry(v);
    fullMap.clear();
    previewMap.clear();
  };

  return {
    getFull,
    setFull,
    getPreview,
    setPreview,
    clearDoc,
    clearAll,
    get size() {
      return fullMap.size;
    },
    get previewSize() {
      return previewMap.size;
    },
  };
}

/**
 * Prioritized PDF render queue:
 * Always dispatches `currentPage` first, then `±1`, `±2`, `±3`.
 * Immediately cancels stale queued tasks farther than `maxKeepDistance` pages from anchorPage
 * when the user scrubs rapidly across long PDFs.
 */
export function createPrioritizedPdfRenderQueue({
  maxConcurrency = 2,
  maxKeepDistance = 5,
} = {}) {
  let anchorPage = 1;
  let activeCount = 0;
  const pending = []; // { key, pageNumber, tierWeight, run, resolve, reject, cancelled }
  const inflightByKey = new Map(); // key -> Promise

  const computePriority = (task) => {
    const dist = Math.abs((Number(task.pageNumber) || 1) - anchorPage);
    // distance is primary key (0 = currentPage, 1 = ±1, 2 = ±2, 3 = ±3);
    // within same distance, instant preview (tierWeight 0) runs before base (1) and hiRes (2)
    return dist * 10 + (task.tierWeight || 0);
  };

  const pump = () => {
    while (activeCount < maxConcurrency && pending.length > 0) {
      pending.sort((a, b) => computePriority(a) - computePriority(b));
      const task = pending.shift();
      if (!task || task.cancelled) continue;
      activeCount += 1;
      Promise.resolve()
        .then(() => task.run())
        .then(
          (res) => {
            task.resolve(res);
          },
          (err) => {
            task.reject(err);
          }
        )
        .finally(() => {
          inflightByKey.delete(task.key);
          activeCount = Math.max(0, activeCount - 1);
          pump();
        });
    }
  };

  const setAnchorPage = (nextAnchorPage) => {
    const clean = Math.max(1, Math.floor(Number(nextAnchorPage) || 1));
    if (clean === anchorPage) return;
    anchorPage = clean;

    // Immediately cancel stale off-screen queued tasks so rapid scrubbing renders destination in < 50ms
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      const task = pending[i];
      const dist = Math.abs((Number(task.pageNumber) || 1) - anchorPage);
      if (dist > maxKeepDistance) {
        task.cancelled = true;
        pending.splice(i, 1);
        inflightByKey.delete(task.key);
        task.resolve(null);
      }
    }
  };

  const enqueue = ({ key, pageNumber, tier = 'base', run }) => {
    if (!key || typeof run !== 'function') return Promise.resolve(null);
    if (inflightByKey.has(key)) return inflightByKey.get(key);

    const tierWeight = tier === 'preview' ? 0 : tier === 'base' ? 1 : 2;
    const promise = new Promise((resolve, reject) => {
      pending.push({
        key,
        pageNumber: Math.max(1, Number(pageNumber) || 1),
        tierWeight,
        run,
        resolve,
        reject,
        cancelled: false,
      });
      pump();
    });
    inflightByKey.set(key, promise);
    return promise;
  };

  const cancelAll = () => {
    while (pending.length > 0) {
      const task = pending.pop();
      if (task) {
        task.cancelled = true;
        inflightByKey.delete(task.key);
        task.resolve(null);
      }
    }
  };

  return {
    setAnchorPage,
    enqueue,
    cancelAll,
    get pendingCount() {
      return pending.length;
    },
  };
}
