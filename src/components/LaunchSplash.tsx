import React, { useEffect, useState } from 'react';

const LAUNCH_SPLASH_SESSION_KEY = 'ahmeds_paper_v32_launch_splash_seen';

interface MivraWindow extends Window {
  __MIVRA_GAME_ACTIVE__?: boolean;
}

function isMivraGameActive(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as MivraWindow).__MIVRA_GAME_ACTIVE__);
}

function shouldShowLaunchSplash(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (isMivraGameActive()) return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') return false;
    if (params.get('splash') === '1') return true;
    if (window.sessionStorage.getItem(LAUNCH_SPLASH_SESSION_KEY) === '1') return false;
    return true;
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * V3.2 — Lightweight 1500ms Vector Script-Drawing Launch Splash
 * Plays once per cold launch via sessionStorage, skips cleanly during MivraSecretGame,
 * and respects prefers-reduced-motion by rendering static artwork and fading smoothly.
 */
export function LaunchSplash() {
  const [visible, setVisible] = useState<boolean>(() => shouldShowLaunchSplash());
  const [reducedMotion] = useState<boolean>(() => prefersReducedMotion());
  const [reducedFading, setReducedFading] = useState<boolean>(false);

  useEffect(() => {
    if (!visible) return undefined;

    if (isMivraGameActive()) {
      setVisible(false);
      return undefined;
    }

    try {
      window.sessionStorage.setItem(LAUNCH_SPLASH_SESSION_KEY, '1');
    } catch {
      // Ignore private browsing storage errors
    }

    const gameGuardTimer = window.setInterval(() => {
      if (isMivraGameActive()) {
        setVisible(false);
      }
    }, 100);

    if (reducedMotion) {
      const fadeTimer = window.setTimeout(() => setReducedFading(true), 280);
      const doneTimer = window.setTimeout(() => setVisible(false), 540);
      return () => {
        window.clearInterval(gameGuardTimer);
        window.clearTimeout(fadeTimer);
        window.clearTimeout(doneTimer);
      };
    }

    const unmountTimer = window.setTimeout(() => {
      setVisible(false);
    }, 1500);

    return () => {
      window.clearInterval(gameGuardTimer);
      window.clearTimeout(unmountTimer);
    };
  }, [visible, reducedMotion]);

  if (!visible || isMivraGameActive()) return null;

  return (
    <div
      data-testid="launch-splash"
      aria-hidden="true"
      className={`fixed inset-0 z-[200] bg-[#FAFAFA] dark:bg-[#000000] flex flex-col items-center justify-center px-6 select-none pointer-events-none ${
        reducedMotion
          ? `launch-splash-overlay--reduced ${reducedFading ? 'opacity-0' : 'opacity-100'}`
          : 'launch-splash-overlay'
      }`}
    >
      <div className="flex flex-col items-center gap-5">
        {/* Crimson Icon Tile (116x116px) with subtle crimson ambient glow */}
        <div className="w-[116px] h-[116px] rounded-3xl bg-[#E60026] shadow-[0_18px_46px_rgba(230,0,38,0.42),0_0_72px_rgba(230,0,38,0.18)] flex items-center justify-center overflow-hidden">
          <svg
            viewBox="0 0 120 120"
            className="w-full h-full block"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Phase 1 (0ms - 450ms): Document frame & top-right folded corner */}
            <path
              pathLength={1}
              d="M 26 71 L 26 18 L 76 18 L 94 36 L 94 95 L 38 95"
              stroke="#FFFFFF"
              strokeWidth="4.4"
              strokeLinecap="square"
              strokeLinejoin="miter"
              className="launch-splash-frame"
            />
            <path
              pathLength={1}
              d="M 76 18 L 76 36 L 94 36"
              stroke="#FFFFFF"
              strokeWidth="3.6"
              strokeLinecap="square"
              strokeLinejoin="miter"
              className="launch-splash-fold-crease"
            />
            <polygon
              points="76,18 76,36 94,36"
              fill="#FFFFFF"
              className="launch-splash-fold-fill"
            />

            {/* Crisp frame gap where the sweeping A crossbar exits past the right edge */}
            <line
              x1="94"
              y1="46"
              x2="94"
              y2="58"
              stroke="#E60026"
              strokeWidth="6.8"
              className="launch-splash-cutout"
            />

            {/* Phase 2 (350ms - 950ms): Flowing italic script "A" */}
            <path
              pathLength={1}
              d="M 52 45 C 46 44 46 37 53 35.5 C 59 34 65 33.5 68.5 34.5 C 59 49 51 64 41.5 74.5 C 38.5 77.5 35 76 36.5 71.5"
              stroke="#FFFFFF"
              strokeWidth="5.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="launch-splash-a-leg"
            />
            <path
              pathLength={1}
              d="M 68.5 34.5 C 67.5 46 66 59 67.5 70 C 68.2 75 74.5 77.5 79.5 71"
              stroke="#FFFFFF"
              strokeWidth="5.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="launch-splash-a-stem"
            />
            <path
              pathLength={1}
              d="M 38.5 72.5 C 51 60 72 52.5 92 51.5 C 99 51.2 104 53 105.5 56"
              stroke="#FFFFFF"
              strokeWidth="4.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="launch-splash-a-bar"
            />

            {/* Phase 3 (850ms - 1250ms): 5 staggered white MIVRA pixels in bottom-left */}
            <rect
              x="17"
              y="75"
              width="5"
              height="5"
              rx="0.6"
              fill="#FFFFFF"
              className="launch-splash-pixel launch-splash-pixel-1"
            />
            <rect
              x="33"
              y="74"
              width="4.5"
              height="4.5"
              rx="0.5"
              fill="#FFFFFF"
              className="launch-splash-pixel launch-splash-pixel-2"
            />
            <rect
              x="25"
              y="81.5"
              width="7.5"
              height="7.5"
              rx="0.8"
              fill="#FFFFFF"
              className="launch-splash-pixel launch-splash-pixel-3"
            />
            <rect
              x="16"
              y="91"
              width="8"
              height="8"
              rx="0.8"
              fill="#FFFFFF"
              className="launch-splash-pixel launch-splash-pixel-4"
            />
            <rect
              x="30"
              y="92.5"
              width="4"
              height="4"
              rx="0.5"
              fill="#FFFFFF"
              className="launch-splash-pixel launch-splash-pixel-5"
            />
          </svg>
        </div>

        {/* Phase 3 Title & Version Caption */}
        <div dir="ltr" className="flex flex-col items-center gap-1 text-center">
          <span className="launch-splash-title font-brand italic font-bold text-2xl sm:text-[28px] leading-none text-[#09090B] dark:text-[#FFFFFF]">
            Ahmed&apos;s Paper
          </span>
          <span className="launch-splash-caption text-[11px] font-mono font-bold tracking-[0.18em] text-[#52525B] dark:text-white/60 uppercase">
            V3.2 &bull; MIVRA
          </span>
        </div>
      </div>
    </div>
  );
}
