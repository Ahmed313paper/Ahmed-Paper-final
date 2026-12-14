/**
 * Ahmed's Paper V2.9 — Pure Normalized Annotation Geometry, Studio Object Engine & 10-Step Undo/Redo
 * All coordinates are stored in normalized [0..1] page space so Rich Text, Vector Shapes,
 * Callouts, Images, Stamps, Signatures, Strokes, and Markups stay pixel-locked across
 * 60fps Pinch-to-Zoom, rotation, window resizing, high-DPI rendering, and PDF export.
 */

import { ALL_DEFAULT_FONTS, resolveFontFamilyCss } from './fontVaultEngine.js';

export const MAX_HISTORY = 10;
export const MAX_HISTORY_DEPTH = MAX_HISTORY;

export const ANNOTATION_COLORS = [
  { id: 'crimson', hex: '#E11D48', labelAr: 'قرمزي', labelEn: 'Crimson' },
  { id: 'amber', hex: '#FACC15', labelAr: 'أصفر', labelEn: 'Amber Yellow' },
  { id: 'emerald', hex: '#10B981', labelAr: 'أخضر', labelEn: 'Emerald' },
  { id: 'sky', hex: '#38BDF8', labelAr: 'أزرق سماوي', labelEn: 'Sky Blue' },
  { id: 'ink', hex: '#111111', labelAr: 'أسود حبر', labelEn: 'Ink Black' },
];

export const SIGNATURE_INK_PRESETS = [
  { id: 'black', hex: '#0F172A', key: 'sigInkBlack' },
  { id: 'blue', hex: '#1D4ED8', key: 'sigInkBlue' },
  { id: 'crimson', hex: '#DC2626', key: 'sigInkCrimson' },
];

export const RICH_TEXT_FONTS = ALL_DEFAULT_FONTS.map((f) => ({
  id: f.id,
  label: f.name,
  css: f.css,
  category: f.category,
  sample: f.sample,
  isDefault: true,
}));

export const TEXT_BG_PRESETS = [
  { id: 'transparent', value: 'transparent', labelAr: 'شفاف', labelEn: 'Transparent' },
  { id: 'white', value: '#FFFFFF', labelAr: 'أبيض نقي', labelEn: 'Pure White' },
  { id: 'cream', value: '#FFFDF2', labelAr: 'كريمي ناعم', labelEn: 'Soft Cream' },
  { id: 'oled', value: '#0D0D0F', labelAr: 'داكن OLED', labelEn: 'Dark OLED' },
  { id: 'tint', value: '#FEF08A', labelAr: 'تظليل دافئ', labelEn: 'Warm Tint' },
];

export const SHAPE_KINDS = [
  'line',
  'arrow',
  'double-arrow',
  'rect',
  'ellipse',
  'triangle',
  'callout',
];

export const STROKE_DASH_STYLES = ['solid', 'dashed', 'dotted'];

export const BUILTIN_STAMPS = [
  {
    id: 'approved',
    labelAr: 'معتمد',
    labelEn: 'APPROVED',
    color: '#059669',
    bg: 'rgba(5, 150, 105, 0.10)',
    aspectRatio: 2.75,
  },
  {
    id: 'draft',
    labelAr: 'مسودة',
    labelEn: 'DRAFT',
    color: '#D97706',
    bg: 'rgba(217, 119, 6, 0.10)',
    aspectRatio: 2.75,
  },
  {
    id: 'confidential',
    labelAr: 'سري للغاية',
    labelEn: 'CONFIDENTIAL',
    color: '#DC2626',
    bg: 'rgba(220, 38, 38, 0.10)',
    aspectRatio: 3.1,
  },
  {
    id: 'reviewed',
    labelAr: 'تمت المراجعة',
    labelEn: 'REVIEWED',
    color: '#2563EB',
    bg: 'rgba(37, 99, 235, 0.10)',
    aspectRatio: 3.1,
  },
];

const LEGACY_COLOR_MAP = {
  yellow: '#FACC15',
  crimson: '#E11D48',
  green: '#10B981',
};

export function resolveFontCss(fontFamily, customFonts = []) {
  return resolveFontFamilyCss(fontFamily, customFonts);
}

export function resolveAnnotationHex(colorOrName, fallback = '#FACC15') {
  if (!colorOrName) return fallback;
  const raw = String(colorOrName).trim();
  if (raw === 'transparent' || raw === 'none') return 'transparent';
  if (raw.startsWith('#') && (raw.length === 7 || raw.length === 4)) {
    return raw;
  }
  return LEGACY_COLOR_MAP[raw.toLowerCase()] || fallback;
}

export function hexToRgbNormalized(hex) {
  const clean = resolveAnnotationHex(hex, '#111111').replace('#', '');
  if (clean === 'transparent') return { r: 0, g: 0, b: 0 };
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const intVal = parseInt(full, 16);
  if (!Number.isFinite(intVal)) return { r: 0.07, g: 0.07, b: 0.07 };
  return {
    r: ((intVal >> 16) & 255) / 255,
    g: ((intVal >> 8) & 255) / 255,
    b: (intVal & 255) / 255,
  };
}

export function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function makeAnnotationId(prefix = 'ann') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function isBoxBasedObject(item) {
  if (!item) return false;
  if (item.type === 'text' || item.type === 'image' || item.type === 'stamp' || item.type === 'signature') {
    return true;
  }
  if (item.type === 'shape') {
    return !isLinearShapeKind(item.shapeKind);
  }
  return false;
}

export function isLinearShapeKind(shapeKind) {
  return shapeKind === 'line' || shapeKind === 'arrow' || shapeKind === 'double-arrow';
}

/**
 * Normalizes a rotation angle to [0, 360) and magnetically snaps near 0, 90, 180, 270 degrees.
 */
export function snapRotationDegrees(deg, threshold = 6) {
  const raw = (((Number(deg) || 0) % 360) + 360) % 360;
  const cardinals = [0, 90, 180, 270, 360];
  for (const c of cardinals) {
    if (Math.abs(raw - c) <= threshold) {
      return c === 360 ? 0 : c;
    }
  }
  return Math.round(raw);
}

/**
 * Snaps a line/arrow endpoint (x2, y2) relative to (x1, y1) to clean 0°, 45°, 90° increments
 * in visual page space (accounting for pageRatio = pageWidth / pageHeight).
 */
export function snapAngleEndpoint(x1, y1, x2, y2, pageRatio = 0.707) {
  const safeRatio = Math.max(0.2, Number(pageRatio) || 0.707);
  const vdx = (x2 - x1) * safeRatio;
  const vdy = y2 - y1;
  const dist = Math.hypot(vdx, vdy);
  if (dist < 1e-5) return { x: clamp01(x2), y: clamp01(y2) };

  const angle = Math.atan2(vdy, vdx);
  const snapStep = Math.PI / 4; // 45 degrees
  const snappedAngle = Math.round(angle / snapStep) * snapStep;

  const nx = x1 + (Math.cos(snappedAngle) * dist) / safeRatio;
  const ny = y1 + Math.sin(snappedAngle) * dist;
  return { x: clamp01(nx), y: clamp01(ny) };
}

/**
 * Locks a box drag from (x1, y1) to (x2, y2) to a visual 1:1 square/circle proportion.
 */
