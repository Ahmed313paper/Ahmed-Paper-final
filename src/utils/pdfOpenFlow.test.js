import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPdfFileFromBytes,
  canShareFileWithSystem,
  openPdfWithNativeSafeFlow,
} from './pdfOpenFlow.js';

test('buildPdfFileFromBytes wraps Uint8Array into a valid application/pdf File instance', () => {
  const bytes = new Uint8Array([37, 80, 68, 70, 45]); // %PDF-
  const { pdfBlob, pdfFile, fileName } = buildPdfFileFromBytes(bytes, 'شيت_مقطع_A4.pdf');

  assert.equal(fileName, 'شيت_مقطع_A4.pdf');
  assert.ok(pdfBlob instanceof Blob);
  assert.equal(pdfBlob.type, 'application/pdf');
  assert.ok(pdfFile instanceof File);
  assert.equal(pdfFile.name, 'شيت_مقطع_A4.pdf');
  assert.equal(pdfFile.type, 'application/pdf');
  assert.equal(pdfFile.size, 5);
});

test('openPdfWithNativeSafeFlow uses navigator.share when navigator.canShare({ files }) is supported', async () => {
  const bytes = new Uint8Array([37, 80, 68, 70]);
  const sharedPayloads = [];
  let previewOpened = false;

  const mockNavigator = {
    canShare: ({ files }) => Array.isArray(files) && files.length === 1 && files[0] instanceof File,
    share: async (payload) => {
      sharedPayloads.push(payload);
    },
  };

  const result = await openPdfWithNativeSafeFlow(
    {
      bytes,
      fileName: 'plan_A4.pdf',
      pageCount: 4,
      onOpenPreviewModal: () => {
        previewOpened = true;
      },
    },
    mockNavigator
  );

  assert.equal(result.status, 'shared');
  assert.equal(previewOpened, false);
  assert.equal(sharedPayloads.length, 1);
  assert.equal(sharedPayloads[0].title, 'plan_A4.pdf');
  assert.equal(sharedPayloads[0].files[0].type, 'application/pdf');
  assert.equal(sharedPayloads[0].files[0].name, 'plan_A4.pdf');
});

test('openPdfWithNativeSafeFlow silently ignores AbortError when user dismisses iOS share sheet', async () => {
  const bytes = new Uint8Array([37, 80, 68, 70]);
  let previewOpened = false;

  const abortErr = new Error('Share canceled');
  abortErr.name = 'AbortError';

  const mockNavigator = {
    canShare: () => true,
    share: async () => {
      throw abortErr;
    },
  };

  const result = await openPdfWithNativeSafeFlow(
    {
      bytes,
      fileName: 'plan_A4.pdf',
      onOpenPreviewModal: () => {
        previewOpened = true;
      },
    },
    mockNavigator
  );

  assert.equal(result.status, 'aborted');
  assert.equal(previewOpened, false, 'must NOT open fallback modal when user intentionally dismissed OS share sheet');
});

test('openPdfWithNativeSafeFlow falls back to In-App Preview Modal when navigator.canShare is unavailable', async () => {
  const bytes = new Uint8Array([37, 80, 68, 70]);
  let receivedPreview = null;

  const desktopNavigator = {
    canShare: () => false,
    share: async () => {
      throw new Error('Should not be called');
    },
  };

  const result = await openPdfWithNativeSafeFlow(
    {
      bytes,
      fileName: 'sheet_output_A4.pdf',
      pageCount: 8,
      onOpenPreviewModal: (payload) => {
        receivedPreview = payload;
      },
    },
    desktopNavigator
  );

  assert.equal(result.status, 'preview-modal');
  assert.ok(receivedPreview);
  assert.equal(receivedPreview.fileName, 'sheet_output_A4.pdf');
  assert.equal(receivedPreview.pageCount, 8);
  assert.equal(receivedPreview.bytes, bytes);
});

test('canShareFileWithSystem returns false safely when canShare throws or is missing', () => {
  const { pdfFile } = buildPdfFileFromBytes(new Uint8Array([1, 2, 3]), 'test.pdf');
  assert.equal(canShareFileWithSystem(pdfFile, null), false);
  assert.equal(canShareFileWithSystem(pdfFile, {}), false);
  assert.equal(
    canShareFileWithSystem(pdfFile, {
      share: async () => {},
      canShare: () => {
        throw new Error('Not supported');
      },
    }),
    false
  );
});

