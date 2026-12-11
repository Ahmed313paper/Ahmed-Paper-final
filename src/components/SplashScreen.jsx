import React, { useEffect, useState } from 'react';
import { APP_ICON_URL, APP_VERSION } from '../utils/toolsRegistry.js';
import { MivraLogo } from './MivraLogo.jsx';

const SPLASH_SESSION_KEY = 'ahmeds_paper_v3_splash_seen';

function shouldShowSplash() {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('splash') === '1') return true;
    if (params.get('autostart') === '1') return false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    if (window.sessionStorage.getItem(SPLASH_SESSION_KEY) === '1') return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * V3.1 — Lightweight Pure SVG/CSS Animated Splash Screen (~1.1s total)
 * Pure OLED #000000 canvas, centered zero-border AP emblem scaling/fading in,
 * and subtle "from MIRVA" parent-brand footer with drifting crimson pixels.
 */
export function SplashScreen() {
  const [visible, setVisible] = useState(() => shouldShowSplash());

  useEffect(() => {
    if (!visible) return undefined;
    try {
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, '1');
    } catch {
      // Ignore private storage errors
    }

    const timer = window.setTimeout(() => {
      setVisible(false);
    }, 1150);

    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      data-testid="splash-screen"
      aria-hidden="true"
      className="splash-overlay fixed inset-0 z-[100] bg-[#000000] flex flex-col items-center justify-between px-6 py-10 pb-[calc(32px+env(safe-area-inset-bottom))] select-none pointer-events-none"
    >
      {/* Top balance spacer */}
      <div className="h-6" />

      {/* Center: Full-bleed AP App Icon scaling/fading gently */}
      <div className="splash-ap-reveal flex flex-col items-center gap-3">
        <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-[28px] bg-[#DC0000] overflow-hidden flex items-center justify-center">
          <img
            src={APP_ICON_URL}
            alt="Ahmed's Paper"
            className="w-full h-full object-cover block"
          />
        </div>
        <span
          dir="ltr"
          data-testid="splash-version-badge"
          className="px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/12 text-white/75 text-[11px] font-mono font-extrabold tracking-wider"
        >
          {APP_VERSION}
        </span>
      </div>

      {/* Bottom Footer: "from" + MIRVA pure-SVG brand emblem with drifting crimson pixels */}
      <div
        data-testid="splash-mivra-footer"
        dir="ltr"
        className="splash-mivra-in flex flex-col items-center gap-1"
      >
        <span className="text-[11px] font-medium tracking-[0.2em] lowercase text-white/45">
          from
        </span>
        <MivraLogo size="sm" variant="horizontal" theme="dark" animated />
      </div>
    </div>
  );
}
