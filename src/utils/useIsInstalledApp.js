import { useEffect, useState } from 'react';
import { isHapticsEnabled } from './soundService.js';

/**
 * Pure detection utility for Installed App mode:
 * Android TWA, iOS Home Screen PWA, or Desktop PWA (Windows / macOS / Linux).
 * Accepts optional environment overrides for deterministic unit testing.
 */
export function detectIsInstalledApp(env) {
  const win = env?.window ?? (typeof window !== 'undefined' ? window : null);
  const nav = env?.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const doc = env?.document ?? (typeof document !== 'undefined' ? document : null);

  if (!win && !nav && !doc) return false;

  const standaloneQuery = Boolean(
    win?.matchMedia && win.matchMedia('(display-mode: standalone)')?.matches
  );
  const fullscreenQuery = Boolean(
    win?.matchMedia && win.matchMedia('(display-mode: fullscreen)')?.matches
  );
  const iosStandalone = nav?.standalone === true;
  const androidTwaReferrer = Boolean(
    typeof doc?.referrer === 'string' && doc.referrer.includes('android-app://')
  );

  return standaloneQuery || fullscreenQuery || iosStandalone || androidTwaReferrer;
}

export const isInstalledApp = detectIsInstalledApp;

/**
 * Pure check for any open modal dialog in the document so Pull-to-Refresh
 * never activates while a modal (such as Share, Privacy, What's New, or Download Center) is open.
 */
export function hasOpenModalDialog(doc) {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!targetDoc || typeof targetDoc.querySelector !== 'function') return false;
  return Boolean(targetDoc.querySelector('[role="dialog"][aria-modal="true"]'));
}

/**
 * Shared React hook that reactively tracks whether the app is running
 * inside an installed PWA/TWA container vs. a regular web browser tab.
 */
export function useIsInstalledApp() {
  const [installed, setInstalled] = useState(() => detectIsInstalledApp());

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const update = () => setInstalled(detectIsInstalledApp());
    update();

    const mqStandalone = window.matchMedia?.('(display-mode: standalone)');
    const mqFullscreen = window.matchMedia?.('(display-mode: fullscreen)');

    const attachMq = (mq) => {
      if (!mq) return;
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', update);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(update);
      }
    };
    const detachMq = (mq) => {
      if (!mq) return;
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', update);
      } else if (typeof mq.removeListener === 'function') {
        mq.removeListener(update);
      }
    };

    attachMq(mqStandalone);
    attachMq(mqFullscreen);
    window.addEventListener('appinstalled', update);

    return () => {
      detachMq(mqStandalone);
      detachMq(mqFullscreen);
      window.removeEventListener('appinstalled', update);
    };
  }, []);

  return installed;
}

/**
 * Feature-detected subtle micro-haptic pulse for mobile devices.
 */
export function triggerHaptic(durationMs = 10) {
  if (!isHapticsEnabled()) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore restricted/unsupported vibration contexts
  }
}

export const PTR_THRESHOLD_PX = 68;
export const PTR_MAX_PULL_PX = 108;

/**
 * Pure rubber-band resistance calculation for Laser Pull-to-Refresh.
 */
export function computePullProgress(
  deltaY,
  threshold = PTR_THRESHOLD_PX,
  maxPull = PTR_MAX_PULL_PX
) {
  if (!Number.isFinite(deltaY) || deltaY <= 0) {
    return { distance: 0, progress: 0, reached: false };
  }
  const damped = Math.min(maxPull, deltaY * 0.52);
  const progress = Math.min(1, damped / threshold);
  return {
    distance: Math.round(damped * 10) / 10,
    progress: Math.round(progress * 1000) / 1000,
    reached: damped >= threshold,
  };
}

