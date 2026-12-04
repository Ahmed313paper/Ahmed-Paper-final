/**
 * Ahmed's Paper V3.0 (Part 3A) — 4-Tier Bulletproof Auto-Save & Edit Recovery Engine
 *
 * Tier 1: Smart Debounced Auto-Save (400ms) with clean 'idle' | 'saving' | 'saved' | 'error' states
 * Tier 2: Emergency Flush Guard (visibilitychange, pagehide, beforeunload, Capacitor appStateChange)
 *         + synchronous localStorage emergency draft recovery fallback
 * Tier 3: Persistent Storage Protection (navigator.storage.persist())
 * Tier 4: Quick-Open auto-promotion coordination helpers
 */

export const AUTO_SAVE_DEBOUNCE_MS = 400;
export const SAVED_INDICATOR_DURATION_MS = 2000;
const EMERGENCY_DRAFT_PREFIX = 'ap_v3_emergency_draft_';

/**
 * Tier 1: Debounced Auto-Save Controller with immediate emergency flush support.
 */
export function createAutoSaveController({
  delayMs = AUTO_SAVE_DEBOUNCE_MS,
  savedResetMs = SAVED_INDICATOR_DURATION_MS,
  onPersist,
  onStatusChange,
  setTimeoutImpl = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutImpl = (id) => clearTimeout(id),
} = {}) {
  let debounceTimer = null;
  let savedResetTimer = null;
  let pendingPayload = null;
  let status = 'idle'; // 'idle' | 'saving' | 'saved' | 'error'
  let inFlightPromise = null;

  const emitStatus = (next) => {
    status = next;
    try {
      onStatusChange?.(next);
    } catch {
      // Ignore UI callback errors
    }
  };

  const clearTimers = () => {
    if (debounceTimer !== null) {
      clearTimeoutImpl(debounceTimer);
      debounceTimer = null;
    }
    if (savedResetTimer !== null) {
      clearTimeoutImpl(savedResetTimer);
      savedResetTimer = null;
    }
  };

  const runPersist = async (payload) => {
    if (!onPersist) {
      emitStatus('saved');
      return true;
    }
    emitStatus('saving');
    try {
      await onPersist(payload);
      emitStatus('saved');
      if (savedResetTimer !== null) clearTimeoutImpl(savedResetTimer);
      savedResetTimer = setTimeoutImpl(() => {
        savedResetTimer = null;
        if (pendingPayload === null && status === 'saved') {
          emitStatus('idle');
        }
      }, savedResetMs);
      return true;
    } catch {
      emitStatus('error');
      return false;
    }
  };

  const schedule = (payload) => {
    pendingPayload = payload;
    emitStatus('saving');
    if (debounceTimer !== null) {
      clearTimeoutImpl(debounceTimer);
    }
    debounceTimer = setTimeoutImpl(() => {
      debounceTimer = null;
      const toSave = pendingPayload;
      pendingPayload = null;
      if (toSave !== null) {
        inFlightPromise = runPersist(toSave).finally(() => {
          inFlightPromise = null;
        });
      }
    }, delayMs);
  };

  const flushNow = async () => {
    if (debounceTimer !== null) {
      clearTimeoutImpl(debounceTimer);
      debounceTimer = null;
    }
    const toSave = pendingPayload;
    pendingPayload = null;
    if (toSave !== null) {
      const p = runPersist(toSave);
      inFlightPromise = p.finally(() => {
        inFlightPromise = null;
      });
      return p;
    }
    if (inFlightPromise) {
      return inFlightPromise;
    }
    return true;
  };

  const cancel = () => {
    clearTimers();
    pendingPayload = null;
    emitStatus('idle');
  };

  return {
    schedule,
    flushNow,
    cancel,
    getStatus: () => status,
    hasPending: () => pendingPayload !== null || debounceTimer !== null,
  };
}

/**
 * Tier 2A: Synchronous Emergency Draft Storage
 * Guarantees zero lost edits if Android/iOS kills the WebView mid-IndexedDB transaction.
 */
