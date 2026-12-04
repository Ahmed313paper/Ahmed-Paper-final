import React, { useCallback, useEffect, useRef } from 'react';

/**
 * Official MIVRA (ميرفا) Parent Brand SVG Component
 * Faithfully recreates the diagonal white/crimson split leaf with curved central vein,
 * geometric diagonal pixel-bite + 4 floating crimson square pixels, geometric MIVRA wordmark
 * with crimson inner A accent, and optional Arabic "ميرفا" subtitle.
 */
export function MivraLogo({
  size = 'md', // 'sm' | 'md' | 'lg'
  variant = 'full', // 'full' | 'horizontal' | 'mark'
  showArabic = false,
  animated = false,
  theme = 'auto', // 'dark' | 'light' | 'auto'
  className = '',
  onOpenSecretGame,
}) {
  const tapTimestampsRef = useRef([]);
  const tapResetTimerRef = useRef(0);

  useEffect(() => {
    return () => {
      if (tapResetTimerRef.current) {
        window.clearTimeout(tapResetTimerRef.current);
        tapResetTimerRef.current = 0;
      }
    };
  }, []);

  const handleSecretTap = useCallback(
    (e) => {
      if (animated || typeof onOpenSecretGame !== 'function') return;

      if (tapResetTimerRef.current) {
        window.clearTimeout(tapResetTimerRef.current);
        tapResetTimerRef.current = 0;
      }

      const now = Date.now();
      const recent = tapTimestampsRef.current.filter((ts) => now - ts <= 2500);
      recent.push(now);
      tapTimestampsRef.current = recent;

      if (recent.length === 3 || recent.length === 4) {
        try {
          navigator.vibrate?.(10);
        } catch {
          // ignore vibration errors
        }
      }

      if (recent.length >= 5) {
        tapTimestampsRef.current = [];
        e?.preventDefault?.();
        e?.stopPropagation?.();
        onOpenSecretGame();
        return;
      }

      tapResetTimerRef.current = window.setTimeout(() => {
        tapTimestampsRef.current = [];
        tapResetTimerRef.current = 0;
      }, 2600);
    },
    [animated, onOpenSecretGame]
  );
  const inkClass =
    theme === 'dark'
      ? 'text-white'
      : theme === 'light'
        ? 'text-[#09090B]'
        : 'text-[#09090B] dark:text-white';

  const markSizes = {
    sm: 'w-7 h-7',
    md: 'w-11 h-11',
    lg: 'w-16 h-16',
  };

  const wordmarkWidths = {
    sm: 'w-20',
    md: 'w-28',
    lg: 'w-40',
  };

  const arabicTextSizes = {
    sm: 'text-xs',
    md: 'text-sm',
    lg: 'text-lg',
  };

  const leafSvg = (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`${markSizes[size] || markSizes.md} shrink-0 overflow-visible`}
    >
      {/* Left Half: Pure White (or theme ink) Rounded Leaf Blade */}
      <path
        d="M36 81 C26 55 43 24 98 15 C74 33 52 54 36 81 Z"
        fill="currentColor"
      />

      {/* Sweeping Central Vein & Stem */}
      <path
        d="M95 17 C67 38 44 64 26 98 C24 102 27 107 31 105 C34 103 36 99 39 94 C54 67 74 42 97 19 Z"
        fill="currentColor"
      />

      {/* Right Half: Crimson Leaf Belly with Geometric Diagonal Pixel-Bite Cutout */}
      <path
        d="M99 17 L86 58 L77 52 L71 61 L63 55 L56 66 L64 72 L59 80 L67 86 C57 93 46 95 39 91 C56 64 76 39 99 17 Z"
        fill="#E11D48"
      />

      {/* 4 Floating Crimson Square Pixels */}
      <rect
        x="73"
        y="69"
        width="8.5"
        height="8.5"
        rx="0.8"
        fill="#E11D48"
        className={animated ? 'mivra-pixel-drift mivra-px-1' : ''}
      />
      <rect
        x="82"
        y="59"
        width="6"
        height="6"
        rx="0.6"
        fill="#E11D48"
        className={animated ? 'mivra-pixel-drift mivra-px-2' : ''}
      />
      <rect
        x="88"
        y="50"
        width="5.2"
        height="5.2"
        rx="0.5"
        fill="#E11D48"
        className={animated ? 'mivra-pixel-drift mivra-px-3' : ''}
      />
      <rect
        x="93"
        y="65"
        width="5"
        height="5"
        rx="0.5"
        fill="#E11D48"
        className={animated ? 'mivra-pixel-drift mivra-px-4' : ''}
      />
    </svg>
  );

  // Geometric Wide-Stance MIVRA Wordmark with Signature Crimson Inner A Bar
  const wordmarkSvg = (
    <svg
      viewBox="0 0 264 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="MIVRA"
      className={`${wordmarkWidths[size] || wordmarkWidths.md} h-auto block`}
    >
      {/* M */}
      <path
        d="M4 38 V9 C4 6.2 6.2 4 9 4 H13.2 C15.2 4 17 5.1 17.9 6.9 L29.5 28.4 L41.1 6.9 C42 5.1 43.8 4 45.8 4 H50 C52.8 4 55 6.2 55 9 V38 H46.8 V15.2 L34.2 38 H24.8 L12.2 15.2 V38 H4 Z"
        fill="currentColor"
      />
      {/* I */}
      <rect x="69" y="4" width="8.6" height="34" rx="1.2" fill="currentColor" />
      {/* V */}
      <path
        d="M88 4 H97.6 L112.2 29.8 L126.8 4 H136.4 L117.4 36.2 C116.4 37.8 114.6 38.6 112.2 38.6 C109.8 38.6 108 37.8 107 36.2 L88 4 Z"
        fill="currentColor"
      />
      {/* R */}
      <path
        d="M146 4 H176 C184.4 4 190 9 190 16.4 C190 22.8 185.6 27.2 179.4 28.2 L191.4 38 H179.6 L168.4 28.6 H154.6 V38 H146 V4 Z M154.6 11.4 V21.4 H175 C179 21.4 181.4 19.5 181.4 16.4 C181.4 13.3 179 11.4 175 11.4 H154.6 Z"
        fill="currentColor"
      />
      {/* A (outer shell) */}
      <path
        d="M201 38 L220.4 6.6 C221.6 4.7 223.6 3.8 226 3.8 C228.4 3.8 230.4 4.7 231.6 6.6 L251 38 H241.2 L226 13.2 L210.8 38 H201 Z"
        fill="currentColor"
      />
      {/* Signature Crimson Inner A Accent */}
      <polygon points="219.5,31.2 232.5,31.2 229.6,25 222.4,25" fill="#E11D48" />
    </svg>
  );

  if (variant === 'mark') {
    return (
      <span
        data-testid="mivra-logo"
        onClick={handleSecretTap}
        style={!animated ? { touchAction: 'manipulation' } : undefined}
        className={`inline-flex items-center ${inkClass} ${className}`}
      >
        {leafSvg}
      </span>
    );
  }

  if (variant === 'horizontal') {
    return (
      <span
        data-testid="mivra-logo"
        dir="ltr"
        onClick={handleSecretTap}
        style={!animated ? { touchAction: 'manipulation' } : undefined}
        className={`inline-flex items-center gap-2 ${inkClass} ${className}`}
      >
        {leafSvg}
        <span className="inline-flex flex-col items-start">
          {wordmarkSvg}
          {showArabic && (
            <span
              dir="rtl"
              className={`${arabicTextSizes[size] || arabicTextSizes.md} font-extrabold tracking-wide leading-tight mt-0.5 opacity-95`}
            >
              ميرفا
            </span>
          )}
        </span>
      </span>
    );
  }

  return (
    <div
      data-testid="mivra-logo"
      dir="ltr"
      onClick={handleSecretTap}
      style={!animated ? { touchAction: 'manipulation' } : undefined}
      className={`inline-flex flex-col items-center gap-1.5 select-none ${inkClass} ${className}`}
    >
      {leafSvg}
      {wordmarkSvg}
      {showArabic && (
        <span
          dir="rtl"
          className={`${arabicTextSizes[size] || arabicTextSizes.md} font-extrabold tracking-wide leading-none mt-0.5`}
        >
          ميرفا
        </span>
      )}
    </div>
  );
}

export default MivraLogo;