test('pdfOpenFlow and SheetPreviewModal never use window.open or iframe for blob PDFs', () => {
  const root = process.cwd();
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const helperSrc = stripComments(fs.readFileSync(path.join(root, 'src/utils/pdfOpenFlow.js'), 'utf8'));
  const modalSrc = stripComments(fs.readFileSync(path.join(root, 'src/components/SheetPreviewModal.jsx'), 'utf8'));
  for (const src of [helperSrc, modalSrc]) {
    assert.equal(/window\.open\s*\(/i.test(src), false);
    assert.equal(/location\.href\s*=/i.test(src), false);
    assert.equal(/<iframe/i.test(src), false);
  }
});

test('sharePdfWithSystem uses navigator.share strictly as secondary share flow and handles AbortError/unavailable', async () => {
  const { sharePdfWithSystem } = await import('./pdfOpenFlow.js');
  const bytes = new Uint8Array([37, 80, 68, 70, 45]);
  const calls = [];

  const res = await sharePdfWithSystem(
    { bytes, fileName: 'كراس_الواجب.pdf' },
    {
      canShare: ({ files }) => Array.isArray(files) && files.length === 1,
      share: async (payload) => calls.push(payload),
    }
  );
  assert.equal(res.status, 'shared');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].files[0].name, 'كراس_الواجب.pdf');

  const abortErr = new Error('dismissed');
  abortErr.name = 'AbortError';
  const abortRes = await sharePdfWithSystem(
    { bytes, fileName: 'doc.pdf' },
    {
      canShare: () => true,
      share: async () => {
        throw abortErr;
      },
    }
  );
  assert.equal(abortRes.status, 'aborted');

  const unavailRes = await sharePdfWithSystem({ bytes, fileName: 'doc.pdf' }, {});
  assert.equal(unavailRes.status, 'unavailable');
});

test('sw.js intercepts POST /share-target, stores file in ahmed-paper-shared-incoming with X-File-Name, and redirects /?shared=1 (303)', async () => {
  const vm = await import('node:vm');
  const swCode = fs.readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');

  const listeners = new Map();
  const buckets = new Map();
  const mockCaches = {
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const map = buckets.get(name);
      return {
        async put(key, res) {
          map.set(key, res);
        },
        async match(key) {
          return map.get(key) || null;
        },
        async keys() {
          return Array.from(map.keys());
        },
        async delete(key) {
          return map.delete(key);
        },
      };
    },
    async keys() {
      return Array.from(buckets.keys());
    },
    async delete(k) {
      return buckets.delete(k);
    },
    async match() {
      return null;
    },
  };

  const sandbox = {
    URL,
    Headers,
    Response: class MockResponse extends Response {
      static redirect(url, status = 302) {
        return new Response(null, { status, headers: { Location: String(url) } });
      }
    },
    Request,
    File,
    Blob,
    Set,
    Map,
    Date,
    Math,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    caches: mockCaches,
    self: {
      location: { origin: 'https://ahmed-paper.vercel.app' },
      addEventListener(type, fn) {
        listeners.set(type, fn);
      },
      skipWaiting() {},
      clients: { claim: async () => {} },
    },
  };

  vm.runInNewContext(swCode, sandbox);
  const fetchHandler = listeners.get('fetch');
  assert.equal(typeof fetchHandler, 'function');

  const pdfFile = new File([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])], 'تقرير_تيليجرام.pdf', {
    type: 'application/pdf',
  });
  const telegramOctetFile = new File([new Uint8Array([37, 80, 68, 70, 45])], '1000048291', {
    type: 'application/octet-stream',
  });

  const mockFormData = {
    getAll(field) {
      return field === 'files' ? [pdfFile] : [];
    },
    values() {
      return [pdfFile, 'Some title', telegramOctetFile][Symbol.iterator]();
    },
  };

  let respondWithPromise = null;
  fetchHandler({
    request: {
      method: 'POST',
      url: 'https://ahmed-paper.vercel.app/share-target',
      async formData() {
        return mockFormData;
      },
    },
    respondWith(p) {
      respondWithPromise = p;
    },
  });

  assert.ok(respondWithPromise, 'fetch listener must respond to POST /share-target');
  const redirectRes = await respondWithPromise;
  assert.equal(redirectRes.status, 303);
  assert.equal(redirectRes.headers.get('Location'), '/?shared=1');

  const incomingBucket = buckets.get('ahmed-paper-shared-incoming');
  assert.ok(incomingBucket, 'must store uploaded files in ahmed-paper-shared-incoming cache');
  assert.equal(incomingBucket.size, 2, 'must deduplicate getAll and store values() fallback files');

  const { consumeSharedTargetFiles } = await import('./externalFileHandler.js');
  const consumed = await consumeSharedTargetFiles(mockCaches, null);
  assert.equal(consumed.length, 2);
  assert.equal(consumed[0].name, 'تقرير_تيليجرام.pdf');
  assert.equal(consumed[1].name, '1000048291.pdf');
  assert.equal(consumed[1].type, 'application/pdf');
  assert.equal(incomingBucket.size, 0, 'must delete consumed shared files immediately');
});

