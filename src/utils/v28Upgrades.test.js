import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DOUBLE_TAP_ZOOM,
  MAX_READER_ZOOM,
  MIN_READER_ZOOM,
  clampZoom,
  computeDoubleTapTargetZoom,
  computeFocalScrollAfterZoom,
  computeHighDpiRenderScale,
  computePageFromScrubRatio,
  computePinchTransform,
  computeScrollTopFromRatio,
  computeScrubberRatio,
} from './readerViewportEngine.js';
import {
  MAX_HISTORY,
  createHistoryState,
  pushHistorySnapshot,
  undoHistory,
  redoHistory,
} from './annotationEngine.js';
import {
  EXTERNAL_OPENED_PATH,
  consumeSharedTargetFiles,
  extractFilenameFromUri,
  isPdfFileLike,
  setupExternalPdfLaunchListeners,
} from './externalFileHandler.js';
import {
  LOCAL_APP_VERSION,
  REMOTE_VERSION_ENDPOINT,
  checkRemoteAppVersion,
} from './versionUtils.js';
import {
  normalizePathLabel,
  savePdfToVault,
  setVaultBookmarks,
  clearVaultCache,
} from './fileVault.js';
import { TRANSLATIONS } from './i18n.js';

test('V2.8 readerViewportEngine: clamps zoom [0.75..4.0] and toggles double-tap Fit-Width <-> 175%', () => {
  assert.equal(MIN_READER_ZOOM, 0.75);
  assert.equal(MAX_READER_ZOOM, 4.0);
  assert.equal(DOUBLE_TAP_ZOOM, 1.75);

  assert.equal(clampZoom(0.2), 0.75);
  assert.equal(clampZoom(6.5), 4.0);
  assert.equal(clampZoom(1.45), 1.45);

  assert.equal(computeDoubleTapTargetZoom(1.0), 1.75);
  assert.equal(computeDoubleTapTargetZoom(1.03), 1.75);
  assert.equal(computeDoubleTapTargetZoom(1.75), 1.0);
  assert.equal(computeDoubleTapTargetZoom(2.4), 1.0);
});

test('V2.8 readerViewportEngine: pinch-to-zoom focal transform keeps midpoint locked under fingers', () => {
  const res = computePinchTransform({
    startDist: 100,
    currentDist: 200,
    startScale: 1.0,
    startMidX: 300,
    startMidY: 400,
    currentMidX: 300,
    currentMidY: 400,
    containerLeft: 0,
    containerTop: 0,
    scrollLeft: 50,
    scrollTop: 100,
  });

  assert.equal(res.targetScale, 2.0);
  assert.equal(res.relScale, 2.0);
  // Content point (350, 500) under scale 2 -> (700, 1000); tx/ty shifts back to (350, 500)
  assert.equal(res.tx, -350);
  assert.equal(res.ty, -500);

  const nextScroll = computeFocalScrollAfterZoom({
    prevScale: 1.0,
    nextScale: 2.0,
    focalClientX: 300,
    focalClientY: 400,
    containerLeft: 0,
    containerTop: 0,
    scrollLeft: 50,
    scrollTop: 100,
  });
  assert.equal(nextScroll.scrollLeft, 400);
  assert.equal(nextScroll.scrollTop, 600);
});

test('V2.8 readerViewportEngine: high-DPI render scale sharpens zoomed pages within safe GPU cap', () => {
  const normal = computeHighDpiRenderScale({
    displayScale: 1.2,
    zoomScale: 1.0,
    devicePixelRatio: 2,
    baseWidth: 595,
    baseHeight: 842,
  });
  assert.ok(normal >= 2.39);

  const zoomed4x = computeHighDpiRenderScale({
    displayScale: 5.0,
    zoomScale: 4.0,
    devicePixelRatio: 2,
    baseWidth: 595,
    baseHeight: 842,
  });
  // Clamped safely so max edge <= 4096px
  assert.ok(zoomed4x * 842 <= 4097);
});

test('V2.8 readerViewportEngine: Vertical Fast-Scroller ratio <-> page & scrollTop mapping', () => {
  assert.equal(
    computeScrubberRatio({
      scrollTop: 500,
      scrollHeight: 1500,
      clientHeight: 500,
      currentPage: 5,
      pageCount: 10,
      viewMode: 'continuous',
    }),
    0.5
  );
  assert.equal(computePageFromScrubRatio(0, 10), 1);
  assert.equal(computePageFromScrubRatio(0.5, 10), 6);
  assert.equal(computePageFromScrubRatio(1, 10), 10);
  assert.equal(computeScrollTopFromRatio(0.25, 2000, 400), 400);
});

test('V2.8 annotationEngine: unified 10-step ring buffer tracks annotations AND bookmarks across Read & Edit', () => {
  assert.equal(MAX_HISTORY, 10);

  let state = createHistoryState({ annotations: [], bookmarks: [] });
  for (let i = 1; i <= 14; i += 1) {
    state = pushHistorySnapshot(state, {
      annotations: [{ id: `ann-${i}` }],
      bookmarks: i % 2 === 0 ? [i] : [],
    });
  }

  // Strictly enforces 10-step ring buffer eviction
  assert.equal(state.past.length, 10);
  assert.equal(state.present.annotations[0].id, 'ann-14');
  assert.deepEqual(state.present.bookmarks, [14]);

  state = undoHistory(state);
  assert.equal(state.present.annotations[0].id, 'ann-13');
  assert.deepEqual(state.present.bookmarks, []);

  state = redoHistory(state);
  assert.equal(state.present.annotations[0].id, 'ann-14');
  assert.deepEqual(state.present.bookmarks, [14]);
});