export function snapProportionalBox(x1, y1, x2, y2, pageRatio = 0.707) {
  const safeRatio = Math.max(0.2, Number(pageRatio) || 0.707);
  const rawDx = x2 - x1;
  const rawDy = y2 - y1;
  const sideVis = Math.max(Math.abs(rawDx) * safeRatio, Math.abs(rawDy));
  const dx = (rawDx >= 0 ? 1 : -1) * (sideVis / safeRatio);
  const dy = (rawDy >= 0 ? 1 : -1) * sideVis;
  const ex = clamp01(x1 + dx);
  const ey = clamp01(y1 + dy);
  const left = Math.min(x1, ex);
  const top = Math.min(y1, ey);
  return {
    x: left,
    y: top,
    width: Math.max(0.02, Math.abs(ex - x1)),
    height: Math.max(0.02, Math.abs(ey - y1)),
  };
}

export const INK_GROUP_LAYER_ID = 'ink-group';

function normalizeScalarCoord(value, refDim = 800, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return clamp01(fallback);
  if (Math.abs(n) > 1.05 && Number(refDim) > 1) {
    return clamp01(n / Number(refDim));
  }
  return clamp01(n);
}

/**
 * Backward-compatible strict page-local normalizer.
 * Converts any legacy pixel-based annotation coordinates (> 1.05) cleanly into [0, 1]
 * page-local space and keeps canonical (xNorm, yNorm, wNorm, hNorm) strictly synchronized
 * with (x, y, width, height) while guaranteeing layer metadata (visible, locked, zIndex, pageNumber).
 */
export function normalizeAnnotationCoordinates(
  item,
  { refWidth = 800, refHeight = 1131, fallbackZIndex = 0 } = {}
) {
  if (!item || typeof item !== 'object') return item;

  const rw = Math.max(100, Number(item.pageRefWidth) || Number(refWidth) || 800);
  const rh = Math.max(100, Number(item.pageRefHeight) || Number(refHeight) || 1131);
  const pageNumber = Math.max(1, Math.round(Number(item.pageNumber) || 1));
  const zIndex = Number.isFinite(Number(item.zIndex))
    ? Math.round(Number(item.zIndex))
    : fallbackZIndex;
  const visible = item.visible !== false;
  const locked = Boolean(item.locked);
  const label = typeof item.label === 'string' ? item.label : '';

  const base = {
    ...item,
    pageNumber,
    zIndex,
    visible,
    locked,
    ...(label ? { label } : {}),
  };

  if (isBoxBasedObject(base)) {
    const rawW = base.wNorm ?? base.width ?? 0.24;
    const rawH = base.hNorm ?? base.height ?? 0.09;
    const rawX = base.xNorm ?? base.x ?? 0.1;
    const rawY = base.yNorm ?? base.y ?? 0.1;

    const minW = base.type === 'text' ? 0.04 : 0.03;
    const minH = base.type === 'text' ? 0.025 : 0.025;
    const wNorm = Math.max(minW, Math.min(1, normalizeScalarCoord(rawW, rw, 0.24)));
    const hNorm = Math.max(minH, Math.min(1, normalizeScalarCoord(rawH, rh, 0.09)));
    const xNorm = Math.max(0, Math.min(1 - wNorm, normalizeScalarCoord(rawX, rw, 0.1)));
    const yNorm = Math.max(0, Math.min(1 - hNorm, normalizeScalarCoord(rawY, rh, 0.1)));

    const out = {
      ...base,
      x: xNorm,
      y: yNorm,
      width: wNorm,
      height: hNorm,
      xNorm,
      yNorm,
      wNorm,
      hNorm,
    };

    if (base.type === 'shape' && base.shapeKind === 'callout') {
      out.pointerX = normalizeScalarCoord(base.pointerX ?? xNorm + wNorm * 0.2, rw, xNorm);
      out.pointerY = normalizeScalarCoord(base.pointerY ?? Math.min(0.98, yNorm + hNorm + 0.06), rh, yNorm);
    }
    return out;
  }

  if (base.type === 'shape' && isLinearShapeKind(base.shapeKind)) {
    const x1 = normalizeScalarCoord(base.x1 ?? 0.2, rw, 0.2);
    const y1 = normalizeScalarCoord(base.y1 ?? 0.2, rh, 0.2);
    const x2 = normalizeScalarCoord(base.x2 ?? 0.4, rw, 0.4);
    const y2 = normalizeScalarCoord(base.y2 ?? 0.3, rh, 0.3);
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    return {
      ...base,
      x1,
      y1,
      x2,
      y2,
      xNorm: minX,
      yNorm: minY,
      wNorm: Math.max(0.01, Math.abs(x2 - x1)),
      hNorm: Math.max(0.01, Math.abs(y2 - y1)),
    };
  }

  if (base.type === 'stroke' && Array.isArray(base.points)) {
    const normPoints = base.points
      .map((pt) => {
        if (Array.isArray(pt)) {
          const px = normalizeScalarCoord(pt[0], rw, 0);
          const py = normalizeScalarCoord(pt[1], rh, 0);
          return { x: px, y: py, xNorm: px, yNorm: py };
        }
        if (!pt || typeof pt !== 'object') return null;
        const px = normalizeScalarCoord(pt.xNorm ?? pt.x, rw, 0);
        const py = normalizeScalarCoord(pt.yNorm ?? pt.y, rh, 0);
        return {
          ...(Number.isFinite(pt.p) ? { p: pt.p } : {}),
          x: px,
          y: py,
          xNorm: px,
          yNorm: py,
        };
      })
      .filter(Boolean);

    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const p of normPoints) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const hasPts = normPoints.length > 0;
    return {
      ...base,
      points: normPoints,
      xNorm: hasPts ? minX : 0,
      yNorm: hasPts ? minY : 0,
      wNorm: hasPts ? Math.max(0.005, maxX - minX) : 0,
      hNorm: hasPts ? Math.max(0.005, maxY - minY) : 0,
    };
  }

  if (base.type === 'markup' && Array.isArray(base.rects)) {
    const normRects = base.rects
      .filter((r) => r && typeof r === 'object')
      .map((r) => {
        const w = Math.max(0.005, Math.min(1, normalizeScalarCoord(r.wNorm ?? r.width, rw, 0.05)));
        const h = Math.max(0.005, Math.min(1, normalizeScalarCoord(r.hNorm ?? r.height, rh, 0.02)));
        const x = Math.max(0, Math.min(1 - w, normalizeScalarCoord(r.xNorm ?? r.x, rw, 0)));
        const y = Math.max(0, Math.min(1 - h, normalizeScalarCoord(r.yNorm ?? r.y, rh, 0)));
        return { ...r, x, y, width: w, height: h, xNorm: x, yNorm: y, wNorm: w, hNorm: h };
      });
    return { ...base, rects: normRects };
  }

  if (base.type === 'note') {
    const xNorm = normalizeScalarCoord(base.xNorm ?? base.x ?? 0.5, rw, 0.5);
    const yNorm = normalizeScalarCoord(base.yNorm ?? base.y ?? 0.5, rh, 0.5);
    return {
      ...base,
      x: xNorm,
      y: yNorm,
      xNorm,
      yNorm,
    };
  }

  return base;
}

/**
 * Unifies legacy V2.6 highlights + V2.7/V2.9/V3.0 annotations into a single clean array without duplicates.
 * Normalizes coordinates strictly to [0, 1] page-local space and preserves stable zIndex, visible, and locked fields.
 */
