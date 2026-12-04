import React from 'react';

const PAGE_REF_X = [0.05, 0.5, 0.95];
const PAGE_REF_Y = [0.05, 0.5, 0.95];

export const EMPTY_SMART_GUIDES = {
  pageLines: [],
  elementLines: [],
  anchorDots: [],
  spacingIndicators: [],
};

function getBoxEdges(b) {
  const x = Number(b.x) || 0;
  const y = Number(b.y) || 0;
  const w = Math.max(0.01, Number(b.width) || 0.05);
  const h = Math.max(0.01, Number(b.height) || 0.03);
  return {
    left: x,
    centerX: x + w / 2,
    right: x + w,
    top: y,
    middleY: y + h / 2,
    bottom: y + h,
    width: w,
    height: h,
  };
}

/**
 * Pure 60fps magnetic snapping & smart guide calculator.
 * Operates strictly in page-local normalized [0..1] coordinates with screen-pixel threshold (default 7px).
 * - Page reference lines (#E11D48): vertical center (0.5), horizontal center (0.5), 5% safe margins (0.05, 0.95).
 * - Element-to-element hidden alignment lines (#38BDF8 + 3px anchor dots): all 6 axes (Left, CenterX, Right, Top, MiddleY, Bottom).
 * - Equal-spacing indicators when 3+ visible elements share equal gaps along an axis.
 */
