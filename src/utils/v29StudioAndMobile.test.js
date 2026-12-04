import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { formatDisplayFilename } from './format.js';
import {
  DOUBLE_BACK_EXIT_WINDOW_MS,
  createDoubleBackGuard,
  resolveBackStep,
} from './navigationStack.js';
import {
  BUILTIN_STAMPS,
  RICH_TEXT_FONTS,
  SHAPE_KINDS,
  computeCroppedRectNorm,
  getAnnotationBounds,
  hitTestLinearShape,
  makeAnnotationId,
  moveAnnotationByDelta,
  prepareClipboardObjectForPage,
  reorderAnnotationLayer,
  resizeObjectWith8Handles,
  snapAngleEndpoint,
  snapProportionalBox,
  snapRotationDegrees,
} from './annotationEngine.js';
import {
  __resetMemoryVaultForTests,
  deleteSavedStamp,
  listSavedStamps,
  saveStampToVault,
} from './fileVault.js';
import { exportAnnotatedPdf } from './pdfAnnotationExport.js';
import { APP_VERSION_BADGE, LOCAL_APP_VERSION } from './versionUtils.js';
import { TRANSLATIONS } from './i18n.js';

// Minimal valid 1x1 transparent PNG data URL for Node export & stamp tests
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

test('V2.9 formatDisplayFilename middle-truncates long unbroken filenames while preserving extension', () => {
  assert.equal(formatDisplayFilename('short_doc.pdf', 30), 'short_doc.pdf');

  const longUnbroken =
    'VeryLongUnbrokenUniversityEngineeringThermodynamicsFinalExamRevisionSheet_2026_FinalVersion_Approved.pdf';
  const truncated = formatDisplayFilename(longUnbroken, 30);
  assert.ok(truncated.length <= 32);
  assert.ok(truncated.endsWith('.pdf'));
  assert.ok(truncated.includes('…'));

  const arabicLong = 'ملخص_محاضرات_الهندسة_الميكانيكية_الفصل_الدراسي_الثاني_النهائي_المعتمد.pdf';
  const arabicTrunc = formatDisplayFilename(arabicLong, 26);
  assert.ok(arabicTrunc.endsWith('.pdf'));
  assert.ok(arabicTrunc.length <= 28);
});

test('V2.9 navigationStack: enforces strict 5-level back priority and 2-second Home exit guard', () => {
  assert.equal(DOUBLE_BACK_EXIT_WINDOW_MS, 2000);

  // 1. Open modal takes top priority
  assert.equal(
    resolveBackStep({
      hasOpenModal: true,
      modalName: 'quick-action',
      isReaderOpen: true,
      activeToolId: 'smart-scanner',
      activeTab: 'actions',
    }).action,
    'close-overlay'
  );

  // 2. Reader overlay -> Reader edit mode -> Close reader
  assert.equal(
    resolveBackStep({ isReaderOpen: true, hasReaderOverlay: true, isReaderEditMode: true }).action,
    'close-overlay'
  );
  assert.equal(
    resolveBackStep({ isReaderOpen: true, isReaderEditMode: true }).action,
    'exit-reader-edit'
  );
  assert.equal(
    resolveBackStep({ isReaderOpen: true, isReaderEditMode: false }).action,
    'close-reader'
  );

  // 3. Active sub-tool closes back to tab
  assert.equal(
    resolveBackStep({ activeToolId: 'smart-scanner', activeTab: 'home' }).action,
    'close-tool'
  );

  // 4. Non-Home tab returns to Home
  assert.equal(resolveBackStep({ activeTab: 'account' }).action, 'go-home');
  assert.equal(resolveBackStep({ activeTab: 'actions' }).action, 'go-home');

  // 5. Home root: 1st back -> confirm-exit, 2nd within 2000ms -> allow-exit, >2000ms -> confirm-exit
  const first = resolveBackStep({ activeTab: 'home' }, { now: 10000, lastHomeBackAt: 0 });
  assert.equal(first.action, 'confirm-exit');
  assert.equal(first.nextHomeBackAt, 10000);

  const secondFast = resolveBackStep(
    { activeTab: 'home' },
    { now: 11500, lastHomeBackAt: first.nextHomeBackAt }
  );
  assert.equal(secondFast.action, 'allow-exit');

  const secondExpired = resolveBackStep(
    { activeTab: 'home' },
    { now: 12500, lastHomeBackAt: first.nextHomeBackAt }
  );
  assert.equal(secondExpired.action, 'confirm-exit');

  // Stateful guard verification
  const guard = createDoubleBackGuard(2000);
  assert.equal(guard.attempt(1000).shouldExit, false);
  assert.equal(guard.attempt(2200).shouldExit, true);
  assert.equal(guard.attempt(2500).shouldExit, false);
});

