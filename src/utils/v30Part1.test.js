import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';

import {
  DEFAULT_ARABIC_FONTS,
  DEFAULT_ENGLISH_FONTS,
  ALL_DEFAULT_FONTS,
  isSupportedFontFile,
  inferFontDisplayName,
  sanitizeFontFamilyKey,
  getMergedFontsByCategory,
  resolveFontFamilyCss,
} from './fontVaultEngine.js';
import {
  __resetMemoryVaultForTests,
  listCustomFonts,
  saveCustomFontToVault,
  deleteCustomFontFromVault,
} from './fileVault.js';
import {
  createInitialPageDescriptors,
  bindAnnotationsToPageIds,
  syncAnnotationPageNumbers,
  transformPointForPageRotation,
  rotateSelectedPages,
  duplicateSelectedPages,
  deleteSelectedPages,
  reorderSelectedPagesBatch,
  rebuildPdfBytesFromDescriptors,
  normalizeDescriptorsAfterCommit,
} from './pageOrganizerEngine.js';
import { flattenAnnotationsIntoPdf } from './pdfAnnotationExport.js';
import { LOCAL_APP_VERSION } from './versionUtils.js';
import { TRANSLATIONS } from './i18n.js';

async function buildSampleMultiPagePdf(numPages = 3) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < numPages; i += 1) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Page ${i + 1} Original Text`, {
      x: 50,
      y: 780,
      size: 18,
      font,
    });
  }
  return new Uint8Array(await doc.save());
}

test('fontVaultEngine provides 5 Arabic + 5 English built-in default fonts', () => {
  assert.equal(DEFAULT_ARABIC_FONTS.length, 5);
  assert.equal(DEFAULT_ENGLISH_FONTS.length, 5);
  assert.equal(ALL_DEFAULT_FONTS.length, 10);

  const arNames = DEFAULT_ARABIC_FONTS.map((f) => f.name);
  assert.deepEqual(arNames, ['Cairo', 'Tajawal', 'Amiri', 'Aref Ruqaa', 'Noto Naskh Arabic']);

  const enNames = DEFAULT_ENGLISH_FONTS.map((f) => f.name);
  assert.deepEqual(enNames, ['Inter', 'Roboto', 'Merriweather', 'JetBrains Mono', 'Playfair Display']);

  for (const font of ALL_DEFAULT_FONTS) {
    assert.equal(font.isDefault, true);
    assert.ok(resolveFontFamilyCss(font.id).includes(font.name));
  }
});

test('fontVaultEngine validates font extensions, infers clean names, and resolves custom fonts', () => {
  assert.equal(isSupportedFontFile({ name: 'MyFont.ttf', type: '' }), true);
  assert.equal(isSupportedFontFile({ name: 'MyFont.OTF', type: '' }), true);
  assert.equal(isSupportedFontFile({ name: 'MyFont.woff2', type: '' }), true);
  assert.equal(isSupportedFontFile({ name: 'document.pdf', type: 'application/pdf' }), false);
  assert.equal(isSupportedFontFile({ name: 'image.png', type: 'image/png' }), false);

  assert.equal(inferFontDisplayName('Kufi_Regular-Bold.ttf'), 'Kufi Regular Bold');
  assert.equal(inferFontDisplayName('Custom.woff2'), 'Custom');

  const cssKey = sanitizeFontFamilyKey('custom_font_abc', 'Almarai Custom');
  const customRecord = {
    id: 'custom_font_abc',
    name: 'Almarai Custom',
    category: 'ar',
    cssFamilyKey: cssKey,
    format: 'truetype',
    bytes: new Uint8Array([0, 1, 2, 3]),
  };
  const mergedAr = getMergedFontsByCategory([customRecord], 'ar');
  assert.equal(mergedAr.length, 6);
  assert.equal(mergedAr[5].isDefault, false);

  const resolvedCss = resolveFontFamilyCss(customRecord.id, [customRecord]);
  assert.ok(resolvedCss.includes(cssKey));
});

test('fileVault persists, lists, and deletes custom fonts cleanly in offline store', async () => {
  __resetMemoryVaultForTests();

  const saved = await saveCustomFontToVault({
    name: 'Bespoke Arabic',
    category: 'ar',
    cssFamilyKey: 'APCustom_Bespoke',
    format: 'truetype',
    fileName: 'BespokeArabic.ttf',
    buffer: new Uint8Array([10, 20, 30, 40]),
  });
  assert.ok(saved.id);
  assert.equal(saved.name, 'Bespoke Arabic');
  assert.equal(saved.category, 'ar');

  const listAfterSave = await listCustomFonts();
  assert.equal(listAfterSave.length, 1);
  assert.equal(listAfterSave[0].id, saved.id);
  assert.equal(listAfterSave[0].size, 4);

  await deleteCustomFontFromVault(saved.id);
  const listAfterDelete = await listCustomFonts();
  assert.equal(listAfterDelete.length, 0);
});

test('pageOrganizerEngine binds pageIds, rotates annotations accurately, duplicates, and protects against empty delete', () => {
  const descriptors = createInitialPageDescriptors(3);
  assert.equal(descriptors.length, 3);
  assert.equal(new Set(descriptors.map((d) => d.pageId)).size, 3);

  const rawAnnotations = [
    {
      id: 'ann-1',
      type: 'textbox',
      pageNumber: 1,
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.1,
      rotation: 0,
      text: 'Hello',
    },
    {
      id: 'ann-2',
      type: 'sticky',
      pageNumber: 2,
      x: 0.25,
      y: 0.5,
      text: 'Note',
    },
  ];

  const bound = bindAnnotationsToPageIds(rawAnnotations, descriptors);
  assert.equal(bound[0].pageId, descriptors[0].pageId);
  assert.equal(bound[1].pageId, descriptors[1].pageId);

  // Rotation math: +90 CW maps (x, y) -> (1 - y, x); 4 rotations return to origin
  const p0 = { x: 0.2, y: 0.3 };
  const p90 = transformPointForPageRotation(p0.x, p0.y, 90);
  assert.ok(Math.abs(p90.x - 0.7) < 1e-6);
  assert.ok(Math.abs(p90.y - 0.2) < 1e-6);
  const pBack = transformPointForPageRotation(p90.x, p90.y, -90);
  assert.ok(Math.abs(pBack.x - p0.x) < 1e-6);
  assert.ok(Math.abs(pBack.y - p0.y) < 1e-6);

  // Rotate page 1 by +90 CW
  const rotated = rotateSelectedPages(descriptors, bound, [descriptors[0].pageId], 90);
  assert.equal(rotated.descriptors[0].rotationDelta, 90);
  const rotAnn = rotated.annotations.find((a) => a.id === 'ann-1');
  assert.equal(rotAnn.rotation, 90);
  // Original center (0.25, 0.25) -> rotated center (0.75, 0.25)
  assert.ok(Math.abs(rotAnn.x + rotAnn.width / 2 - 0.75) < 1e-6);
  assert.ok(Math.abs(rotAnn.y + rotAnn.height / 2 - 0.25) < 1e-6);

  // Duplicate page 2 -> clones page with fresh pageId AND clones its annotation
  const duped = duplicateSelectedPages(rotated.descriptors, rotated.annotations, [descriptors[1].pageId]);
  assert.equal(duped.descriptors.length, 4);
  const clonedPage = duped.descriptors[2];
  assert.notEqual(clonedPage.pageId, descriptors[1].pageId);
  assert.equal(clonedPage.sourcePageIndex, 1);
  const clonedAnnotations = duped.annotations.filter((a) => a.pageId === clonedPage.pageId);
  assert.equal(clonedAnnotations.length, 1);
  assert.notEqual(clonedAnnotations[0].id, 'ann-2');
  assert.equal(clonedAnnotations[0].pageNumber, 3);

  // Delete ALL pages must be blocked
  const allIds = duped.descriptors.map((d) => d.pageId);
  const blocked = deleteSelectedPages(duped.descriptors, duped.annotations, allIds);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'cannot-delete-all');
  assert.equal(blocked.descriptors.length, 4);

  // Delete single page succeeds and removes only its annotations
  const afterDel = deleteSelectedPages(duped.descriptors, duped.annotations, [clonedPage.pageId]);
  assert.equal(afterDel.ok, true);
  assert.equal(afterDel.descriptors.length, 3);
  assert.equal(afterDel.annotations.some((a) => a.pageId === clonedPage.pageId), false);
});

test('pageOrganizerEngine performs atomic multi-select batch drag reorder and rebuilds valid PDF bytes', async () => {
  const bytes = await buildSampleMultiPagePdf(4);
  const descriptors = createInitialPageDescriptors(4);
  const annotations = bindAnnotationsToPageIds(
    [
      { id: 'a1', type: 'sticky', pageNumber: 1, x: 0.2, y: 0.2, text: 'P1' },
      { id: 'a3', type: 'sticky', pageNumber: 3, x: 0.4, y: 0.4, text: 'P3' },
    ],
    descriptors
  );

  // Select pages 1 & 3 (indices 0 & 2) and move them to the end (slot after index 3)
  const selectedIds = [descriptors[0].pageId, descriptors[2].pageId];
  const moved = reorderSelectedPagesBatch(descriptors, annotations, selectedIds, 4);
  assert.deepEqual(
    moved.descriptors.map((d) => d.sourcePageIndex),
    [1, 3, 0, 2]
  );

  const syncedAnns = syncAnnotationPageNumbers(moved.annotations, moved.descriptors);
  assert.equal(syncedAnns.find((a) => a.id === 'a1').pageNumber, 3);
  assert.equal(syncedAnns.find((a) => a.id === 'a3').pageNumber, 4);

  // Rotate first page (original page 2) by 90 and rebuild PDF bytes
  moved.descriptors[0].rotationDelta = 90;
  const rebuiltBytes = await rebuildPdfBytesFromDescriptors(bytes, moved.descriptors);
  assert.ok(rebuiltBytes instanceof Uint8Array);
  assert.ok(rebuiltBytes.byteLength > 100);

  const reloaded = await PDFDocument.load(rebuiltBytes);
  assert.equal(reloaded.getPageCount(), 4);
  assert.equal(reloaded.getPage(0).getRotation().angle, 90);

  const normalized = normalizeDescriptorsAfterCommit(moved.descriptors);
  assert.deepEqual(
    normalized.map((d) => ({ idx: d.sourcePageIndex, rot: d.rotationDelta })),
    [
      { idx: 0, rot: 0 },
      { idx: 1, rot: 0 },
      { idx: 2, rot: 0 },
      { idx: 3, rot: 0 },
    ]
  );
});

test('flattenAnnotationsIntoPdf embeds only targeted annotations into PDF bytes', async () => {
  const sourceBytes = await buildSampleMultiPagePdf(2);
  const target = {
    id: 'shape-1',
    type: 'shape',
    shapeKind: 'rect',
    pageNumber: 1,
    x: 0.1,
    y: 0.1,
    width: 0.25,
    height: 0.15,
    strokeColor: '#DC2626',
    strokeWidth: 3,
    fillColor: 'transparent',
    opacity: 1,
  };

  const flattenedBytes = await flattenAnnotationsIntoPdf(sourceBytes, [target]);
  assert.ok(flattenedBytes instanceof Uint8Array);
  assert.ok(flattenedBytes.byteLength > sourceBytes.byteLength * 0.5);

  const reloaded = await PDFDocument.load(flattenedBytes);
  assert.equal(reloaded.getPageCount(), 2);
});

test('i18n maintains 100% Arabic/English key parity including V3.0 Part 1 keys', () => {
  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);

  const requiredV30Keys = [
    'organizerTitle',
    'organizerSelect',
    'organizerSelectAll',
    'organizerClearSelection',
    'organizerApplyChanges',
    'settingsTextFonts',
    'fontsManagerTitle',
    'fontsImportBtn',
    'fontsTabArabic',
    'fontsTabEnglish',
    'fontsDefaultBadge',
    'ctxInsertText',
    'ctxInsertImage',
    'ctxDrawShape',
    'ctxInsertNote',
    'ctxInsertSignature',
    'ctxPaste',
    'editFlattenBtn',
    'flattenConfirmTitle',
    'flattenAllConfirmTitle',
  ];
  for (const key of requiredV30Keys) {
    assert.ok(TRANSLATIONS.ar[key], `Missing ar key: ${key}`);
    assert.ok(TRANSLATIONS.en[key], `Missing en key: ${key}`);
  }
});

test('critical preservation rules: LOCAL_APP_VERSION is 3.0.0 and protected files exist', () => {
  assert.equal(LOCAL_APP_VERSION, '3.0.0');
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, 'public', 'version.json')), true);
  assert.equal(fs.existsSync(path.join(root, 'public', '.well-known', 'assetlinks.json')), true);
});
