import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shouldOpenMenuUpward, resetAncestorUiScrollTop } from './homeScrollUtils.js';

const ROOT = process.cwd();

test('shouldOpenMenuUpward flips menu upward when near bottom nav or viewport edge', () => {
  assert.equal(
    shouldOpenMenuUpward({
      triggerBottom: 740,
      viewportHeight: 844,
      menuHeight: 250,
      bottomInset: 92,
    }),
    true
  );

  assert.equal(
    shouldOpenMenuUpward({
      triggerBottom: 300,
      viewportHeight: 844,
      menuHeight: 250,
      bottomInset: 92,
    }),
    false
  );
});

test('resetAncestorUiScrollTop resets closest ap-main-scroll ancestor scrollTop', () => {
  const scroller = { scrollTop: 420 };
  const child = {
    closest(selector) {
      return selector.includes('.ap-main-scroll') ? scroller : null;
    },
  };
  assert.equal(resetAncestorUiScrollTop(child), true);
  assert.equal(scroller.scrollTop, 0);
  assert.equal(resetAncestorUiScrollTop(null), false);
});

test('Global UI scrollbar rules hide native scrollbars across all UI tabs, modals, and Home library', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
  assert.ok(css.includes('html,'));
  assert.ok(css.includes('body,'));
  assert.ok(css.includes('#root,'));
  assert.ok(css.includes('.ap-app-shell,'));
  assert.ok(css.includes('[data-ui-scroll],'));
  assert.ok(css.includes('[data-ui-scroll] *,'));
  assert.ok(css.includes('[role="dialog"] *,'));
  assert.ok(css.includes('[aria-modal="true"] *,'));
  assert.ok(css.includes('scrollbar-width: none;'));
  assert.ok(css.includes('-ms-overflow-style: none;'));
  assert.ok(css.includes('display: none;'));
  assert.ok(css.includes('html.reader-mode-active::-webkit-scrollbar'));

  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.jsx'), 'utf8');
  assert.ok(appSrc.includes('ap-main-scroll no-scrollbar'));
  assert.ok(appSrc.includes('overflow-y-auto overflow-x-hidden'));

  const filesToCheck = [
    'src/components/views/HomeHubView.jsx',
    'src/components/views/ActionsHubView.jsx',
    'src/components/views/AccountSettingsView.jsx',
    'src/components/views/HistoryView.jsx',
    'src/components/views/TextFontsManagerView.jsx',
    'src/components/DownloadCenterModal.jsx',
    'src/components/GlobalDropModal.jsx',
    'src/components/TopHeader.jsx',
  ];
  for (const rel of filesToCheck) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(src.includes('data-ui-scroll="true"'), `${rel} missing data-ui-scroll="true"`);
    assert.ok(src.includes('no-scrollbar'), `${rel} missing no-scrollbar`);
  }

  const homeSrc = fs.readFileSync(path.join(ROOT, 'src/components/views/HomeHubView.jsx'), 'utf8');
  assert.ok(homeSrc.includes('data-testid="home-library-container"'));
  assert.ok(homeSrc.includes('menuOpenUpward'));
});
