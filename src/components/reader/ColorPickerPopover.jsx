import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pipette, Check } from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';

const RECENT_COLORS_KEY = 'ap_recent_colors_v3';

export const CURATED_COLOR_SWATCHES = [
  '#E11D48', // Crimson
  '#111111', // Ink Black
  '#FFFFFF', // Pure White
  '#2563EB', // Royal Blue
  '#06B6D4', // Cyan
  '#10B981', // Emerald
  '#FACC15', // Highlighter Yellow
  '#F97316', // Orange
  '#8B5CF6', // Violet
  '#64748B', // Slate
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function normalizeHex(raw, fallback = '#E11D48') {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return (
      '#' +
      s[1] + s[1] + s[2] + s[2] + s[3] + s[3]
    ).toUpperCase();
  }
  return fallback;
}

function hexToHsv(hex) {
  const clean = normalizeHex(hex).replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h: Math.round(h), s, v };
}

function hsvToHex(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r1 = 0, g1 = 0, b1 = 0;
  if (hh < 60) [r1, g1, b1] = [c, x, 0];
  else if (hh < 120) [r1, g1, b1] = [x, c, 0];
  else if (hh < 180) [r1, g1, b1] = [0, c, x];
  else if (hh < 240) [r1, g1, b1] = [0, x, c];
  else if (hh < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  const toHex = (n) =>
    clamp(Math.round((n + m) * 255), 0, 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

export function loadRecentColors() {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c) => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 6);
  } catch {
    return [];
  }
}

export function saveRecentColor(hex) {
  const norm = normalizeHex(hex, '');
  if (!norm) return [];
  const prev = loadRecentColors();
  const next = [norm, ...prev.filter((c) => c.toUpperCase() !== norm)].slice(0, 6);
  try {
    localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota
  }
  return next;
}

/**
 * Unified Compact Glassmorphic Color Picker Popover:
 * - Curated quick swatches + persisted recently used colors
 * - Interactive 2D Saturation/Brightness pad + Hue slider
 * - Optional Opacity slider + Hex input (#RRGGBB)
 * - "Pick from Page" (قطّارة) mobile-safe eyedropper trigger
 */