export function computeSmartSnapAndGuides({
  activeBox,
  siblings = [],
  pageWidth = 800,
  pageHeight = 1131,
  mode = 'drag',
  handle = null,
  snapThresholdPx = 7,
  enabled = true,
}) {
  if (!activeBox) {
    return { box: activeBox, snappedX: false, snappedY: false, guides: EMPTY_SMART_GUIDES };
  }

  const safeW = Math.max(1, Number(pageWidth) || 800);
  const safeH = Math.max(1, Number(pageHeight) || 1131);
  const tolX = snapThresholdPx / safeW;
  const tolY = snapThresholdPx / safeH;

  let nextX = Math.max(0, Math.min(1, Number(activeBox.x) || 0));
  let nextY = Math.max(0, Math.min(1, Number(activeBox.y) || 0));
  let nextW = Math.max(0.02, Math.min(1, Number(activeBox.width) || 0.1));
  let nextH = Math.max(0.02, Math.min(1, Number(activeBox.height) || 0.05));

  if (!enabled) {
    return {
      box: {
        x: Math.max(0, Math.min(1 - nextW, nextX)),
        y: Math.max(0, Math.min(1 - nextH, nextY)),
        width: nextW,
        height: nextH,
      },
      snappedX: false,
      snappedY: false,
      guides: EMPTY_SMART_GUIDES,
    };
  }

  const isResize = mode === 'resize' && Boolean(handle);
  const activeWest = isResize && (handle === 'w' || handle === 'nw' || handle === 'sw');
  const activeEast = isResize && (handle === 'e' || handle === 'ne' || handle === 'se');
  const activeNorth = isResize && (handle === 'n' || handle === 'nw' || handle === 'ne');
  const activeSouth = isResize && (handle === 's' || handle === 'sw' || handle === 'se');

  const cur = getBoxEdges({ x: nextX, y: nextY, width: nextW, height: nextH });
  const sibEdges = (Array.isArray(siblings) ? siblings : []).map((s) => getBoxEdges(s));

  // Build candidate X targets
  const xTargets = [];
  for (const px of PAGE_REF_X) {
    xTargets.push({ value: px, source: 'page' });
  }
  for (const s of sibEdges) {
    xTargets.push({ value: s.left, source: 'element' });
    xTargets.push({ value: s.centerX, source: 'element' });
    xTargets.push({ value: s.right, source: 'element' });
  }

  // Build candidate Y targets
  const yTargets = [];
  for (const py of PAGE_REF_Y) {
    yTargets.push({ value: py, source: 'page' });
  }
  for (const s of sibEdges) {
    yTargets.push({ value: s.top, source: 'element' });
    yTargets.push({ value: s.middleY, source: 'element' });
    yTargets.push({ value: s.bottom, source: 'element' });
  }

  // Which active anchors can snap along X & Y
  const xAnchors = isResize
    ? [
        ...(activeWest ? [{ key: 'left', val: cur.left }] : []),
        ...(activeEast ? [{ key: 'right', val: cur.right }] : []),
      ]
    : [
        { key: 'left', val: cur.left },
        { key: 'centerX', val: cur.centerX },
        { key: 'right', val: cur.right },
      ];

  const yAnchors = isResize
    ? [
        ...(activeNorth ? [{ key: 'top', val: cur.top }] : []),
        ...(activeSouth ? [{ key: 'bottom', val: cur.bottom }] : []),
      ]
    : [
        { key: 'top', val: cur.top },
        { key: 'middleY', val: cur.middleY },
        { key: 'bottom', val: cur.bottom },
      ];

  // Find closest X snap
  let bestX = null;
  for (const anchor of xAnchors) {
    for (const target of xTargets) {
      const dist = Math.abs(target.value - anchor.val);
      if (dist <= tolX && (!bestX || dist < bestX.dist)) {
        bestX = { dist, delta: target.value - anchor.val, anchorKey: anchor.key, targetVal: target.value };
      }
    }
  }

  // Find closest Y snap
  let bestY = null;
  for (const anchor of yAnchors) {
    for (const target of yTargets) {
      const dist = Math.abs(target.value - anchor.val);
      if (dist <= tolY && (!bestY || dist < bestY.dist)) {
        bestY = { dist, delta: target.value - anchor.val, anchorKey: anchor.key, targetVal: target.value };
      }
    }
  }

  let snappedX = false;
  let snappedY = false;

  if (bestX) {
    if (!isResize) {
      nextX = Math.max(0, Math.min(1 - nextW, nextX + bestX.delta));
      snappedX = true;
    } else if (bestX.anchorKey === 'left') {
      const rightEdge = nextX + nextW;
      const candidateX = Math.max(0, Math.min(rightEdge - 0.03, bestX.targetVal));
      nextW = rightEdge - candidateX;
      nextX = candidateX;
      snappedX = true;
    } else if (bestX.anchorKey === 'right') {
      const candidateW = Math.max(0.03, Math.min(1 - nextX, bestX.targetVal - nextX));
      nextW = candidateW;
      snappedX = true;
    }
  }

  if (bestY) {
    if (!isResize) {
      nextY = Math.max(0, Math.min(1 - nextH, nextY + bestY.delta));
      snappedY = true;
    } else if (bestY.anchorKey === 'top') {
      const bottomEdge = nextY + nextH;
      const candidateY = Math.max(0, Math.min(bottomEdge - 0.025, bestY.targetVal));
      nextH = bottomEdge - candidateY;
      nextY = candidateY;
      snappedY = true;
    } else if (bestY.anchorKey === 'bottom') {
      const candidateH = Math.max(0.025, Math.min(1 - nextY, bestY.targetVal - nextY));
      nextH = candidateH;
      snappedY = true;
    }
  }

  // Equal-spacing magnetic snap when dragging between 2+ siblings
  if (!isResize && sibEdges.length >= 2) {
    if (!snappedX) {
      const horizBand = sibEdges.filter(
        (s) => Math.min(s.bottom, nextY + nextH) - Math.max(s.top, nextY) > -0.04
      );
      const leftSibs = horizBand.filter((s) => s.right <= nextX + 0.01).sort((a, b) => b.right - a.right);
      const rightSibs = horizBand.filter((s) => s.left >= nextX + nextW - 0.01).sort((a, b) => a.left - b.left);
      if (leftSibs.length > 0 && rightSibs.length > 0) {
        const lSib = leftSibs[0];
        const rSib = rightSibs[0];
        const freeSpace = rSib.left - lSib.right - nextW;
        if (freeSpace >= 0.004) {
          const equalX = lSib.right + freeSpace / 2;
          if (Math.abs(equalX - nextX) <= tolX) {
            nextX = Math.max(0, Math.min(1 - nextW, equalX));
            snappedX = true;
          }
        }
      }
    }

    if (!snappedY) {
      const vertBand = sibEdges.filter(
        (s) => Math.min(s.right, nextX + nextW) - Math.max(s.left, nextX) > -0.04
      );
      const topSibs = vertBand.filter((s) => s.bottom <= nextY + 0.01).sort((a, b) => b.bottom - a.bottom);
      const botSibs = vertBand.filter((s) => s.top >= nextY + nextH - 0.01).sort((a, b) => a.top - b.top);
      if (topSibs.length > 0 && botSibs.length > 0) {
        const tSib = topSibs[0];
        const bSib = botSibs[0];
        const freeSpace = bSib.top - tSib.bottom - nextH;
        if (freeSpace >= 0.004) {
          const equalY = tSib.bottom + freeSpace / 2;
          if (Math.abs(equalY - nextY) <= tolY) {
            nextY = Math.max(0, Math.min(1 - nextH, equalY));
            snappedY = true;
          }
        }
      }
    }
  }

  // Clamp strictly inside [0, 1] page bounds
  nextW = Math.max(0.025, Math.min(1, nextW));
  nextH = Math.max(0.02, Math.min(1, nextH));
  nextX = Math.max(0, Math.min(1 - nextW, nextX));
  nextY = Math.max(0, Math.min(1 - nextH, nextY));

  const finalEdges = getBoxEdges({ x: nextX, y: nextY, width: nextW, height: nextH });
  const epsX = Math.max(0.0012, 1.2 / safeW);
  const epsY = Math.max(0.0012, 1.2 / safeH);

  const pageLines = [];
  const elementLines = [];
  const anchorDots = [];
  const spacingIndicators = [];

  // Collect matched Page Reference Lines (crimson #E11D48)
  const finalXPoints = [finalEdges.left, finalEdges.centerX, finalEdges.right];
  for (const px of PAGE_REF_X) {
    if (finalXPoints.some((v) => Math.abs(v - px) <= epsX)) {
      pageLines.push({ axis: 'x', pos: px });
    }
  }
  const finalYPoints = [finalEdges.top, finalEdges.middleY, finalEdges.bottom];
  for (const py of PAGE_REF_Y) {
    if (finalYPoints.some((v) => Math.abs(v - py) <= epsY)) {
      pageLines.push({ axis: 'y', pos: py });
    }
  }

  // Collect matched Element-to-Element Hidden Alignment Lines (cyan #38BDF8 + 3px anchor dots)
  const seenElemX = new Set();
  for (const xVal of finalXPoints) {
    const key = xVal.toFixed(4);
    if (seenElemX.has(key)) continue;
    const matchedSibs = sibEdges.filter(
      (s) =>
        Math.abs(s.left - xVal) <= epsX ||
        Math.abs(s.centerX - xVal) <= epsX ||
        Math.abs(s.right - xVal) <= epsX
    );
    if (matchedSibs.length > 0) {
      seenElemX.add(key);
      let minY = finalEdges.top;
      let maxY = finalEdges.bottom;
      anchorDots.push({ x: xVal, y: finalEdges.middleY });
      for (const s of matchedSibs) {
        if (s.top < minY) minY = s.top;
        if (s.bottom > maxY) maxY = s.bottom;
        anchorDots.push({ x: xVal, y: s.middleY });
      }
      elementLines.push({
        axis: 'x',
        x1: xVal,
        y1: minY,
        x2: xVal,
        y2: maxY,
      });
    }
  }

  const seenElemY = new Set();
  for (const yVal of finalYPoints) {
    const key = yVal.toFixed(4);
    if (seenElemY.has(key)) continue;
    const matchedSibs = sibEdges.filter(
      (s) =>
        Math.abs(s.top - yVal) <= epsY ||
        Math.abs(s.middleY - yVal) <= epsY ||
        Math.abs(s.bottom - yVal) <= epsY
    );
    if (matchedSibs.length > 0) {
      seenElemY.add(key);
      let minX = finalEdges.left;
      let maxX = finalEdges.right;
      anchorDots.push({ x: finalEdges.centerX, y: yVal });
      for (const s of matchedSibs) {
        if (s.left < minX) minX = s.left;
        if (s.right > maxX) maxX = s.right;
        anchorDots.push({ x: s.centerX, y: yVal });
      }
      elementLines.push({
        axis: 'y',
        x1: minX,
        y1: yVal,
        x2: maxX,
        y2: yVal,
      });
    }
  }

  // Collect Equal-Spacing Distance Indicators when 3+ elements share equal gaps along an axis
  const spacingEpsX = Math.max(0.003, 2.5 / safeW);
  const spacingEpsY = Math.max(0.003, 2.5 / safeH);

  // Horizontal equal-spacing chain
  const horizChain = [
    finalEdges,
    ...sibEdges.filter(
      (s) => Math.min(s.bottom, finalEdges.bottom) - Math.max(s.top, finalEdges.top) > -0.02
    ),
  ].sort((a, b) => a.left - b.left);

  if (horizChain.length >= 3) {
    const gaps = [];
    for (let i = 0; i < horizChain.length - 1; i += 1) {
      const g = horizChain[i + 1].left - horizChain[i].right;
      gaps.push({
        gap: g,
        from: horizChain[i].right,
        to: horizChain[i + 1].left,
        midY:
          (Math.max(horizChain[i].top, horizChain[i + 1].top) +
            Math.min(horizChain[i].bottom, horizChain[i + 1].bottom)) /
            2 || finalEdges.middleY,
      });
    }
    for (let i = 0; i < gaps.length - 1; i += 1) {
      if (gaps[i].gap > 0.004 && gaps[i + 1].gap > 0.004 && Math.abs(gaps[i].gap - gaps[i + 1].gap) <= spacingEpsX) {
        const pxLabel = Math.round(((gaps[i].gap + gaps[i + 1].gap) / 2) * safeW);
        spacingIndicators.push(
          { axis: 'x', x1: gaps[i].from, x2: gaps[i].to, y: gaps[i].midY, pxLabel },
          { axis: 'x', x1: gaps[i + 1].from, x2: gaps[i + 1].to, y: gaps[i + 1].midY, pxLabel }
        );
      }
    }
  }

  // Vertical equal-spacing chain
  const vertChain = [
    finalEdges,
    ...sibEdges.filter(
      (s) => Math.min(s.right, finalEdges.right) - Math.max(s.left, finalEdges.left) > -0.02
    ),
  ].sort((a, b) => a.top - b.top);

  if (vertChain.length >= 3) {
    const gaps = [];
    for (let i = 0; i < vertChain.length - 1; i += 1) {
      const g = vertChain[i + 1].top - vertChain[i].bottom;
      gaps.push({
        gap: g,
        from: vertChain[i].bottom,
        to: vertChain[i + 1].top,
        midX:
          (Math.max(vertChain[i].left, vertChain[i + 1].left) +
            Math.min(vertChain[i].right, vertChain[i + 1].right)) /
            2 || finalEdges.centerX,
      });
    }
    for (let i = 0; i < gaps.length - 1; i += 1) {
      if (gaps[i].gap > 0.004 && gaps[i + 1].gap > 0.004 && Math.abs(gaps[i].gap - gaps[i + 1].gap) <= spacingEpsY) {
        const pxLabel = Math.round(((gaps[i].gap + gaps[i + 1].gap) / 2) * safeH);
        spacingIndicators.push(
          { axis: 'y', y1: gaps[i].from, y2: gaps[i].to, x: gaps[i].midX, pxLabel },
          { axis: 'y', y1: gaps[i + 1].from, y2: gaps[i + 1].to, x: gaps[i + 1].midX, pxLabel }
        );
      }
    }
  }

  return {
    box: { x: nextX, y: nextY, width: nextW, height: nextH },
    snappedX,
    snappedY,
    guides: {
      pageLines,
      elementLines,
      anchorDots,
      spacingIndicators,
    },
  };
}