test('V2.8 externalFileHandler & fileVault: Open With launchQueue, Share Target handoff & /External/Opened path', async () => {
  assert.equal(EXTERNAL_OPENED_PATH, '/External/Opened');
  assert.equal(normalizePathLabel('', 'external'), '/External/Opened');
  assert.equal(isPdfFileLike({ name: 'Lecture.PDF', type: '' }), true);
  assert.equal(isPdfFileLike({ name: 'photo.png', type: 'image/png' }), false);
  assert.equal(extractFilenameFromUri('content://provider/docs/Report%202026.pdf'), 'Report 2026.pdf');

  // Simulate launchQueue handoff
  let capturedConsumer = null;
  const mockWin = {
    location: { href: 'http://localhost:3000/' },
    launchQueue: {
      setConsumer(fn) {
        capturedConsumer = fn;
      },
    },
  };
  const received = [];
  const cleanup = setupExternalPdfLaunchListeners({
    win: mockWin,
    cachesImpl: null,
    onExternalPdfFiles: async (files, opts) => {
      received.push({ files, opts });
    },
  });

  assert.equal(typeof capturedConsumer, 'function');
  await capturedConsumer({
    files: [
      {
        async getFile() {
          return { name: 'External_Exam.pdf', type: 'application/pdf' };
        },
      },
    ],
  });
  assert.equal(received.length, 1);
  assert.equal(received[0].files[0].name, 'External_Exam.pdf');
  assert.equal(received[0].opts.pathLabel, '/External/Opened');
  assert.equal(received[0].opts.sourceType, 'external');
  cleanup();

  // Simulate Service Worker share_target cache handoff
  const store = new Map();
  store.set('/__shared_pdf__/manifest.json', {
    async json() {
      return [{ key: '/__shared_pdf__/1-notes.pdf', name: 'Telegram_Notes.pdf' }];
    },
  });
  store.set('/__shared_pdf__/1-notes.pdf', {
    async arrayBuffer() {
      return new Uint8Array([37, 80, 68, 70]).buffer;
    },
  });
  const mockCaches = {
    async open() {
      return {
        async match(k) {
          return store.get(k) || null;
        },
        async delete(k) {
          return store.delete(k);
        },
      };
    },
  };
  const sharedFiles = await consumeSharedTargetFiles(mockCaches);
  assert.equal(sharedFiles.length, 1);
  assert.equal(sharedFiles[0].name, 'Telegram_Notes.pdf');
  assert.equal(store.size, 0);

  // Verify setVaultBookmarks persists exact bookmark array cleanly
  await clearVaultCache();
  const saved = await savePdfToVault({
    name: 'External_Exam.pdf',
    sourceType: 'external',
    bytes: new Uint8Array([37, 80, 68, 70]),
    pageCount: 5,
  });
  assert.equal(saved.path, '/External/Opened');
  const updated = await setVaultBookmarks(saved.id, [4, 2, 2, 99]);
  assert.deepEqual(updated.bookmarks, [2, 4, 5]);
});

test('V2.8 decoupled remote version check compares remote latest against hardcoded LOCAL_APP_VERSION', async () => {
  assert.equal(LOCAL_APP_VERSION, '3.0.0');
  assert.equal(REMOTE_VERSION_ENDPOINT, 'https://ahmed-paper.vercel.app/version.json');

  let calledUrl = '';
  const mockFetchNewer = async (url) => {
    calledUrl = url;
    return {
      ok: true,
      async json() {
        return {
          latest: '3.1.0',
          badge: 'V3.1.0',
          downloads: {
            android: { latestUrl: 'https://example.com/Ahmed.s.Paper.apk' },
          },
        };
      },
    };
  };

  const newer = await checkRemoteAppVersion({ fetchImpl: mockFetchNewer, isOnline: true });
  assert.ok(calledUrl.startsWith('https://ahmed-paper.vercel.app/version.json?t='));
  assert.equal(newer.status, 'update-available');
  assert.equal(newer.hasUpdate, true);
  assert.equal(newer.remoteVersion.latest, '3.1.0');

  const same = await checkRemoteAppVersion({
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return { latest: '3.0.0' };
      },
    }),
    isOnline: true,
  });
  assert.equal(same.status, 'up-to-date');
  assert.equal(same.hasUpdate, false);

  const offline = await checkRemoteAppVersion({ fetchImpl: mockFetchNewer, isOnline: false });
  assert.equal(offline.status, 'offline');
  assert.equal(offline.hasUpdate, false);
});

test('V2.8 manifest.json & i18n parity: file_handlers, share_target, and preserved public files', () => {
  const manifestPath = path.resolve(process.cwd(), 'public/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.version, '3.0.0');
  assert.ok(Array.isArray(manifest.file_handlers) && manifest.file_handlers.length >= 1);
  assert.deepEqual(manifest.file_handlers[0].accept['application/pdf'], ['.pdf']);
  assert.equal(manifest.share_target.method, 'POST');
  assert.equal(manifest.share_target.enctype, 'multipart/form-data');
  assert.ok(manifest.share_target.params.files[0].accept.includes('application/pdf'));

  // Confirm preserved critical files still exist untouched
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/version.json')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/.well-known/assetlinks.json')));

  // Confirm bilingual Arabic & English i18n key parity
  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);
});