export function ColorPickerPopover({
  color = '#E11D48',
  opacity = 1,
  showOpacity = true,
  allowTransparent = false,
  onChangeColor,
  onChangeOpacity,
  onStartEyedropper,
  onClose,
}) {
  const { lang } = useI18n();
  const isEn = lang === 'en';
  const isTransparent = color === 'transparent' || color === 'none';
  const safeHex = useMemo(
    () => (isTransparent ? '#E11D48' : normalizeHex(color, '#E11D48')),
    [color, isTransparent]
  );

  const [hsv, setHsv] = useState(() => hexToHsv(safeHex));
  const [hexInput, setHexInput] = useState(safeHex);
  const [recentColors, setRecentColors] = useState(() => loadRecentColors());
  const padRef = useRef(null);
  const draggingPadRef = useRef(false);

  useEffect(() => {
    if (!isTransparent) {
      const next = hexToHsv(safeHex);
      setHsv((prev) => {
        const prevHex = hsvToHex(prev.h, prev.s, prev.v);
        return prevHex === safeHex ? prev : next;
      });
      setHexInput(safeHex);
    }
  }, [safeHex, isTransparent]);

  const commitHex = (nextHex, saveRecent = false) => {
    const clean = normalizeHex(nextHex);
    setHexInput(clean);
    onChangeColor?.(clean);
    if (saveRecent) {
      setRecentColors(saveRecentColor(clean));
    }
  };

  const updateFromPadPointer = (clientX, clientY, commitRecent = false) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const v = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    setHsv((prev) => {
      const next = { ...prev, s, v };
      const hex = hsvToHex(next.h, next.s, next.v);
      commitHex(hex, commitRecent);
      return next;
    });
  };

  const hueColor = hsvToHex(hsv.h, 1, 1);

  return (
    <div
      data-testid="color-picker-popover"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="w-[268px] max-w-[90vw] rounded-2xl border border-[#E5E7EB]/90 dark:border-white/15 bg-white/95 dark:bg-[#141418]/95 backdrop-blur-xl shadow-2xl p-3 space-y-2.5 select-none"
    >
      {/* Interactive 2D Saturation / Brightness Pad */}
      <div
        ref={padRef}
        data-testid="color-picker-sv-pad"
        onPointerDown={(e) => {
          e.preventDefault();
          draggingPadRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          updateFromPadPointer(e.clientX, e.clientY, false);
        }}
        onPointerMove={(e) => {
          if (!draggingPadRef.current) return;
          e.preventDefault();
          updateFromPadPointer(e.clientX, e.clientY, false);
        }}
        onPointerUp={(e) => {
          if (!draggingPadRef.current) return;
          draggingPadRef.current = false;
          updateFromPadPointer(e.clientX, e.clientY, true);
        }}
        onPointerCancel={() => {
          draggingPadRef.current = false;
        }}
        style={{
          backgroundColor: hueColor,
          touchAction: 'none',
        }}
        className="relative w-full h-28 rounded-xl overflow-hidden cursor-crosshair border border-black/15 dark:border-white/15"
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(to right, #FFFFFF, rgba(255,255,255,0))' }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(to top, #000000, rgba(0,0,0,0))' }}
        />
        <span
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: safeHex,
          }}
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 border-white shadow-md ring-1 ring-black/40"
        />
      </div>

      {/* Hue Slider */}
      <div className="space-y-1.5">
        <input
          type="range"
          min={0}
          max={360}
          step={1}
          value={hsv.h}
          aria-label={isEn ? 'Hue' : 'درجة اللون'}
          data-testid="color-picker-hue-slider"
          onChange={(e) => {
            const nextH = Number(e.target.value);
            setHsv((prev) => {
              const next = { ...prev, h: nextH };
              commitHex(hsvToHex(next.h, next.s, next.v), false);
              return next;
            });
          }}
          onPointerUp={() => setRecentColors(saveRecentColor(safeHex))}
          style={{
            background:
              'linear-gradient(to right, #FF0000, #FFFF00, #00FF00, #00FFFF, #0000FF, #FF00FF, #FF0000)',
          }}
          className="w-full h-3 rounded-full appearance-none cursor-pointer accent-white border border-black/10 dark:border-white/15"
        />

        {/* Opacity Slider */}
        {showOpacity && typeof onChangeOpacity === 'function' && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-[#71717A] dark:text-[#A1A1AA] shrink-0">
              {isEn ? 'Opacity' : 'الشفافية'}
            </span>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              value={Math.round(clamp(Number(opacity) || 1, 0.15, 1) * 100)}
              aria-label={isEn ? 'Opacity' : 'الشفافية'}
              data-testid="color-picker-opacity-slider"
              onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
              className="flex-1 h-1.5 accent-[#E52521] cursor-pointer"
            />
            <span dir="ltr" className="text-[10px] font-mono font-bold tabular-nums w-8 text-end text-[#09090B] dark:text-white">
              {Math.round(clamp(Number(opacity) || 1, 0.15, 1) * 100)}%
            </span>
          </div>
        )}
      </div>

      {/* Hex Input + Pick from Page Eyedropper */}
      <div className="flex items-center gap-1.5">
        <span
          className="w-7 h-8 rounded-lg border border-black/15 dark:border-white/20 shrink-0"
          style={{
            backgroundColor: isTransparent ? 'transparent' : safeHex,
            backgroundImage: isTransparent
              ? 'linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%), linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%)'
              : undefined,
            backgroundSize: isTransparent ? '8px 8px' : undefined,
          }}
        />
        <input
          type="text"
          dir="ltr"
          value={isTransparent ? 'NONE' : hexInput}
          data-testid="color-picker-hex-input"
          aria-label={isEn ? 'Hex color code' : 'رمز اللون Hex'}
          onChange={(e) => {
            const val = e.target.value.toUpperCase();
            setHexInput(val);
            if (/^#[0-9A-F]{6}$/.test(val)) {
              setHsv(hexToHsv(val));
              commitHex(val, true);
            }
          }}
          className="flex-1 min-w-0 h-8 px-2 rounded-lg border border-[#E5E7EB] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-[11px] font-mono font-bold text-[#09090B] dark:text-white focus:outline-none focus:border-[#E52521]"
        />

        {typeof onStartEyedropper === 'function' && (
          <button
            type="button"
            data-testid="color-picker-eyedropper-btn"
            onClick={() => {
              onClose?.();
              onStartEyedropper();
            }}
            title={isEn ? 'Pick color from page' : 'قطّارة — التقط لوناً من الصفحة'}
            className="h-8 px-2.5 rounded-lg bg-[#E52521]/10 hover:bg-[#E52521]/20 text-[#E52521] border border-[#E52521]/30 inline-flex items-center gap-1 text-[11px] font-extrabold shrink-0 transition-colors"
          >
            <Pipette className="w-3.5 h-3.5" />
            <span>{isEn ? 'Pick' : 'قطّارة'}</span>
          </button>
        )}
      </div>

      {/* Curated Quick Swatches (symmetrical 5x2 grid) */}
      <div className="grid grid-cols-5 gap-1.5 place-items-center pt-0.5">
        {allowTransparent && (
          <button
            type="button"
            onClick={() => {
              onChangeColor?.('transparent');
            }}
            title={isEn ? 'No Fill' : 'شفاف'}
            className={`w-6 h-6 rounded-full border relative overflow-hidden transition-transform ${
              isTransparent
                ? 'border-[#E52521] ring-2 ring-[#E52521]/40 scale-110'
                : 'border-[#D4D4D8] dark:border-white/25'
            }`}
          >
            <span className="absolute inset-x-0 top-1/2 h-0.5 bg-[#E52521] -rotate-45" />
          </button>
        )}
        {CURATED_COLOR_SWATCHES.map((swatch) => {
          const active = !isTransparent && safeHex === swatch;
          return (
            <button
              key={swatch}
              type="button"
              aria-label={swatch}
              onClick={() => {
                setHsv(hexToHsv(swatch));
                commitHex(swatch, true);
              }}
              style={{ backgroundColor: swatch }}
              className={`w-6 h-6 rounded-full border inline-flex items-center justify-center transition-transform ${
                active
                  ? 'border-[#E52521] ring-2 ring-[#E52521]/40 scale-110'
                  : 'border-black/20 dark:border-white/25 hover:scale-105'
              }`}
            >
              {active && (
                <Check
                  className={`w-3 h-3 ${
                    swatch === '#FFFFFF' || swatch === '#FACC15' ? 'text-black' : 'text-white'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Recently Used Colors */}
      {recentColors.length > 0 && (
        <div className="pt-1 border-t border-[#E5E7EB]/70 dark:border-white/10 flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold text-[#71717A] dark:text-[#A1A1AA]">
            {isEn ? 'Recent' : 'الأخيرة'}
          </span>
          <div className="flex items-center gap-1.5">
            {recentColors.map((rc) => (
              <button
                key={rc}
                type="button"
                aria-label={rc}
                onClick={() => {
                  setHsv(hexToHsv(rc));
                  commitHex(rc, false);
                }}
                style={{ backgroundColor: rc }}
                className="w-5 h-5 rounded-full border border-black/20 dark:border-white/25 hover:scale-110 transition-transform"
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