test('V2.9 annotationEngine: angle snapping, rotation snapping, 8-handle resize, layers, lock & cross-page clipboard', () => {
  assert.ok(RICH_TEXT_FONTS.some((f) => f.id === 'Cairo'));
  assert.ok(RICH_TEXT_FONTS.some((f) => f.id === 'Amiri'));
  assert.ok(SHAPE_KINDS.includes('callout'));
  assert.equal(BUILTIN_STAMPS.length, 4);

  // Rotation magnetic snap near 0/90/180/270
  assert.equal(snapRotationDegrees(88), 90);
  assert.equal(snapRotationDegrees(183), 180);
  assert.equal(snapRotationDegrees(357), 0);
  assert.equal(snapRotationDegrees(45), 45);

  // Angle snap for lines/arrows to 0/45/90 degrees
  const horiz = snapAngleEndpoint(0.2, 0.5, 0.7, 0.53);
  assert.ok(Math.abs(horiz.y - 0.5) < 0.001);
  assert.ok(horiz.x > 0.65);

  const diagSquare = snapAngleEndpoint(0.2, 0.2, 0.52, 0.48, 1.0);
  assert.ok(Math.abs(diagSquare.x - 0.2 - (diagSquare.y - 0.2)) < 0.002);

  const diagA4 = snapAngleEndpoint(0.2, 0.2, 0.55, 0.45, 0.707);
  assert.ok(Math.abs((diagA4.x - 0.2) * 0.707 - (diagA4.y - 0.2)) < 0.003);

  // Proportional square/circle snap
  const sq = snapProportionalBox(0.1, 0.1, 0.4, 0.25, 1.0);
  assert.ok(Math.abs(sq.width - sq.height) < 0.002);

  // Hit-testing linear arrow
  const arrow = {
    id: 'arr-1',
    type: 'shape',
    shapeKind: 'arrow',
    x1: 0.1,
    y1: 0.2,
    x2: 0.7,
    y2: 0.2,
  };
  assert.equal(hitTestLinearShape(arrow, 0.4, 0.205), true);
  assert.equal(hitTestLinearShape(arrow, 0.4, 0.45), false);

  // 8-handle resize (unlocked vs aspect-locked)
  const box = { id: 'img-1', type: 'image', x: 0.2, y: 0.2, width: 0.2, height: 0.1 };
  const resizedSE = resizeObjectWith8Handles(box, 'se', 0.1, 0.08, { lockAspect: false });
  assert.ok(Math.abs(resizedSE.width - 0.3) < 0.001);
  assert.ok(Math.abs(resizedSE.height - 0.18) < 0.001);

  const resizedLocked = resizeObjectWith8Handles(box, 'se', 0.1, 0.02, {
    lockAspect: true,
    aspectRatio: 2.0,
  });
  assert.ok(Math.abs(resizedLocked.width / resizedLocked.height - 2.0) < 0.05);

  // Lock prevents moveAnnotationByDelta
  const lockedText = {
    id: 'txt-lock',
    type: 'text',
    x: 0.2,
    y: 0.2,
    width: 0.3,
    height: 0.1,
    locked: true,
  };
  const movedLocked = moveAnnotationByDelta(lockedText, 0.1, 0.1);
  assert.equal(movedLocked.x, 0.2);
  assert.equal(movedLocked.y, 0.2);

  // Layer ordering (forward / backward)
  const items = [
    { id: 'a', pageNumber: 1, zIndex: 1 },
    { id: 'b', pageNumber: 1, zIndex: 2 },
    { id: 'c', pageNumber: 1, zIndex: 3 },
  ];
  const brought = reorderAnnotationLayer(items, 'a', 'forward');
  const zA = brought.find((i) => i.id === 'a').zIndex;
  const zB = brought.find((i) => i.id === 'b').zIndex;
  assert.ok(zA > zB);

  const sent = reorderAnnotationLayer(items, 'c', 'backward');
  const zC2 = sent.find((i) => i.id === 'c').zIndex;
  const zB2 = sent.find((i) => i.id === 'b').zIndex;
  assert.ok(zC2 < zB2);

  // Cross-page clipboard paste generates fresh ID, updates pageNumber, clears lock
  const pasted = prepareClipboardObjectForPage(lockedText, 3);
  assert.notEqual(pasted.id, lockedText.id);
  assert.equal(pasted.pageNumber, 3);
  assert.equal(pasted.locked, false);

  // Bounds calculation & crop normalization
  const b = getAnnotationBounds(arrow);
  assert.ok(b.width >= 0.59);
  const crop = computeCroppedRectNorm({ x: 0.1, y: 0.2, width: 0.8, height: 0.5 });
  assert.equal(crop.width, 0.8);
});