export function unifyDocumentAnnotations(annotations = [], legacyHighlights = []) {
  const seen = new Set();
  const unified = [];
  let idx = 0;

  if (Array.isArray(annotations)) {
    for (const item of annotations) {
      if (!item || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      unified.push(normalizeAnnotationCoordinates(item, { fallbackZIndex: idx }));
      idx += 1;
    }
  }

  if (Array.isArray(legacyHighlights)) {
    for (const hl of legacyHighlights) {
      if (!hl || !hl.id || seen.has(hl.id)) continue;
      seen.add(hl.id);
      unified.push(
        normalizeAnnotationCoordinates(
          {
            id: hl.id,
            type: 'markup',
            style: ['highlight', 'underline', 'strikethrough'].includes(hl.style)
              ? hl.style
              : 'highlight',
            pageNumber: Math.max(1, Number(hl.pageNumber) || 1),
            color: resolveAnnotationHex(hl.color, '#FACC15'),
            opacity: Number.isFinite(hl.opacity) ? hl.opacity : 0.38,
            text: String(hl.text || '').slice(0, 600),
            note: String(hl.note || '').slice(0, 500),
            rects: Array.isArray(hl.rects) ? hl.rects : [],
            zIndex: idx,
            visible: true,
            locked: false,
            createdAt: hl.createdAt || Date.now(),
          },
          { fallbackZIndex: idx }
        )
      );
      idx += 1;
    }
  }

  return unified;
}

/**
 * Converts normalized points [{x, y}] into a smooth Quadratic Bezier SVG path
 * scaled to (width, height) pixels. Uses midpoint interpolation so strokes look fluid.
 */
export function pointsToSmoothSvgPath(points, width = 1000, height = 1414) {
  if (!Array.isArray(points) || points.length === 0) return '';

  const pts = points.map((p) => ({
    x: Number((clamp01(p.x) * width).toFixed(2)),
    y: Number((clamp01(p.y) * height).toFixed(2)),
  }));

  if (pts.length === 1) {
    const p = pts[0];
    return `M ${p.x} ${p.y} L ${(p.x + 0.1).toFixed(2)} ${(p.y + 0.1).toFixed(2)}`;
  }

  if (pts.length === 2) {
    return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;
  }

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const midX = Number(((pts[i].x + pts[i + 1].x) / 2).toFixed(2));
    const midY = Number(((pts[i].y + pts[i + 1].y) / 2).toFixed(2));
    d += ` Q ${pts[i].x} ${pts[i].y} ${midX} ${midY}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * Subdivides quadratic Bezier midpoints into dense smooth segments for vector PDF export.
 */
export function sampleSmoothStrokePoints(points, subdivisions = 4) {
  if (!Array.isArray(points) || points.length <= 2) {
    return Array.isArray(points) ? points.map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) })) : [];
  }

  const out = [{ x: clamp01(points[0].x), y: clamp01(points[0].y) }];
  let prevEnd = out[0];

  for (let i = 1; i < points.length - 1; i += 1) {
    const ctrl = { x: clamp01(points[i].x), y: clamp01(points[i].y) };
    const next = { x: clamp01(points[i + 1].x), y: clamp01(points[i + 1].y) };
    const mid = { x: (ctrl.x + next.x) / 2, y: (ctrl.y + next.y) / 2 };

    for (let s = 1; s <= subdivisions; s += 1) {
      const t = s / subdivisions;
      const mt = 1 - t;
      out.push({
        x: mt * mt * prevEnd.x + 2 * mt * t * ctrl.x + t * t * mid.x,
        y: mt * mt * prevEnd.y + 2 * mt * t * ctrl.y + t * t * mid.y,
      });
    }
    prevEnd = mid;
  }

  const last = points[points.length - 1];
  out.push({ x: clamp01(last.x), y: clamp01(last.y) });
  return out;
}

export function distancePointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Hit-tests a normalized point (nx, ny) against a freehand stroke annotation.
 */
export function hitTestStroke(stroke, nx, ny, baseTolerance = 0.018) {
  if (!stroke || stroke.type !== 'stroke' || !Array.isArray(stroke.points) || stroke.points.length === 0) {
    return false;
  }
  const tol = Math.max(baseTolerance, (Number(stroke.widthNorm) || 0.004) * 1.4);
  const pts = stroke.points;
  if (pts.length === 1) {
    return Math.hypot(nx - pts[0].x, ny - pts[0].y) <= tol;
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (distancePointToSegment(nx, ny, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= tol) {
      return true;
    }
  }
  return false;
}

/**
 * Hit-tests a normalized point against a linear shape ('line' | 'arrow' | 'double-arrow').
 */
export function hitTestLinearShape(shape, nx, ny, baseTolerance = 0.022) {
  if (!shape || shape.type !== 'shape' || !isLinearShapeKind(shape.shapeKind)) return false;
  return (
    distancePointToSegment(
      nx,
      ny,
      clamp01(shape.x1),
      clamp01(shape.y1),
      clamp01(shape.x2),
      clamp01(shape.y2)
    ) <= baseTolerance
  );
}

/**
 * Computes the normalized bounding box of any annotation item for selection outline & toolbar anchor.
 */
export function getAnnotationBounds(item) {
  if (!item) return null;
  if (
    item.type === 'signature' ||
    item.type === 'text' ||
    item.type === 'image' ||
    item.type === 'stamp'
  ) {
    return {
      x: clamp01(item.x),
      y: clamp01(item.y),
      width: Math.max(0.04, Math.min(1, Number(item.width) || 0.24)),
      height: Math.max(0.025, Math.min(1, Number(item.height) || 0.09)),
    };
  }
  if (item.type === 'shape') {
    if (isLinearShapeKind(item.shapeKind)) {
      const minX = Math.min(clamp01(item.x1), clamp01(item.x2));
      const minY = Math.min(clamp01(item.y1), clamp01(item.y2));
      const maxX = Math.max(clamp01(item.x1), clamp01(item.x2));
      const maxY = Math.max(clamp01(item.y1), clamp01(item.y2));
      const pad = 0.012;
      const x = clamp01(minX - pad);
      const y = clamp01(minY - pad);
      return {
        x,
        y,
        width: Math.max(0.024, clamp01(maxX + pad) - x),
        height: Math.max(0.024, clamp01(maxY + pad) - y),
      };
    }
    return {
      x: clamp01(item.x),
      y: clamp01(item.y),
      width: Math.max(0.04, Math.min(1, Number(item.width) || 0.24)),
      height: Math.max(0.03, Math.min(1, Number(item.height) || 0.14)),
    };
  }
  if (item.type === 'note') {
    const size = 0.045;
    return {
      x: clamp01((item.x || 0.5) - size / 2),
      y: clamp01((item.y || 0.5) - size / 2),
      width: size,
      height: size,
    };
  }
  if (item.type === 'stroke' && Array.isArray(item.points) && item.points.length > 0) {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const p of item.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(0.008, (Number(item.widthNorm) || 0.004) * 0.8);
    const x = clamp01(minX - pad);
    const y = clamp01(minY - pad);
    return {
      x,
      y,
      width: Math.max(0.02, clamp01(maxX + pad) - x),
      height: Math.max(0.02, clamp01(maxY + pad) - y),
    };
  }
  if (item.type === 'markup' && Array.isArray(item.rects) && item.rects.length > 0) {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const r of item.rects) {
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.width > maxX) maxX = r.x + r.width;
      if (r.y + r.height > maxY) maxY = r.y + r.height;
    }
    return {
      x: clamp01(minX),
      y: clamp01(minY),
      width: Math.max(0.02, clamp01(maxX) - clamp01(minX)),
      height: Math.max(0.015, clamp01(maxY) - clamp01(minY)),
    };
  }
  return null;
}

/**
 * Translates an annotation by normalized delta (dx, dy), clamping strictly inside [0..1].
 * Respects `item.locked`.
 */
export function moveAnnotationByDelta(item, dx, dy) {
  if (!item || item.locked) return item;
  if (item.type === 'note') {
    const nx = clamp01((item.xNorm ?? item.x ?? 0.5) + dx);
    const ny = clamp01((item.yNorm ?? item.y ?? 0.5) + dy);
    return {
      ...item,
      x: nx,
      y: ny,
      xNorm: nx,
      yNorm: ny,
    };
  }
  if (item.type === 'shape' && isLinearShapeKind(item.shapeKind)) {
    const minX = Math.min(item.x1, item.x2);
    const maxX = Math.max(item.x1, item.x2);
    const minY = Math.min(item.y1, item.y2);
    const maxY = Math.max(item.y1, item.y2);
    const safeDx = Math.max(-minX, Math.min(1 - maxX, dx));
    const safeDy = Math.max(-minY, Math.min(1 - maxY, dy));
    const x1 = clamp01(item.x1 + safeDx);
    const y1 = clamp01(item.y1 + safeDy);
    const x2 = clamp01(item.x2 + safeDx);
    const y2 = clamp01(item.y2 + safeDy);
    return {
      ...item,
      x1,
      y1,
      x2,
      y2,
      xNorm: Math.min(x1, x2),
      yNorm: Math.min(y1, y2),
      wNorm: Math.max(0.01, Math.abs(x2 - x1)),
      hNorm: Math.max(0.01, Math.abs(y2 - y1)),
    };
  }
  if (isBoxBasedObject(item)) {
    const w = Math.max(0.04, Math.min(1, Number(item.wNorm ?? item.width) || 0.24));
    const h = Math.max(0.025, Math.min(1, Number(item.hNorm ?? item.height) || 0.09));
    const baseX = item.xNorm ?? item.x ?? 0.2;
    const baseY = item.yNorm ?? item.y ?? 0.2;
    const nextX = Math.max(0, Math.min(1 - w, baseX + dx));
    const nextY = Math.max(0, Math.min(1 - h, baseY + dy));
    const appliedDx = nextX - baseX;
    const appliedDy = nextY - baseY;
    const moved = {
      ...item,
      x: nextX,
      y: nextY,
      width: w,
      height: h,
      xNorm: nextX,
      yNorm: nextY,
      wNorm: w,
      hNorm: h,
    };
    if (item.type === 'shape' && item.shapeKind === 'callout') {
      moved.pointerX = clamp01((item.pointerX ?? nextX + w * 0.2) + appliedDx);
      moved.pointerY = clamp01((item.pointerY ?? nextY + h + 0.06) + appliedDy);
    }
    return moved;
  }
  if (item.type === 'stroke' && Array.isArray(item.points)) {
    const bounds = getAnnotationBounds(item);
    const safeDx = bounds ? Math.max(-bounds.x, Math.min(1 - (bounds.x + bounds.width), dx)) : dx;
    const safeDy = bounds ? Math.max(-bounds.y, Math.min(1 - (bounds.y + bounds.height), dy)) : dy;
    const nextPts = item.points.map((p) => {
      const px = clamp01((p.xNorm ?? p.x) + safeDx);
      const py = clamp01((p.yNorm ?? p.y) + safeDy);
      return {
        ...(Number.isFinite(p.p) ? { p: p.p } : {}),
        x: px,
        y: py,
        xNorm: px,
        yNorm: py,
      };
    });
    return {
      ...item,
      points: nextPts,
    };
  }
  if (item.type === 'markup' && Array.isArray(item.rects)) {
    const bounds = getAnnotationBounds(item);
    const safeDx = bounds ? Math.max(-bounds.x, Math.min(1 - (bounds.x + bounds.width), dx)) : dx;
    const safeDy = bounds ? Math.max(-bounds.y, Math.min(1 - (bounds.y + bounds.height), dy)) : dy;
    return {
      ...item,
      rects: item.rects.map((r) => {
        const rx = clamp01((r.xNorm ?? r.x) + safeDx);
        const ry = clamp01((r.yNorm ?? r.y) + safeDy);
        return {
          ...r,
          x: rx,
          y: ry,
          xNorm: rx,
          yNorm: ry,
        };
      }),
    };
  }
  return item;
}

/**
 * Resizes a box-based object from any of 8 Figma/Xodo handles:
 * 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'.
 * Optionally locks visual aspect ratio (e.g. Images, Stamps, Signatures, or Shift+Corner).
 */
export function resizeObjectWith8Handles(
  box,
  handle,
  dx,
  dy,
  { lockAspect = false, pageRatio = 0.707, minW = 0.05, minH = 0.03 } = {}
) {
  if (!box || box.locked) return box;
  const safeRatio = Math.max(0.2, Number(pageRatio) || 0.707);
  const startX = clamp01(box.x);
  const startY = clamp01(box.y);
  const startW = Math.max(minW, Math.min(1, Number(box.width) || 0.24));
  const startH = Math.max(minH, Math.min(1, Number(box.height) || 0.09));

  const isCorner = handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se';
  const isWest = handle === 'nw' || handle === 'w' || handle === 'sw';
  const isEast = handle === 'ne' || handle === 'e' || handle === 'se';
  const isNorth = handle === 'nw' || handle === 'n' || handle === 'ne';
  const isSouth = handle === 'sw' || handle === 's' || handle === 'se';

  if (lockAspect) {
    const aspect = Math.max(
      0.15,
      Number(box.aspectRatio) || (startW * safeRatio) / Math.max(0.01, startH)
    );
    let nextW = startW;
    let nextH = startH;

    if (handle === 'n' || handle === 's') {
      const rawH = isNorth ? startH - dy : startH + dy;
      nextH = Math.max(minH, Math.min(1, rawH));
      nextW = (nextH * aspect) / safeRatio;
    } else {
      const rawW = isWest ? startW - dx : startW + dx;
      nextW = Math.max(minW, Math.min(1, rawW));
      nextH = (nextW * safeRatio) / aspect;
    }

    // Allow resizing freely all the way up to 100% of full page width and height
    if (nextW > 1) {
      nextW = 1;
      nextH = (nextW * safeRatio) / aspect;
    }
    if (nextH > 1) {
      nextH = 1;
      nextW = (nextH * aspect) / safeRatio;
    }
    if (nextW < minW) {
      nextW = minW;
      nextH = (nextW * safeRatio) / aspect;
    }
    if (nextH < minH) {
      nextH = minH;
      nextW = (nextH * aspect) / safeRatio;
    }

    let nextX = isWest
      ? startX + (startW - nextW)
      : isEast || isCorner
        ? startX
        : startX + (startW - nextW) / 2;
    let nextY = isNorth
      ? startY + (startH - nextH)
      : isSouth || isCorner
        ? startY
        : startY + (startH - nextH) / 2;

    nextX = Math.max(0, Math.min(1 - nextW, nextX));
    nextY = Math.max(0, Math.min(1 - nextH, nextY));

    return {
      ...box,
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
      xNorm: nextX,
      yNorm: nextY,
      wNorm: nextW,
      hNorm: nextH,
    };
  }

  let nextX = startX;
  let nextY = startY;
  let nextW = startW;
  let nextH = startH;

  if (isEast) {
    nextW = Math.max(minW, Math.min(1 - startX, startW + dx));
  } else if (isWest) {
    const maxShift = startW - minW;
    const clampedDx = Math.max(-startX, Math.min(maxShift, dx));
    nextX = startX + clampedDx;
    nextW = startW - clampedDx;
  }

  if (isSouth) {
    nextH = Math.max(minH, Math.min(1 - startY, startH + dy));
  } else if (isNorth) {
    const maxShift = startH - minH;
    const clampedDy = Math.max(-startY, Math.min(maxShift, dy));
    nextY = startY + clampedDy;
    nextH = startH - clampedDy;
  }

  const finalW = Math.max(minW, Math.min(1, nextW));
  const finalH = Math.max(minH, Math.min(1, nextH));
  const finalX = Math.max(0, Math.min(1 - finalW, nextX));
  const finalY = Math.max(0, Math.min(1 - finalH, nextY));

  return {
    ...box,
    x: finalX,
    y: finalY,
    width: finalW,
    height: finalH,
    xNorm: finalX,
    yNorm: finalY,
    wNorm: finalW,
    hNorm: finalH,
  };
}

/**
 * Legacy V2.7 corner-only locked-aspect resize helper (preserved for backward compatibility).
 */
export function resizeLockedAspectBox(box, handle, dx, pageRatio = 0.707) {
  return resizeObjectWith8Handles(box, handle, dx, 0, {
    lockAspect: true,
    pageRatio,
    minW: 0.06,
    minH: 0.025,
  });
}

export function duplicateAnnotation(item) {
  if (!item) return null;
  const cloned = {
    ...item,
    id: makeAnnotationId(item.type || 'ann'),
    locked: false,
    createdAt: Date.now(),
    ...(Array.isArray(item.points) ? { points: item.points.map((p) => ({ ...p })) } : {}),
    ...(Array.isArray(item.rects) ? { rects: item.rects.map((r) => ({ ...r })) } : {}),
  };
  return moveAnnotationByDelta(cloned, 0.028, 0.022);
}

/**
 * Single-source-of-truth DOM-geometric page resolver.
 * Queries all `[data-page-number]` elements inside `container` (or `document`),
 * measures each element's `getBoundingClientRect()`, and returns the page number
 * whose vertical range `[rect.top, rect.bottom]` contains `clientY` (or whose
 * vertical center is closest to `clientY`, handling page gaps seamlessly).
 */
export function resolvePageAtViewportPoint(clientY, container = null) {
  if (typeof document === 'undefined' || !Number.isFinite(clientY)) return null;
  const root = container && typeof container.querySelectorAll === 'function' ? container : document;
  const nodes = root.querySelectorAll('[data-page-number]');
  if (!nodes || nodes.length === 0) return null;

  let closestPage = null;
  let closestDist = Infinity;

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    const pNum = Number(node.getAttribute('data-page-number'));
    if (!Number.isFinite(pNum) || pNum < 1) continue;
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0 || rect.width <= 0) continue;

    // Pass 1: exact vertical containment wins immediately
    if (clientY >= rect.top && clientY <= rect.bottom) {
      return Math.floor(pNum);
    }

    // Pass 2: track nearest vertical center for page gaps / overscroll
    const centerY = rect.top + rect.height / 2;
    const dist = Math.abs(centerY - clientY);
    if (dist < closestDist) {
      closestDist = dist;
      closestPage = Math.floor(pNum);
    }
  }

  return closestPage;
}

/**
 * Computes the next strictly monotonic top-of-stack zIndex for a specific page
 * so any created, pasted, or cross-page transferred element always renders on top.
 */
export function getNextPageTopZIndex(annotations = [], pageNumber = 1) {
  const targetPage = Math.max(1, Number(pageNumber) || 1);
  let maxZ = 0;
  if (Array.isArray(annotations)) {
    for (let i = 0; i < annotations.length; i += 1) {
      const a = annotations[i];
      if (!a || (Number(a.pageNumber) || 1) !== targetPage) continue;
      const z = typeof a.zIndex === 'number' && Number.isFinite(a.zIndex) ? a.zIndex : i + 1;
      if (z > maxZ) maxZ = z;
    }
  }
  return maxZ + 1;
}

/**
 * Transfers an annotation/element onto `targetPageNumber`, converting its position cleanly
 * into `targetPageNumber`'s local normalized [0..1] coordinate space centered at
 * `(localCenterX, localCenterY)` and placing it at the top of the target page's layer stack.
 */
export function transferAnnotationToPage(
  item,
  targetPageNumber,
  localCenterX = 0.5,
  localCenterY = 0.5,
  targetTopZIndex = undefined
) {
  if (!item) return null;
  const targetPage = Math.max(1, Number(targetPageNumber) || 1);
  const cx = clamp01(Number.isFinite(localCenterX) ? localCenterX : 0.5);
  const cy = clamp01(Number.isFinite(localCenterY) ? localCenterY : 0.5);

  const { pageId: _omitPageId, page: _omitPage, ...restItem } = item;
  const base = {
    ...restItem,
    pageNumber: targetPage,
    ...(typeof targetTopZIndex === 'number' ? { zIndex: targetTopZIndex } : {}),
    updatedAt: Date.now(),
    ...(Array.isArray(item.points) ? { points: item.points.map((p) => ({ ...p })) } : {}),
    ...(Array.isArray(item.rects) ? { rects: item.rects.map((r) => ({ ...r })) } : {}),
  };

  if (base.type === 'note') {
    return {
      ...base,
      x: Math.max(0.03, Math.min(0.97, cx)),
      y: Math.max(0.03, Math.min(0.97, cy)),
    };
  }

  const bounds = getAnnotationBounds(base);
  if (bounds) {
    const currCx = bounds.x + bounds.width / 2;
    const currCy = bounds.y + bounds.height / 2;
    const moved = moveAnnotationByDelta(base, cx - currCx, cy - currCy);
    return normalizeAnnotationCoordinates({
      ...moved,
      pageNumber: targetPage,
      ...(typeof targetTopZIndex === 'number' ? { zIndex: targetTopZIndex } : {}),
    });
  }

  return normalizeAnnotationCoordinates(base);
}

/**
 * Prepares a copied clipboard object for pasting onto a target page (cross-page clipboard).
 */
export function prepareClipboardObjectForPage(
  item,
  targetPageNumber,
  { centerWithOffset = true, staggerIndex = 0 } = {}
) {
  if (!item) return null;
  const targetPage = Math.max(1, Number(targetPageNumber) || 1);
  // Strip any source page / pageId / identity metadata so paste NEVER targets or inherits the source page
  const {
    id: _omitId,
    page: _omitPage,
    pageId: _omitPageId,
    pageNumber: _omitPageNumber,
    locked: _omitLocked,
    createdAt: _omitCreatedAt,
    updatedAt: _omitUpdatedAt,
    ...visualProps
  } = item;

  const freshId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `${item.type || 'ann'}-${crypto.randomUUID()}`
      : makeAnnotationId(item.type || 'ann');

  const cloned = {
    ...visualProps,
    id: freshId,
    pageNumber: targetPage,
    locked: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...(Array.isArray(item.points) ? { points: item.points.map((p) => ({ ...p })) } : {}),
    ...(Array.isArray(item.rects) ? { rects: item.rects.map((r) => ({ ...r })) } : {}),
  };

  if (!centerWithOffset) {
    return cloned;
  }

  // Position near the center of the active page with a subtle +3% (+0.03, +0.03) offset
  const step = Math.max(0, Number(staggerIndex) || 0) % 5;
  const offsetX = 0.03 + step * 0.018;
  const offsetY = 0.03 + step * 0.015;
  const bounds = getAnnotationBounds(cloned);
  if (bounds) {
    const currCx = bounds.x + bounds.width / 2;
    const currCy = bounds.y + bounds.height / 2;
    const desiredCx = Math.min(0.88, 0.5 + offsetX);
    const desiredCy = Math.min(0.88, 0.5 + offsetY);
    return moveAnnotationByDelta(cloned, desiredCx - currCx, desiredCy - currCy);
  }
  return moveAnnotationByDelta(cloned, offsetX, offsetY);
}

/**
 * Reorders an annotation's layer ('forward' | 'backward') within its page and normalizes zIndex.
 */
export function reorderAnnotationLayer(annotations = [], id, direction = 'forward') {
  if (!Array.isArray(annotations) || !id) return annotations;
  const target = annotations.find((a) => a.id === id);
  if (!target) return annotations;

  const pageNum = Number(target.pageNumber) || 1;
  const onPage = annotations
    .filter((a) => (Number(a.pageNumber) || 1) === pageNum)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  const idx = onPage.findIndex((a) => a.id === id);
  if (idx === -1) return annotations;

  const nextIdx =
    direction === 'forward'
      ? Math.min(onPage.length - 1, idx + 1)
      : Math.max(0, idx - 1);

  if (nextIdx === idx) return annotations;

  const reordered = [...onPage];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(nextIdx, 0, moved);

  const zMap = new Map();
  reordered.forEach((item, i) => {
    zMap.set(item.id, i + 1);
  });

  return annotations.map((item) =>
    zMap.has(item.id) ? { ...item, zIndex: zMap.get(item.id) } : item
  );
}

/**
 * Clamps normalized crop box coordinates [0..1] ensuring a minimum 8% crop dimension.
 */
export function computeCroppedRectNorm({ x = 0, y = 0, width = 1, height = 1 } = {}) {
  const minSize = 0.08;
  const sx = clamp01(x);
  const sy = clamp01(y);
  const sw = Math.max(minSize, Math.min(1 - sx, Number(width) || 1));
  const sh = Math.max(minSize, Math.min(1 - sy, Number(height) || 1));
  return {
    x: Number(sx.toFixed(4)),
    y: Number(sy.toFixed(4)),
    width: Number(sw.toFixed(4)),
    height: Number(sh.toFixed(4)),
  };
}

/**
 * Normalizes non-destructive image crop insets `{ top, right, bottom, left }` in [0..0.85],
 * strictly guaranteeing `top + bottom <= 0.85` and `left + right <= 0.85` so dimensions never invert.
 */
export function normalizeCropInsets(crop) {
  if (!crop || typeof crop !== 'object') {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const maxSum = 0.85;
  let top = Math.max(0, Math.min(maxSum, Number(crop.top) || 0));
  let bottom = Math.max(0, Math.min(maxSum, Number(crop.bottom) || 0));
  let left = Math.max(0, Math.min(maxSum, Number(crop.left) || 0));
  let right = Math.max(0, Math.min(maxSum, Number(crop.right) || 0));

  if (top + bottom > maxSum) {
    const excess = top + bottom - maxSum;
    bottom = Math.max(0, bottom - excess);
  }
  if (left + right > maxSum) {
    const excess = left + right - maxSum;
    right = Math.max(0, right - excess);
  }

  return {
    top: Number(top.toFixed(4)),
    right: Number(right.toFixed(4)),
    bottom: Number(bottom.toFixed(4)),
    left: Number(left.toFixed(4)),
  };
}

/**
 * Non-destructive live crop from an edge midpoint handle ('n' | 's' | 'e' | 'w').
 * Adjusts the visible box frame on the page AND updates normalized `crop: { top, right, bottom, left }`
 * relative to the full uncropped image, preventing negative/inverted dimensions.
 */
export function computeImageEdgeCrop(item, handle, dx, dy) {
  if (!item || item.locked) return item;
  if (handle !== 'n' && handle !== 's' && handle !== 'e' && handle !== 'w') {
    return item;
  }

  const startCrop = normalizeCropInsets(item.crop);
  const visWFrac = Math.max(0.15, 1 - startCrop.left - startCrop.right);
  const visHFrac = Math.max(0.15, 1 - startCrop.top - startCrop.bottom);

  const startX = clamp01(item.x);
  const startY = clamp01(item.y);
  const startW = Math.max(0.04, Math.min(0.98, Number(item.width) || 0.24));
  const startH = Math.max(0.03, Math.min(0.98, Number(item.height) || 0.16));

  // Full uncropped image dimensions in normalized page space
  const fullW = startW / visWFrac;
  const fullH = startH / visHFrac;
  const minVisFrac = 0.15;

  let nextX = startX;
  let nextY = startY;
  let nextW = startW;
  let nextH = startH;
  const nextCrop = { ...startCrop };

  if (handle === 'w') {
    const deltaFrac = dx / Math.max(0.01, fullW);
    const clampedLeft = Math.max(0, Math.min(1 - startCrop.right - minVisFrac, startCrop.left + deltaFrac));
    const appliedDeltaFrac = clampedLeft - startCrop.left;
    const appliedDx = appliedDeltaFrac * fullW;
    nextCrop.left = Number(clampedLeft.toFixed(4));
    nextX = clamp01(startX + appliedDx);
    nextW = Math.max(0.03, startW - appliedDx);
  } else if (handle === 'e') {
    const deltaFrac = -dx / Math.max(0.01, fullW);
    const clampedRight = Math.max(0, Math.min(1 - startCrop.left - minVisFrac, startCrop.right + deltaFrac));
    const appliedDeltaFrac = clampedRight - startCrop.right;
    const appliedDw = appliedDeltaFrac * fullW;
    nextCrop.right = Number(clampedRight.toFixed(4));
    nextW = Math.max(0.03, Math.min(1 - startX, startW - appliedDw));
  } else if (handle === 'n') {
    const deltaFrac = dy / Math.max(0.01, fullH);
    const clampedTop = Math.max(0, Math.min(1 - startCrop.bottom - minVisFrac, startCrop.top + deltaFrac));
    const appliedDeltaFrac = clampedTop - startCrop.top;
    const appliedDy = appliedDeltaFrac * fullH;
    nextCrop.top = Number(clampedTop.toFixed(4));
    nextY = clamp01(startY + appliedDy);
    nextH = Math.max(0.025, startH - appliedDy);
  } else if (handle === 's') {
    const deltaFrac = -dy / Math.max(0.01, fullH);
    const clampedBottom = Math.max(0, Math.min(1 - startCrop.top - minVisFrac, startCrop.bottom + deltaFrac));
    const appliedDeltaFrac = clampedBottom - startCrop.bottom;
    const appliedDh = appliedDeltaFrac * fullH;
    nextCrop.bottom = Number(clampedBottom.toFixed(4));
    nextH = Math.max(0.025, Math.min(1 - startY, startH - appliedDh));
  }

  const clampedW = Math.max(0.03, Math.min(1, nextW));
  const clampedH = Math.max(0.025, Math.min(1, nextH));
  const clampedX = Math.max(0, Math.min(1 - clampedW, nextX));
  const clampedY = Math.max(0, Math.min(1 - clampedH, nextY));

  return {
    ...item,
    x: clampedX,
    y: clampedY,
    width: clampedW,
    height: clampedH,
    xNorm: clampedX,
    yNorm: clampedY,
    wNorm: clampedW,
    hNorm: clampedH,
    crop: normalizeCropInsets(nextCrop),
  };
}

// =========================================================================
// Per-Page "طبقات الصفحة" (Layers System) Helpers with Smart Ink Grouping
// =========================================================================

const SHAPE_LABELS_AR = {
  line: 'خط مستقيم',
  arrow: 'سهم',
  'double-arrow': 'سهم مزدوج',
  rect: 'مستطيل',
  ellipse: 'شكل بيضاوي',
  triangle: 'مثلث',
  callout: 'فقاعة شرح',
};

function deriveLayerLabelAr(item) {
  if (item?.label && String(item.label).trim()) return String(item.label).trim();
  if (!item) return 'عنصر';
  if (item.type === 'text') {
    const raw = String(item.text || '').replace(/\s+/g, ' ').trim();
    return raw ? `نص: ${raw.slice(0, 26)}${raw.length > 26 ? '…' : ''}` : 'نص: مربع نص';
  }
  if (item.type === 'image') return 'صورة مضافة';
  if (item.type === 'signature') return 'توقيع يدوي';
  if (item.type === 'stamp') {
    const preset = BUILTIN_STAMPS.find((s) => s.id === item.stampPresetId);
    return preset ? `ختم: ${preset.labelAr}` : 'ختم مخصص';
  }
  if (item.type === 'shape') {
    if (item.shapeKind === 'callout') {
      const raw = String(item.text || '').replace(/\s+/g, ' ').trim();
      return raw ? `شرح: ${raw.slice(0, 22)}${raw.length > 22 ? '…' : ''}` : 'فقاعة شرح';
    }
    return `شكل: ${SHAPE_LABELS_AR[item.shapeKind] || 'هندسي'}`;
  }
  if (item.type === 'note') {
    const raw = String(item.text || '').replace(/\s+/g, ' ').trim();
    return raw ? `ملاحظة: ${raw.slice(0, 22)}${raw.length > 22 ? '…' : ''}` : 'ملاحظة لاصقة';
  }
  if (item.type === 'markup') {
    const raw = String(item.text || '').replace(/\s+/g, ' ').trim();
    return raw ? `تحديد: ${raw.slice(0, 22)}${raw.length > 22 ? '…' : ''}` : 'تحديد نص';
  }
  return 'طبقة';
}

/**
 * Builds the layer panel display rows for a single page, sorted TOP-TO-BOTTOM
 * (highest zIndex first). Groups all freehand strokes on the page into one
 * virtual layer row (`INK_GROUP_LAYER_ID` = "طبقة الرسم الحر").
 */
export function buildPageLayerRows(pageAnnotations = []) {
  const list = Array.isArray(pageAnnotations) ? pageAnnotations.filter(Boolean) : [];
  const strokes = [];
  const rows = [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item.type === 'stroke') {
      strokes.push(item);
      continue;
    }
    rows.push({
      id: item.id,
      isInkGroup: false,
      type: item.type,
      item,
      zIndex: Number.isFinite(Number(item.zIndex)) ? Number(item.zIndex) : i,
      visible: item.visible !== false,
      locked: Boolean(item.locked),
      label: deriveLayerLabelAr(item),
    });
  }

  if (strokes.length > 0) {
    const groupZ = Math.max(
      ...strokes.map((s, idx) => (Number.isFinite(Number(s.zIndex)) ? Number(s.zIndex) : idx))
    );
    rows.push({
      id: INK_GROUP_LAYER_ID,
      isInkGroup: true,
      type: 'ink-group',
      strokeIds: strokes.map((s) => s.id),
      count: strokes.length,
      zIndex: groupZ,
      visible: strokes.some((s) => s.visible !== false),
      locked: strokes.every((s) => Boolean(s.locked)),
      label: 'طبقة الرسم الحر',
    });
  }

  // Top-most rendered layer appears first in the Layers Bottom Sheet
  rows.sort((a, b) => b.zIndex - a.zIndex);
  return rows;
}

/**
 * Toggles `visible` or `locked` for either an individual annotation row or the virtual ink group on a page.
 */
export function togglePageLayerRowProp(annotations = [], pageNumber, rowId, propName) {
  if (!Array.isArray(annotations) || !rowId) return annotations;
  const targetPage = Math.max(1, Number(pageNumber) || 1);

  if (rowId === INK_GROUP_LAYER_ID) {
    const strokesOnPage = annotations.filter(
      (a) => a && a.type === 'stroke' && (Number(a.pageNumber) || 1) === targetPage
    );
    if (strokesOnPage.length === 0) return annotations;
    const nextValue =
      propName === 'visible'
        ? !strokesOnPage.some((s) => s.visible !== false)
        : !strokesOnPage.every((s) => Boolean(s.locked));
    return annotations.map((item) => {
      if (item && item.type === 'stroke' && (Number(item.pageNumber) || 1) === targetPage) {
        return { ...item, [propName]: nextValue };
      }
      return item;
    });
  }

  return annotations.map((item) => {
    if (!item || item.id !== rowId) return item;
    const current = propName === 'visible' ? item.visible !== false : Boolean(item.locked);
    return { ...item, [propName]: !current };
  });
}

/**
 * Moves a layer row (single annotation or virtual ink group) up (higher zIndex / in front)
 * or down (lower zIndex / behind) within `pageNumber`, assigning clean contiguous zIndex values.
 */
export function reorderPageLayerRow(annotations = [], pageNumber, rowId, direction = 'up') {
  if (!Array.isArray(annotations) || !rowId) return annotations;
  const targetPage = Math.max(1, Number(pageNumber) || 1);
  const onPage = annotations.filter((a) => a && (Number(a.pageNumber) || 1) === targetPage);
  if (onPage.length <= 1) return annotations;

  // Build rows in ASCENDING zIndex order (bottom -> top)
  const rowsAsc = buildPageLayerRows(onPage).reverse();
  const idx = rowsAsc.findIndex((r) => r.id === rowId);
  if (idx === -1) return annotations;

  const nextIdx =
    direction === 'up'
      ? Math.min(rowsAsc.length - 1, idx + 1)
      : Math.max(0, idx - 1);
  if (nextIdx === idx) return annotations;

  const reordered = [...rowsAsc];
  const [moved] = reordered.splice(idx, 1);
  reordered.splice(nextIdx, 0, moved);

  const zMap = new Map();
  let zCursor = 1;
  const strokesSorted = onPage
    .filter((a) => a.type === 'stroke')
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  for (const row of reordered) {
    if (row.isInkGroup) {
      for (const s of strokesSorted) {
        zMap.set(s.id, zCursor);
        zCursor += 1;
      }
    } else {
      zMap.set(row.id, zCursor);
      zCursor += 1;
    }
  }

  return annotations.map((item) =>
    item && zMap.has(item.id) ? { ...item, zIndex: zMap.get(item.id) } : item
  );
}

/**
 * Deletes an individual annotation row or the entire virtual ink group on `pageNumber`.
 */
export function deletePageLayerRow(annotations = [], pageNumber, rowId) {
  if (!Array.isArray(annotations) || !rowId) return annotations;
  const targetPage = Math.max(1, Number(pageNumber) || 1);
  if (rowId === INK_GROUP_LAYER_ID) {
    return annotations.filter(
      (a) => !(a && a.type === 'stroke' && (Number(a.pageNumber) || 1) === targetPage)
    );
  }
  return annotations.filter((a) => a && a.id !== rowId);
}

/**
 * Moves or copies an individual layer or the virtual ink group from `sourcePage` to `targetPage`,
 * preserving exact normalized page-local coordinates and dimensions.
 */
export function moveOrCopyLayerToPage(
  annotations = [],
  { sourcePage, rowId, targetPage, totalPages = 9999, copy = false } = {}
) {
  if (!Array.isArray(annotations) || !rowId) return annotations;
  const srcPage = Math.max(1, Number(sourcePage) || 1);
  const dstPage = Math.max(1, Math.min(Math.max(1, Number(totalPages) || 9999), Math.round(Number(targetPage) || srcPage)));
  if (!copy && dstPage === srcPage) return annotations;

  const isGroup = rowId === INK_GROUP_LAYER_ID;
  const matching = annotations.filter((a) => {
    if (!a) return false;
    if (isGroup) return a.type === 'stroke' && (Number(a.pageNumber) || 1) === srcPage;
    return a.id === rowId;
  });
  if (matching.length === 0) return annotations;

  const maxTargetZ = annotations.reduce((acc, a) => {
    if (!a || (Number(a.pageNumber) || 1) !== dstPage) return acc;
    return Math.max(acc, Number.isFinite(Number(a.zIndex)) ? Number(a.zIndex) : 0);
  }, 0);

  if (copy) {
    const clones = matching.map((item, idx) => {
      const { pageId: _omitPageId, page: _omitPage, ...cleanItem } = item;
      return normalizeAnnotationCoordinates({
        ...cleanItem,
        id: makeAnnotationId(item.type || 'ann'),
        pageNumber: dstPage,
        zIndex: maxTargetZ + 1 + idx,
        createdAt: Date.now(),
        ...(Array.isArray(item.points) ? { points: item.points.map((p) => ({ ...p })) } : {}),
        ...(Array.isArray(item.rects) ? { rects: item.rects.map((r) => ({ ...r })) } : {}),
      });
    });
    return [...annotations, ...clones];
  }

  const moveIds = new Set(matching.map((m) => m.id));
  let offset = 1;
  return annotations.map((item) => {
    if (!item || !moveIds.has(item.id)) return item;
    const { pageId: _omitPageId, page: _omitPage, ...cleanItem } = item;
    const moved = normalizeAnnotationCoordinates({
      ...cleanItem,
      pageNumber: dstPage,
      zIndex: maxTargetZ + offset,
    });
    offset += 1;
    return moved;
  });
}

/**
 * Smart Stylus & Palm Rejection filter for PointerEvents:
 * - When `stylusOnlyMode` is enabled: rejects any non-'pen' pointer (mouse still works on desktop only if allowMouse=true, touch is always bypassed for panning/zooming).
 * - Even when `stylusOnlyMode` is off: ignores obvious palm contacts (`pointerType === 'touch'` with `width > 25 || height > 25`).
 */
export function shouldIgnorePalmPointer(
  eventLike,
  { stylusOnlyMode = false, activePenDetected = false } = {}
) {
  if (!eventLike) return true;
  const pType = String(eventLike.pointerType || 'mouse').toLowerCase();

  if (stylusOnlyMode) {
    // Allow pen (and desktop mouse when testing on desktop without touch), strictly reject touch
    if (pType === 'touch') return true;
    return pType !== 'pen' && pType !== 'mouse';
  }

  if (pType === 'touch') {
    if (activePenDetected) return true;
    const w = Number(eventLike.width) || 0;
    const h = Number(eventLike.height) || 0;
    if (w > 25 || h > 25) return true;
  }

  return false;
}

/**
 * Maps a normalized Arabic/English query onto exact `[start, end)` character ranges inside `rawText`
 * (handling Arabic diacritics/tashkeel and Alef/Yeh/Teh-Marbuta equivalence accurately)
 * so PDF search highlights ONLY the matched substring/word, NEVER the entire line span.
 */
export function findExactMatchRanges(rawText, normalizedQuery) {
  const src = String(rawText || '');
  const query = String(normalizedQuery || '').trim();
  if (!src || !query) return [];

  // Build normalized string alongside an index map back to rawText character indices
  const normChars = [];
  const rawIndices = [];
  let prevWasSpace = false;

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    // Skip Arabic tashkeel diacritics (preserve mapping on base characters)
    if (/[\u064B-\u065F\u0670]/.test(ch)) {
      continue;
    }
    if (/\s/.test(ch)) {
      if (normChars.length === 0 || prevWasSpace) continue;
      prevWasSpace = true;
      normChars.push(' ');
      rawIndices.push(i);
      continue;
    }
    prevWasSpace = false;
    let mapped = ch.toLowerCase();
    if (mapped === 'أ' || mapped === 'إ' || mapped === 'آ') mapped = 'ا';
    else if (mapped === 'ى') mapped = 'ي';
    else if (mapped === 'ة') mapped = 'ه';
    normChars.push(mapped);
    rawIndices.push(i);
  }

  // Trim trailing space
  while (normChars.length > 0 && normChars[normChars.length - 1] === ' ') {
    normChars.pop();
    rawIndices.pop();
  }

  const normStr = normChars.join('');
  if (!normStr) return [];

  const ranges = [];
  let from = 0;
  while (from <= normStr.length - query.length) {
    const idx = normStr.indexOf(query, from);
    if (idx === -1) break;
    const rawStart = rawIndices[idx];
    const lastNormIdx = idx + query.length - 1;
    let rawEnd = rawIndices[lastNormIdx] + 1;
    // Include any trailing diacritics attached to the final matched character
    while (rawEnd < src.length && /[\u064B-\u065F\u0670]/.test(src[rawEnd])) {
      rawEnd += 1;
    }
    ranges.push({ start: rawStart, end: rawEnd });
    from = idx + Math.max(1, query.length);
  }

  return ranges;
}

// =========================================================================
// Pure Per-Document 10-Step Ring-Buffer Undo / Redo Stack (Reading & Edit)
// Supports both unified `{ annotations, bookmarks }` snapshots and plain arrays.
// =========================================================================

function cloneHistoryValue(val) {
  if (Array.isArray(val)) return val;
  if (val && typeof val === 'object') {
    return {
      ...val,
      annotations: Array.isArray(val.annotations) ? val.annotations : [],
      bookmarks: Array.isArray(val.bookmarks) ? val.bookmarks : [],
    };
  }
  return [];
}

export function createHistoryState(initialPresent = []) {
  return {
    past: [],
    present: cloneHistoryValue(initialPresent),
    future: [],
  };
}

export function pushHistorySnapshot(state, nextPresent) {
  const prevPast = Array.isArray(state?.past) ? state.past : [];
  const nextPast = [...prevPast, state?.present ?? []].slice(-MAX_HISTORY);
  return {
    past: nextPast,
    present: cloneHistoryValue(nextPresent),
    future: [],
  };
}

export function undoHistory(state) {
  if (!state || !Array.isArray(state.past) || state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: cloneHistoryValue(previous),
    future: [state.present, ...(state.future || [])].slice(0, MAX_HISTORY),
  };
}

export function redoHistory(state) {
  if (!state || !Array.isArray(state.future) || state.future.length === 0) {
    return state;
  }
  const next = state.future[0];
  return {
    past: [...(state.past || []), state.present].slice(-MAX_HISTORY),
    present: cloneHistoryValue(next),
    future: state.future.slice(1),
  };
}
