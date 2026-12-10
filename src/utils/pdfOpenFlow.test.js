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