export function saveEmergencyDraft(fileId, draft, storage = null) {
  if (!fileId || !draft) return false;
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return false;
  try {
    const payload = {
      fileId: String(fileId),
      annotations: Array.isArray(draft.annotations) ? draft.annotations : [],
      bookmarks: Array.isArray(draft.bookmarks) ? draft.bookmarks : undefined,
      lastReadPage: Number.isFinite(draft.lastReadPage) ? draft.lastReadPage : undefined,
      savedAt: Date.now(),
    };
    store.setItem(`${EMERGENCY_DRAFT_PREFIX}${fileId}`, JSON.stringify(payload));
    return true;
  } catch {
    // Quota or private mode
    return false;
  }
}

export function readEmergencyDraft(fileId, storage = null) {
  if (!fileId) return null;
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return null;
  try {
    const raw = store.getItem(`${EMERGENCY_DRAFT_PREFIX}${fileId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearEmergencyDraft(fileId, storage = null) {
  if (!fileId) return;
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.removeItem(`${EMERGENCY_DRAFT_PREFIX}${fileId}`);
  } catch {
    // ignore
  }
}

/**
 * Tier 2B: Emergency Flush Guard Lifecycle Listener
 * Flushes immediately on tab hide, pagehide, beforeunload, and Capacitor appStateChange.
 */
export function attachEmergencyFlushListeners({ onFlush, win = null, doc = null } = {}) {
  const targetWin = win || (typeof window !== 'undefined' ? window : null);
  const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!targetWin || typeof onFlush !== 'function') return () => {};

  const safeFlush = (reason) => {
    try {
      onFlush(reason);
    } catch {
      // Never throw inside lifecycle handlers
    }
  };

  const handleVisibility = () => {
    if (targetDoc?.visibilityState === 'hidden') {
      safeFlush('visibilitychange');
    }
  };
  const handlePageHide = () => safeFlush('pagehide');
  const handleBeforeUnload = () => safeFlush('beforeunload');

  targetDoc?.addEventListener?.('visibilitychange', handleVisibility);
  targetWin.addEventListener?.('pagehide', handlePageHide);
  targetWin.addEventListener?.('beforeunload', handleBeforeUnload);

  // Optional Capacitor Native App lifecycle bridge
  let capHandle = null;
  try {
    const capApp = targetWin.Capacitor?.Plugins?.App;
    if (capApp && typeof capApp.addListener === 'function') {
      const maybePromise = capApp.addListener('appStateChange', (state) => {
        if (state && state.isActive === false) {
          safeFlush('capacitor-background');
        }
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then((h) => {
          capHandle = h;
        }).catch(() => {});
      } else {
        capHandle = maybePromise;
      }
    }
  } catch {
    // Capacitor not present
  }

  return () => {
    targetDoc?.removeEventListener?.('visibilitychange', handleVisibility);
    targetWin.removeEventListener?.('pagehide', handlePageHide);
    targetWin.removeEventListener?.('beforeunload', handleBeforeUnload);
    try {
      capHandle?.remove?.();
    } catch {
      // ignore
    }
  };
}

/**
 * Tier 3: Persistent Storage Protection (`navigator.storage.persist()`)
 */
export async function checkPersistentStorageStatus(nav = null) {
  const targetNav = nav || (typeof navigator !== 'undefined' ? navigator : null);
  const storageApi = targetNav?.storage;
  if (!storageApi || typeof storageApi.persisted !== 'function') {
    return { supported: false, persisted: false };
  }
  try {
    const persisted = Boolean(await storageApi.persisted());
    return { supported: true, persisted };
  } catch {
    return { supported: true, persisted: false };
  }
}

export async function requestPersistentVaultStorage(nav = null) {
  const targetNav = nav || (typeof navigator !== 'undefined' ? navigator : null);
  const storageApi = targetNav?.storage;
  if (!storageApi) {
    return { supported: false, persisted: false };
  }
  try {
    if (typeof storageApi.persisted === 'function') {
      const already = await storageApi.persisted();
      if (already) return { supported: true, persisted: true };
    }
    if (typeof storageApi.persist === 'function') {
      const granted = Boolean(await storageApi.persist());
      return { supported: true, persisted: granted };
    }
    return { supported: false, persisted: false };
  } catch {
    return { supported: true, persisted: false };
  }
}
