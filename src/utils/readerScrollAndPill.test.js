import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BOTTOM_PAGE_PILL_IDLE_MS,
  READER_PAGE_RENDER_DEBOUNCE_MS,
  READER_SCROLL_SETTLE_MS,
  computeBottomPillOffsetPx,
  computeVisiblePageWindow,
} from './readerViewportEngine.js';

const ROOT = process.cwd();

test('computeVisiblePageWindow windows 50-page PDF strictly around viewport with ±2 buffer', () => {
  const pageRefsMap = new Map();
  for (let p = 1; p <= 50; p += 1) {
    pageRefsMap.set(p, { offsetTop: (p - 1) * 900, offsetHeight: 880 });
  }

  // Viewport showing page 1 (scrollTop = 0, height = 800) -> 1..3
  const atStart = computeVisiblePageWindow({
    pageRefsMap,
    pageCount: 50,
    scrollTop: 0,
    clientHeight: 800,
    buffer: 2,
  });
  assert.deepEqual([...atStart.pages], [1, 2, 3]);

  // Viewport inside page 20 only (17150..17950) -> 18..22
  const onPage20 = computeVisiblePageWindow({
    pageRefsMap,
    pageCount: 50,
    scrollTop: 19 * 900 + 50,
    clientHeight: 800,
    buffer: 2,
  });
  assert.deepEqual([...onPage20.pages], [18, 19, 20, 21, 22]);

  // Viewport spanning pages 20..21 (17600..18400) -> 18..23
  const inMiddle = computeVisiblePageWindow({
    pageRefsMap,
    pageCount: 50,
    scrollTop: 19 * 900 + 500,
    clientHeight: 800,
    buffer: 2,
  });
  assert.deepEqual([...inMiddle.pages], [18, 19, 20, 21, 22, 23]);

  // Viewport at page 50 -> 48..50
  const atEnd = computeVisiblePageWindow({
    pageRefsMap,
    pageCount: 50,
    scrollTop: 49 * 900,
    clientHeight: 800,
    buffer: 2,
  });
  assert.deepEqual([...atEnd.pages], [48, 49, 50]);
});

test('computeBottomPillOffsetPx syncs vertical translation with bottom toolbar visibility', () => {
  assert.equal(BOTTOM_PAGE_PILL_IDLE_MS, 2000);
  assert.equal(READER_PAGE_RENDER_DEBOUNCE_MS, 120);
  assert.equal(READER_SCROLL_SETTLE_MS, 120);

  assert.equal(
    computeBottomPillOffsetPx({
      isToolbarVisible: false,
      toolbarHeight: 64,
      baseEdgePx: 16,
      gapAboveToolbarPx: 12,
    }),
    0
  );

  // When toolbar height is 64px, resting 12px above toolbar (76px from bottom) from 16px base = -60px
  assert.equal(
    computeBottomPillOffsetPx({
      isToolbarVisible: true,
      toolbarHeight: 64,
      baseEdgePx: 16,
      gapAboveToolbarPx: 12,
    }),
    -60
  );
});

test('Reader components enforce native passive inertial scrolling, drag-only side badge, and Xodo bottom pill', () => {
  const readerSrc = fs.readFileSync(path.join(ROOT, 'src/components/reader/FocusPdfReader.jsx'), 'utf8');
  // No non-passive touchmove or touchstart blocking compositor momentum
  assert.ok(!readerSrc.includes("addEventListener('touchmove', onTouchMove, { passive: false })"));
  assert.ok(!readerSrc.includes("addEventListener('touchstart', onTouchStart, { passive: false })"));
  // Native scrolling & Xodo bottom floating pill with 2s idle fade & toolbar sync
  assert.ok(readerSrc.includes('data-testid="reader-bottom-page-pill"'));
  assert.ok(readerSrc.includes('--reader-bottom-bar-height'));
  assert.ok(readerSrc.includes('--pill-y'));
  assert.ok(readerSrc.includes('BOTTOM_PAGE_PILL_IDLE_MS'));
  assert.ok(readerSrc.includes('translate3d(0, var(--pill-y'));

  const scrollerSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/reader/VerticalFastScroller.jsx'),
    'utf8'
  );
  // Side drag-pill appears strictly while dragging the thumb handle
  assert.ok(scrollerSrc.includes('data-testid="reader-fast-scroller-pill"'));
  assert.ok(scrollerSrc.includes('onPointerDown={handlePointerDown}'));
  assert.ok(scrollerSrc.includes('onPointerUp={handlePointerUp}'));

  const pageCanvasSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/reader/ReaderPageCanvas.jsx'),
    'utf8'
  );
  assert.ok(pageCanvasSrc.includes('React.memo'));
  assert.ok(pageCanvasSrc.includes('READER_PAGE_RENDER_DEBOUNCE_MS'));
});
