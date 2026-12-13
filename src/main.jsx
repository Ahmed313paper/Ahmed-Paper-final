import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { clearStaticAppCaches } from './utils/versionUtils.js';

function isRunningInsideNativeCapacitor() {
  try {
    return Boolean(window?.Capacitor?.isNativePlatform?.());
  } catch {
    return false;
  }
}

async function resetAppCacheAndReload() {
  try {
    await clearStaticAppCaches();
  } catch {
    // ignore
  }
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
    }
  } catch {
    // ignore
  }
  try {
    window.localStorage?.removeItem('ahmeds_paper_v2_settings');
    window.localStorage?.removeItem('mirva_ahmedpaper_update_cache_v4');
  } catch {
    // ignore
  }
  try {
    window.location.reload();
  } catch {
    // ignore
  }
}

function renderEmergencyCrashDom(errorMessage) {
  try {
    const rootEl = document.getElementById('root');
    if (!rootEl || rootEl.innerHTML.trim().length > 0) return;
    const safeMsg = String(errorMessage || 'Unexpected startup error')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .slice(0, 320);

    rootEl.innerHTML = `
      <div dir="rtl" style="min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;background:#000000;color:#ffffff;font-family:system-ui,-apple-system,sans-serif;">
        <div style="width:100%;max-width:400px;background:#111114;border:1px solid #27272A;border-radius:24px;padding:24px;text-align:center;box-shadow:0 20px 50px rgba(0,0,0,0.6);">
          <div style="width:52px;height:52px;border-radius:16px;background:#DC2626;color:#fff;font-weight:900;font-size:24px;display:flex;align-items:center;justify-content:center;margin:0 auto 14px;">A</div>
          <h1 style="margin:0 0 8px;font-size:18px;font-weight:800;">حدث خطأ أثناء تشغيل التطبيق</h1>
          <p style="margin:0 0 12px;font-size:13px;color:#A1A1AA;line-height:1.6;">Ahmed's Paper • MIRVA — يرجى إعادة التحميل أو مسح الكاش المؤقت دون فقدان ملفاتك.</p>
          <pre dir="ltr" style="margin:0 0 16px;padding:10px 12px;border-radius:12px;background:#09090B;border:1px solid #27272A;color:#F87171;font-size:11px;text-align:left;white-space:pre-wrap;word-break:break-word;">${safeMsg}</pre>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
            <button id="ap-crash-reset-btn" style="flex:1;min-width:140px;padding:11px 14px;border-radius:14px;border:none;background:#DC2626;color:#fff;font-weight:700;font-size:13px;cursor:pointer;">Reset App Cache / Reload</button>
            <button id="ap-crash-reload-btn" style="padding:11px 16px;border-radius:14px;border:1px solid #27272A;background:#18181B;color:#fff;font-weight:700;font-size:13px;cursor:pointer;">إعادة التحميل</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('ap-crash-reset-btn')?.addEventListener('click', () => {
      resetAppCacheAndReload();
    });
    document.getElementById('ap-crash-reload-btn')?.addEventListener('click', () => {
      window.location.reload();
    });
  } catch {
    // ignore DOM fallback errors
  }
}

class RootErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: String(error?.message || error || 'Unknown render error'),
    };
  }

  componentDidCatch(error, info) {
    try {
      console.error("[Ahmed's Paper RootErrorBoundary]", error, info?.componentStack);
    } catch {
      // ignore
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-dvh flex items-center justify-center p-6 bg-black text-white select-none"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#111114] border border-white/10 p-6 text-center shadow-2xl space-y-4">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#DC2626] flex items-center justify-center text-white font-black text-2xl shadow-lg">
              A
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-extrabold text-white">
                حدث خطأ غير متوقع في تشغيل Ahmed&apos;s Paper
              </h1>
              <p className="text-xs text-zinc-400 leading-relaxed">
                MIRVA Recovery Shield — يمكنك إعادة ضبط الكاش وإعادة التشغيل بأمان دون حذف ملفات جهازك.
              </p>
            </div>
            {this.state.errorMessage && (
              <pre
                dir="ltr"
                className="text-[11px] text-red-400 bg-black/70 border border-white/10 rounded-xl p-3 text-left whitespace-pre-wrap break-words max-h-32 overflow-y-auto"
              >
                {this.state.errorMessage}
              </pre>
            )}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => resetAppCacheAndReload()}
                className="flex-1 py-3 px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold transition-colors"
              >
                إعادة ضبط الكاش وإعادة التشغيل • Reset Cache
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-colors"
              >
                إعادة المحاولة
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Capture early beforeinstallprompt events and install global crash shields before React mounts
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
      return;
    }
    window.setTimeout(() => {
      renderEmergencyCrashDom(e?.error?.message || e?.message);
    }, 50);
  });
  window.addEventListener('unhandledrejection', (e) => {
    if (
      e.reason &&
      typeof e.reason.message === 'string' &&
      (e.reason.message.includes('ResizeObserver loop') ||
        e.reason.message.includes('ResizeObserver loop completed with undelivered notifications'))
    ) {
      e.preventDefault();
      return;
    }
    window.setTimeout(() => {
      renderEmergencyCrashDom(e?.reason?.message || String(e?.reason || ''));
    }, 50);
  });
}

// Register offline service worker ONLY in web production builds (never inside native Capacitor APK).
if ('serviceWorker' in navigator) {
  if (import.meta.env.PROD && !isRunningInsideNativeCapacitor()) {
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
            if (window.__apDocumentOpen || window.__MIVRA_GAME_ACTIVE__) return;
            registration.update().catch(() => {});
            verifyLiveDeployedBuild(registration);
          };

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

const rootEl = document.getElementById('root');
if (rootEl) {
  try {
    createRoot(rootEl).render(
      <React.StrictMode>
        <RootErrorBoundary>
          <App />
        </RootErrorBoundary>
      </React.StrictMode>
    );
  } catch (err) {
    renderEmergencyCrashDom(err?.message || String(err));
  }
}
