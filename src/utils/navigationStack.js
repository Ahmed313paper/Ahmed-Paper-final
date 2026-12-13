/**
 * Ahmed's Paper V2.9 — Pure Navigation Back-Stack Resolver & Native Edge-Back Handler
 * Coordinates browser History API (`pushState` / `popstate`) and optional Capacitor
 * hardware back button (`@capacitor/app`) with strict priority order:
 *   1) Close open modal / sheet / dialog / cropper / dropdown
 *   2) Exit Reader Edit Mode -> Reading Mode, or close open Reader
 *   3) Close active sub-tool -> return to previous main tab
 *   4) Return from non-Home tab -> Home tab
 *   5) On Home with zero overlays -> 2-second double-back exit confirmation guard
 */

import { exitNativeApp, isNativeAndroid } from './ahmedPaperNative.ts';

export const DOUBLE_BACK_EXIT_WINDOW_MS = 2000;

/**
 * Pure priority resolver for a single back gesture/press.
 * Returns an action descriptor:
 *   { action: 'close-overlay' | 'exit-reader-edit' | 'close-reader' | 'close-tool' | 'go-home' | 'confirm-exit' | 'allow-exit', target?: string }
 */
export function resolveBackStep(
  {
    hasOpenModal = false,
    modalName = null,
    isReaderOpen = false,
    isReaderEditMode = false,
    hasReaderOverlay = false,
    activeToolId = null,
    activeTab = 'home',
  } = {},
  { now = Date.now(), lastHomeBackAt = 0, exitWindowMs = DOUBLE_BACK_EXIT_WINDOW_MS } = {}
) {
  if (hasOpenModal) {
    return { action: 'close-overlay', target: modalName || 'modal' };
  }

  if (isReaderOpen) {
    if (hasReaderOverlay) {
      return { action: 'close-overlay', target: 'reader-overlay' };
    }
    if (isReaderEditMode) {
      return { action: 'exit-reader-edit', target: 'reader-read' };
    }
    return { action: 'close-reader', target: 'home-or-prev' };
  }

  if (activeToolId) {
    return { action: 'close-tool', target: activeTab || 'home' };
  }

  if (activeTab && activeTab !== 'home') {
    return { action: 'go-home', target: 'home' };
  }

  if (lastHomeBackAt > 0 && now - lastHomeBackAt <= exitWindowMs) {
    return { action: 'allow-exit', target: 'exit' };
  }

  return { action: 'confirm-exit', target: 'home', nextHomeBackAt: now };
}

/**
 * Pure stateful helper for testing or managing the 2-second double-back exit guard.
 */
export function createDoubleBackGuard(windowMs = DOUBLE_BACK_EXIT_WINDOW_MS) {
  let lastAttemptAt = 0;
  return {
    attempt(now = Date.now()) {
      if (lastAttemptAt > 0 && now - lastAttemptAt <= windowMs) {
        lastAttemptAt = 0;
        return { shouldExit: true };
      }
      lastAttemptAt = now;
      return { shouldExit: false };
    },
    reset() {
      lastAttemptAt = 0;
    },
  };
}

/**
 * Safely attaches a feature-detected Capacitor Android hardware backButton listener
 * if the app is running inside a Capacitor wrapper, without importing `@capacitor/app`
 * directly (which may not be installed in web builds).
 */
export function attachCapacitorBackButtonListener(onBack) {
  if (typeof window === 'undefined' || typeof onBack !== 'function') {
    return () => {};
  }

  const capApp = window.Capacitor?.Plugins?.App;
  let removed = false;
  let handle = null;

  const onMirvaNativeBack = (event) => {
    const handled = onBack(event);
    if (handled === 'allow-exit') {
      if (isNativeAndroid()) {
        exitNativeApp().catch(() => {});
      } else if (typeof capApp?.exitApp === 'function') {
        capApp.exitApp();
      }
    }
  };
  window.addEventListener('mirva:nativeBack', onMirvaNativeBack);

  if (capApp && typeof capApp.addListener === 'function') {
    try {
      const maybePromise = capApp.addListener('backButton', (event) => {
        const handled = onBack(event);
        if (handled === 'allow-exit') {
          if (isNativeAndroid()) {
            exitNativeApp().catch(() => {});
          } else if (typeof capApp.exitApp === 'function') {
            capApp.exitApp();
          }
        }
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise
          .then((listener) => {
            if (removed) {
              listener?.remove?.();
            } else {
              handle = listener;
            }
          })
          .catch(() => {});
      } else {
        handle = maybePromise;
      }
    } catch {
      // Ignore non-Capacitor runtime errors
    }
  }

  return () => {
    removed = true;
    window.removeEventListener('mirva:nativeBack', onMirvaNativeBack);
    try {
      handle?.remove?.();
    } catch {
      // Ignore cleanup errors
    }
  };
}
