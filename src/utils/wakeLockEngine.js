/**
 * Ahmed's Paper V3.0 — Screen Wake Lock API Controller
 * Keeps the screen awake strictly while the PDF Reader is active and the user
 * enabled "إبقاء الشاشة مضاءة أثناء القراءة" in Settings.
 * Automatically re-acquires on visibilitychange and degrades gracefully on unsupported browsers.
 */

export function isWakeLockSupported(nav = typeof navigator !== 'undefined' ? navigator : null) {
  return Boolean(nav && nav.wakeLock && typeof nav.wakeLock.request === 'function');
}

export function createWakeLockController({
  navigatorImpl = typeof navigator !== 'undefined' ? navigator : null,
  documentImpl = typeof document !== 'undefined' ? document : null,
  onStatusChange = null,
} = {}) {
  let sentinel = null;
  let desiredActive = false;
  let visibilityBound = false;

  const emitStatus = (active) => {
    try {
      onStatusChange?.(active);
    } catch {
      // ignore listener errors
    }
  };

  const acquire = async () => {
    if (!desiredActive || !isWakeLockSupported(navigatorImpl)) {
      return false;
    }
    if (documentImpl && documentImpl.visibilityState === 'hidden') {
      return false;
    }
    if (sentinel && !sentinel.released) {
      return true;
    }
    try {
      const next = await navigatorImpl.wakeLock.request('screen');
      if (!desiredActive) {
        await next.release?.().catch(() => {});
        return false;
      }
      sentinel = next;
      sentinel.addEventListener?.('release', () => {
        if (sentinel === next) {
          sentinel = null;
          emitStatus(false);
        }
      });
      emitStatus(true);
      return true;
    } catch {
      emitStatus(false);
      return false;
    }
  };

  const release = async () => {
    const current = sentinel;
    sentinel = null;
    if (current && !current.released) {
      try {
        await current.release();
      } catch {
        // ignore release error
      }
    }
    emitStatus(false);
  };

  const handleVisibilityChange = () => {
    if (desiredActive && documentImpl?.visibilityState === 'visible') {
      acquire();
    }
  };

  const setActive = async (enabled) => {
    desiredActive = Boolean(enabled);
    if (desiredActive) {
      if (documentImpl && !visibilityBound) {
        documentImpl.addEventListener('visibilitychange', handleVisibilityChange);
        visibilityBound = true;
      }
      return acquire();
    }
    if (documentImpl && visibilityBound) {
      documentImpl.removeEventListener('visibilitychange', handleVisibilityChange);
      visibilityBound = false;
    }
    await release();
    return false;
  };

  const dispose = async () => {
    desiredActive = false;
    if (documentImpl && visibilityBound) {
      documentImpl.removeEventListener('visibilitychange', handleVisibilityChange);
      visibilityBound = false;
    }
    await release();
  };

  return {
    supported: isWakeLockSupported(navigatorImpl),
    setActive,
    dispose,
    isActive: () => Boolean(sentinel && !sentinel.released),
  };
}