test('setupIncomingFileRouter runs checkIncomingSharedFiles on visibilitychange, cleans ?shared=1, and opens launchQueue files', async () => {
  const { setupIncomingFileRouter } = await import('./incomingFileRouter.js');

  const buckets = new Map();
  const mockCaches = {
    async open(name) {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const map = buckets.get(name);
      return {
        async put(k, res) {
          map.set(k, res);
        },
        async keys() {
          return Array.from(map.keys());
        },
        async match(k) {
          return map.get(k) || null;
        },
        async delete(k) {
          return map.delete(k);
        },
      };
    },
  };

  const listeners = new Map();
  let replacedUrl = null;
  let capturedLaunchConsumer = null;
  const mockWin = {
    location: { href: 'https://app.local/?shared=1', search: '?shared=1' },
    history: {
      replaceState(_state, _title, nextUrl) {
        replacedUrl = nextUrl;
        mockWin.location.href = `https://app.local${nextUrl}`;
        mockWin.location.search = nextUrl.includes('?') ? nextUrl.slice(nextUrl.indexOf('?')) : '';
      },
    },
    document: {
      visibilityState: 'visible',
      addEventListener(type, fn) {
        listeners.set(`doc:${type}`, fn);
      },
      removeEventListener(type) {
        listeners.delete(`doc:${type}`);
      },
    },
    addEventListener(type, fn) {
      listeners.set(`win:${type}`, fn);
    },
    removeEventListener(type) {
      listeners.delete(`win:${type}`);
    },
    launchQueue: {
      setConsumer(fn) {
        capturedLaunchConsumer = fn;
      },
    },
  };

  const routedPlans = [];
  const cleanup = setupIncomingFileRouter({
    win: mockWin,
    cachesImpl: mockCaches,
    onRouteFiles: async (plan, meta) => {
      routedPlans.push({ plan, meta });
    },
  });

  // Initial mount flush (empty cache) still cleans ?shared=1
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(replacedUrl, '/');

  // Simulate returning to foreground after Telegram shares a PDF while PWA is already running
  const incomingBucket = await mockCaches.open('ahmed-paper-shared-incoming');
  await incomingBucket.put(
    '/__incoming_share__/99',
    new Response(new Uint8Array([37, 80, 68, 70, 45]), {
      headers: {
        'Content-Type': 'application/pdf',
        'X-File-Name': encodeURIComponent('محاضرة_جديدة.pdf'),
      },
    })
  );

  listeners.get('doc:visibilitychange')?.();
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(routedPlans.length, 1);
  assert.equal(routedPlans[0].plan.action, 'quick-open-pdf');
  assert.equal(routedPlans[0].plan.files[0].name, 'محاضرة_جديدة.pdf');

  // Simulate File Handling launchQueue delivery
  await capturedLaunchConsumer({
    files: [
      {
        async getFile() {
          return new File([new Uint8Array([37, 80, 68, 70, 45])], 'open_with.pdf', {
            type: 'application/pdf',
          });
        },
      },
    ],
  });

  assert.equal(routedPlans.length, 2);
  assert.equal(routedPlans[1].plan.action, 'quick-open-pdf');
  assert.equal(routedPlans[1].plan.files[0].name, 'open_with.pdf');
  cleanup();
});

test('FIX 1 source guard: فتح الآن never triggers navigator.share or window.open', () => {
  const root = process.cwd();
  const appSrc = fs.readFileSync(path.join(root, 'src/App.jsx'), 'utf8');
  const openNowMatch = appSrc.match(/const handleOpenGeneratedPdfNow = useCallback\([\s\S]*?\n  \);/);
  assert.ok(openNowMatch, 'handleOpenGeneratedPdfNow must exist');
  assert.equal(openNowMatch[0].includes('navigator.share'), false);
  assert.equal(openNowMatch[0].includes('openPdfWithNativeSafeFlow'), false);
  assert.equal(openNowMatch[0].includes('window.open'), false);
  assert.ok(openNowMatch[0].includes('openVaultRecordInReader'));
});