test('V2.9 fileVault: Saved Stamps CRUD persists & deletes cleanly in vault stamps store', async () => {
  __resetMemoryVaultForTests();
  const initial = await listSavedStamps();
  assert.equal(initial.length, 0);

  const created = await saveStampToVault({
    name: 'Company Seal',
    dataUrl: TINY_PNG_DATA_URL,
    aspectRatio: 1.5,
  });
  assert.ok(created.id);
  assert.equal(created.name, 'Company Seal');

  const listAfterAdd = await listSavedStamps();
  assert.equal(listAfterAdd.length, 1);
  assert.equal(listAfterAdd[0].id, created.id);

  await deleteSavedStamp(created.id);
  const listAfterDelete = await listSavedStamps();
  assert.equal(listAfterDelete.length, 0);
});

test('V2.9 pdfAnnotationExport: embeds Rich Text, 7 Vector Shapes, Callouts, Images, Built-in Stamps & Rotated Signatures', async () => {
  const srcDoc = await PDFDocument.create();
  srcDoc.addPage([595, 842]);
  srcDoc.addPage([595, 842]);
  const srcBytes = await srcDoc.save();

  const annotations = [
    {
      id: makeAnnotationId('text'),
      type: 'text',
      pageNumber: 1,
      zIndex: 1,
      x: 0.1,
      y: 0.08,
      width: 0.5,
      height: 0.1,
      text: 'Ahmed Paper V2.9 Heading',
      fontFamily: 'Cairo',
      fontSize: 22,
      bold: true,
      italic: false,
      underline: true,
      align: 'left',
      color: '#111827',
      bgColor: '#FEF08A',
      borderColor: '#E52521',
      borderWidth: 2,
      opacity: 0.95,
      rotation: 12,
    },
    {
      id: makeAnnotationId('shape'),
      type: 'shape',
      shapeKind: 'arrow',
      pageNumber: 1,
      zIndex: 2,
      x1: 0.15,
      y1: 0.25,
      x2: 0.65,
      y2: 0.25,
      strokeColor: '#E52521',
      strokeWidth: 4,
      dashStyle: 'dashed',
      opacity: 1,
    },
    {
      id: makeAnnotationId('shape'),
      type: 'shape',
      shapeKind: 'double-arrow',
      pageNumber: 1,
      zIndex: 3,
      x1: 0.15,
      y1: 0.32,
      x2: 0.65,
      y2: 0.32,
      strokeColor: '#2563EB',
      strokeWidth: 3,
      dashStyle: 'dotted',
      opacity: 1,
    },
    {
      id: makeAnnotationId('shape'),
      type: 'shape',
      shapeKind: 'rect',
      pageNumber: 1,
      zIndex: 4,
      x: 0.1,
      y: 0.38,
      width: 0.25,
      height: 0.12,
      strokeColor: '#16A34A',
      fillColor: '#DCFCE7',
      strokeWidth: 3,
      opacity: 0.9,
      rotation: 15,
    },
    {
      id: makeAnnotationId('shape'),
      type: 'shape',
      shapeKind: 'ellipse',
      pageNumber: 1,
      zIndex: 5,
      x: 0.4,
      y: 0.38,
      width: 0.22,
      height: 0.12,
      strokeColor: '#9333EA',
      fillColor: 'transparent',
      strokeWidth: 3,
      opacity: 1,
    },
    {
      id: makeAnnotationId('shape'),
      type: 'shape',
      shapeKind: 'triangle',
      pageNumber: 1,
      zIndex: 6,
      x: 0.68,
      y: 0.38,
      width: 0.2,
      height: 0.14,
      strokeColor: '#EA580C',
      fillColor: '#FFEDD5',
      strokeWidth: 3,
      opacity: 1,
    },
    {
      id: makeAnnotationId('shape'),
      type: 'shape',
      shapeKind: 'callout',
      pageNumber: 1,
      zIndex: 7,
      x: 0.12,
      y: 0.56,
      width: 0.35,
      height: 0.12,
      pointerX: 0.55,
      pointerY: 0.72,
      text: 'Important Callout Note',
      strokeColor: '#E52521',
      fillColor: '#FEF9C3',
      textColor: '#111827',
      strokeWidth: 2,
      opacity: 1,
    },
    {
      id: makeAnnotationId('img'),
      type: 'image',
      pageNumber: 2,
      zIndex: 1,
      x: 0.15,
      y: 0.15,
      width: 0.3,
      height: 0.2,
      dataUrl: TINY_PNG_DATA_URL,
      opacity: 0.85,
      rotation: 25,
    },
    {
      id: makeAnnotationId('stamp'),
      type: 'stamp',
      pageNumber: 2,
      zIndex: 2,
      x: 0.52,
      y: 0.2,
      width: 0.32,
      height: 0.12,
      builtinStampId: 'approved',
      opacity: 0.9,
      rotation: -12,
    },
    {
      id: makeAnnotationId('sig'),
      type: 'signature',
      pageNumber: 2,
      zIndex: 3,
      x: 0.2,
      y: 0.6,
      width: 0.28,
      height: 0.1,
      dataUrl: TINY_PNG_DATA_URL,
      opacity: 1,
      rotation: 8,
    },
  ];

  const exportedBytes = await exportAnnotatedPdf(srcBytes, annotations);
  assert.ok(exportedBytes instanceof Uint8Array);
  assert.ok(exportedBytes.byteLength > srcBytes.byteLength);

  const parsed = await PDFDocument.load(exportedBytes);
  assert.equal(parsed.getPageCount(), 2);
});

test('V2.9 version constants, i18n parity & preserved public files remain intact', () => {
  assert.equal(LOCAL_APP_VERSION, '3.0.0');
  assert.equal(APP_VERSION_BADGE, 'V3.0');

  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);
  assert.ok(TRANSLATIONS.ar.navSwipeBackAgainToExit);
  assert.ok(TRANSLATIONS.en.navSwipeBackAgainToExit);

  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/version.json')));
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/.well-known/assetlinks.json')));
});
