import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { clearStaticAppCaches } from './utils/versionUtils.js';

// Capture early beforeinstallprompt events before React mounts
if (typeof window !== 'undefined') {
  if (typeof document !== 'undefined') {
    const isAppleMobile =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isAppleMobile) {
      document.documentElement.dataset.ios = 'true';
    }
  }
  window.__apDeferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__apDeferredInstallPrompt = e;
  });
  window.addEventListener('appinstalled', () => {
    window.__apDeferredInstallPrompt = null;
  });
  window.addEventListener('error', (e) => {
    if (
      e.message &&
      (e.message.includes('ResizeObserver loop') ||
       e.message.includes('ResizeObserver loop completed with undelivered notifications'))
    ) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (
      e.reason &&
      typeof e.reason.message === 'string' &&
      (e.reason.message.includes('ResizeObserver loop') ||
       e.reason.message.includes('ResizeObserver loop completed with undelivered notifications'))
    ) {
      e.preventDefault();
    }
  });
}

// Register offline service worker only in production builds;
// in dev mode, proactively clear any stale SW so Vite dep pre-bundles never mismatch.
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let isRefreshing = false;

    const verifyLiveDeployedBuild = async (registration = null) => {
      if (navigator.onLine === false) return;
      const localBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__.trim() : '';
      if (!localBuildId) return;

      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res || !res.ok) return;
        const liveData = await res.json();
        const liveBuildId = String(liveData?.buildId || '').trim();
        if (!liveBuildId || liveBuildId === localBuildId) return;

        if (window.__MIVRA_GAME_ACTIVE__) {
          window.__MIVRA_PENDING_RELOAD__ = true;
          window.__apSwUpdatePending = true;
          window.dispatchEvent(new CustomEvent('ap-sw-update-available'));
          return;
        }
        if (window.__apDocumentOpen) {
          window.__apSwUpdatePending = true;
          window.dispatchEvent(new CustomEvent('ap-sw-update-available'));
          return;
        }

        const guardKey = `ap_build_reload_guard_${liveBuildId}`;
        try {
          if (window.sessionStorage?.getItem(guardKey) === '1') return;
          window.sessionStorage?.setItem(guardKey, '1');
        } catch {
          // Proceed cleanly if sessionStorage is restricted
        }

        await clearStaticAppCaches();
        try {
          await registration?.update?.();
          if (registration?.waiting) {
            registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        } catch {
          // Ignore SW nudge failure
        }

        if (!isRefreshing) {
          isRefreshing = true;
          window.location.replace(`${window.location.pathname}?v=${Date.now()}`);
        }
      } catch {
        // Offline or network transient failure — stay on cached offline shell cleanly
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || isRefreshing) return;
      // Never force a disruptive mid-session reload while the user has a document or secret game open
      if (window.__MIVRA_GAME_ACTIVE__) {
        window.__MIVRA_PENDING_RELOAD__ = true;
        window.__apSwUpdatePending = true;
        window.dispatchEvent(new CustomEvent('ap-sw-update-available'));
        return;
      }
      if (window.__apDocumentOpen) {
        window.__apSwUpdatePending = true;
        window.dispatchEvent(new CustomEvent('ap-sw-update-available'));
        return;
      }
      isRefreshing = true;
      window.location.reload();
    });

    const registerServiceWorker = () => {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((registration) => {
          const activateWaiting = (worker) => {
            if (!worker) return;
            if (window.__MIVRA_GAME_ACTIVE__) {
              window.__MIVRA_PENDING_RELOAD__ = true;
              window.__apSwUpdatePending = true;
              window.dispatchEvent(new CustomEvent('ap-sw-update-available'));
              return;
            }
            if (window.__apDocumentOpen) {
              // Defer activation while reading/editing; light up silent Account update badge
              window.__apSwUpdatePending = true;
              window.dispatchEvent(new CustomEvent('ap-sw-update-available'));
              return;
            }
            worker.postMessage({ type: 'SKIP_WAITING' });
          };

          if (registration.waiting) {
            activateWaiting(registration.waiting);
          }

          registration.addEventListener('updatefound', () => {
            const installing = registration.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                activateWaiting(installing);
              }
            });
          });

          const checkForUpdate = () => {
            // Avoid interrupting active document or mini-game sessions with background SW update churn
            if (window.__apDocumentOpen || window.__MIVRA_GAME_ACTIVE__) return;
            registration.update().catch(() => {});
            verifyLiveDeployedBuild(registration);
          };

          // Immediately check for a fresh deployment on load, tab resume (when idle), and reconnect
          checkForUpdate();
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkForUpdate();
            }
          });
          window.addEventListener('online', checkForUpdate);
        })
        .catch(() => {
          verifyLiveDeployedBuild(null);
        });
    };

    registerServiceWorker();
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