/**
 * Lightweight pointer-events-none SVG overlay rendered ONLY while actively dragging or resizing an element.
 * Never persisted or exported.
 */
export default function SmartGuidesOverlay({ width = 0, height = 0, guides = null }) {
  if (!guides || width <= 0 || height <= 0) return null;
  const {
    pageLines = [],
    elementLines = [],
    anchorDots = [],
    spacingIndicators = [],
  } = guides;

  if (
    pageLines.length === 0 &&
    elementLines.length === 0 &&
    spacingIndicators.length === 0
  ) {
    return null;
  }

  return (
    <svg
      data-testid="smart-guides-overlay"
      className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
      style={{ zIndex: 999 }}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
    >
      {/* Page Reference Lines (Crimson #E11D48, dashed 4 4) */}
      {pageLines.map((line, i) =>
        line.axis === 'x' ? (
          <line
            key={`pg-x-${i}`}
            x1={line.pos * width}
            y1={0}
            x2={line.pos * width}
            y2={height}
            stroke="#E11D48"
            strokeWidth={1.25}
            strokeDasharray="4 4"
            strokeOpacity={0.92}
          />
        ) : (
          <line
            key={`pg-y-${i}`}
            x1={0}
            y1={line.pos * height}
            x2={width}
            y2={line.pos * height}
            stroke="#E11D48"
            strokeWidth={1.25}
            strokeDasharray="4 4"
            strokeOpacity={0.92}
          />
        )
      )}

      {/* Element-to-Element Hidden Alignment Lines (Cyan #38BDF8, dashed 4 4) */}
      {elementLines.map((line, i) => (
        <line
          key={`el-line-${i}`}
          x1={line.x1 * width}
          y1={line.y1 * height}
          x2={line.x2 * width}
          y2={line.y2 * height}
          stroke="#38BDF8"
          strokeWidth={1.25}
          strokeDasharray="4 4"
          strokeOpacity={0.95}
        />
      ))}

      {/* 3px Filled Anchor Dots at Matched Edges */}
      {anchorDots.map((dot, i) => (
        <circle
          key={`el-dot-${i}`}
          cx={dot.x * width}
          cy={dot.y * height}
          r={3}
          fill="#38BDF8"
          stroke="#0A0A0A"
          strokeWidth={0.75}
        />
      ))}

      {/* Equal-Spacing Distance Indicators */}
      {spacingIndicators.map((sp, i) => {
        if (sp.axis === 'x') {
          const x1 = sp.x1 * width;
          const x2 = sp.x2 * width;
          const y = sp.y * height;
          const midX = (x1 + x2) / 2;
          return (
            <g key={`sp-x-${i}`}>
              <line x1={x1} y1={y} x2={x2} y2={y} stroke="#38BDF8" strokeWidth={1.25} />
              <line x1={x1} y1={y - 4} x2={x1} y2={y + 4} stroke="#38BDF8" strokeWidth={1.25} />
              <line x1={x2} y1={y - 4} x2={x2} y2={y + 4} stroke="#38BDF8" strokeWidth={1.25} />
              {x2 - x1 >= 22 && (
                <g transform={`translate(${midX}, ${y - 10})`}>
                  <rect x={-13} y={-7} width={26} height={14} rx={4} fill="#0A0A0C" stroke="#38BDF8" strokeWidth={0.8} />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fill="#38BDF8"
                    fontSize={8.5}
                    fontWeight="700"
                    fontFamily="sans-serif"
                  >
                    {sp.pxLabel}
                  </text>
                </g>
              )}
            </g>
          );
        }
        const y1 = sp.y1 * height;
        const y2 = sp.y2 * height;
        const x = sp.x * width;
        const midY = (y1 + y2) / 2;
        return (
          <g key={`sp-y-${i}`}>
            <line x1={x} y1={y1} x2={x} y2={y2} stroke="#38BDF8" strokeWidth={1.25} />
            <line x1={x - 4} y1={y1} x2={x + 4} y2={y1} stroke="#38BDF8" strokeWidth={1.25} />
            <line x1={x - 4} y1={y2} x2={x + 4} y2={y2} stroke="#38BDF8" strokeWidth={1.25} />
            {y2 - y1 >= 22 && (
              <g transform={`translate(${x + 15}, ${midY})`}>
                <rect x={-13} y={-7} width={26} height={14} rx={4} fill="#0A0A0C" stroke="#38BDF8" strokeWidth={0.8} />
                <text
                  x={0}
                  y={3}
                  textAnchor="middle"
                  fill="#38BDF8"
                  fontSize={8.5}
                  fontWeight="700"
                  fontFamily="sans-serif"
                >
                  {sp.pxLabel}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
