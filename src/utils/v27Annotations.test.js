import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import {
  ANNOTATION_COLORS,
  MAX_HISTORY_DEPTH,
  createHistoryState,
  duplicateAnnotation,
  getAnnotationBounds,
  hexToRgbNormalized,
  hitTestStroke,
  moveAnnotationByDelta,
  pointsToSmoothSvgPath,
  pushHistorySnapshot,
  redoHistory,
  resizeLockedAspectBox,
  resolveAnnotationHex,
  sampleSmoothStrokePoints,
  undoHistory,
  unifyDocumentAnnotations,
} from './annotationEngine.js';
import {
  deleteSavedSignature,
  listSavedSignatures,
  savePdfToVault,
  saveSignatureToVault,
  saveVaultAnnotations,
  updateVaultFileBytes,
  getVaultFileBytes,
  listVaultFiles,
  clearVaultCache,
} from './fileVault.js';
import { exportAnnotatedPdf, normToPdfPoint } from './pdfAnnotationExport.js';

// Valid 1x1 crimson PNG data URL for real pdf-lib embedPng verification
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('V2.7 annotationEngine: resolves legacy color names and normalizes hex RGB', () => {
  assert.equal(ANNOTATION_COLORS.length, 5);
  assert.equal(resolveAnnotationHex('yellow'), '#FACC15');
  assert.equal(resolveAnnotationHex('crimson'), '#E11D48');
  assert.equal(resolveAnnotationHex('#10B981'), '#10B981');

  const rgb = hexToRgbNormalized('#E11D48');
  assert.ok(rgb.r > 0.85 && rgb.g < 0.15 && rgb.b > 0.25);
});

test('V2.7 annotationEngine: unifies legacy V2.6 highlights and V2.7 annotations without duplicates', () => {
  const v27 = [
    { id: 'mk-1', type: 'markup', style: 'underline', pageNumber: 1, color: '#E11D48', rects: [] },
    { id: 'st-1', type: 'stroke', pageNumber: 2, color: '#111111', points: [{ x: 0.1, y: 0.1 }] },
  ];
  const legacy = [
    { id: 'mk-1', pageNumber: 1, color: 'yellow', text: 'dup', rects: [] },
    {
      id: 'hl-old',
      pageNumber: 3,
      color: 'green',
      text: 'Legacy text',
      note: 'Study note',
      rects: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.03 }],
    },
  ];
  const unified = unifyDocumentAnnotations(v27, legacy);
  assert.equal(unified.length, 3);
  const migrated = unified.find((a) => a.id === 'hl-old');
  assert.equal(migrated.type, 'markup');
  assert.equal(migrated.style, 'highlight');
  assert.equal(migrated.color, '#10B981');
  assert.equal(migrated.note, 'Study note');
});

test('V2.7 annotationEngine: smooth Quadratic Bezier SVG path & stroke subdivision', () => {
  const pts = [
    { x: 0.1, y: 0.2 },
    { x: 0.3, y: 0.4 },
    { x: 0.5, y: 0.25 },
    { x: 0.7, y: 0.5 },
  ];
  const path = pointsToSmoothSvgPath(pts, 1000, 1000);
  assert.ok(path.startsWith('M 100 200'));
  assert.ok(path.includes(' Q '));
  assert.ok(path.endsWith('L 700 500'));

  const sampled = sampleSmoothStrokePoints(pts, 4);
  assert.ok(sampled.length > pts.length);
  assert.deepEqual(sampled[0], { x: 0.1, y: 0.2 });
  assert.deepEqual(sampled[sampled.length - 1], { x: 0.7, y: 0.5 });
});

test('V2.7 annotationEngine: Object Eraser hitTestStroke accurately detects hits and misses', () => {
  const stroke = {
    id: 'st-hit',
    type: 'stroke',
    widthNorm: 0.005,
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.6, y: 0.5 },
    ],
  };
  assert.equal(hitTestStroke(stroke, 0.4, 0.505, 0.02), true);
  assert.equal(hitTestStroke(stroke, 0.4, 0.7, 0.02), false);
});

test('V2.7 annotationEngine: move clamping, aspect-locked signature resize, and duplicate offset', () => {
  const sig = {
    id: 'sig-1',
    type: 'signature',
    pageNumber: 1,
    dataUrl: TINY_PNG_DATA_URL,
    x: 0.3,
    y: 0.4,
    width: 0.28,
    height: 0.1,
    aspectRatio: (0.28 * 0.707) / 0.1,
  };

  const moved = moveAnnotationByDelta(sig, 0.9, 0.9);
  assert.ok(moved.x + moved.width <= 1.0001);
  assert.ok(moved.y + moved.height <= 1.0001);

  const resized = resizeLockedAspectBox(sig, 'se', 0.12, 0.707);
  assert.ok(resized.width > sig.width);
  const origRatio = (sig.width * 0.707) / sig.height;
  const nextRatio = (resized.width * 0.707) / resized.height;
  assert.ok(Math.abs(origRatio - nextRatio) < 0.01);

  const dup = duplicateAnnotation(sig);
  assert.notEqual(dup.id, sig.id);
  assert.ok(dup.x > sig.x);
  assert.ok(dup.y > sig.y);

  const bounds = getAnnotationBounds(sig);
  assert.equal(bounds.x, 0.3);
  assert.equal(bounds.width, 0.28);
});

test('V2.7 annotationEngine: 50-step Undo/Redo history stack enforces depth and clears future on push', () => {
  let state = createHistoryState([]);
  for (let i = 1; i <= 55; i += 1) {
    state = pushHistorySnapshot(state, [{ id: `a-${i}` }]);
  }
  assert.equal(state.past.length, MAX_HISTORY_DEPTH);
  assert.equal(state.present[0].id, 'a-55');
  assert.equal(state.future.length, 0);

  state = undoHistory(state);
  assert.equal(state.present[0].id, 'a-54');
  assert.equal(state.future.length, 1);

  state = redoHistory(state);
  assert.equal(state.present[0].id, 'a-55');
  assert.equal(state.future.length, 0);

  state = undoHistory(state);
  state = pushHistorySnapshot(state, [{ id: 'branch-new' }]);
  assert.equal(state.future.length, 0);
  assert.equal(state.present[0].id, 'branch-new');
});

test('V2.7 fileVault: persists annotations, updates flattened bytes, and manages Signature Vault CRUD', async () => {
  await clearVaultCache();
  const sampleBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const saved = await savePdfToVault({
    name: 'v27-doc.pdf',
    path: '/Vault',
    bytes: sampleBytes,
    pageCount: 2,
  });

  const anns = [
    { id: 'n-1', type: 'note', pageNumber: 1, x: 0.4, y: 0.4, color: '#FACC15', text: 'ملاحظة مهمة' },
  ];
  const updatedAnns = await saveVaultAnnotations(saved.id, anns);
  assert.equal(updatedAnns.annotations.length, 1);
  assert.equal(updatedAnns.annotations[0].text, 'ملاحظة مهمة');

  const newBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 10]);
  await updateVaultFileBytes(saved.id, newBytes, { pageCount: 2, annotations: [], highlights: [] });
  const reloadedBytes = await getVaultFileBytes(saved.id);
  assert.equal(reloadedBytes.byteLength, newBytes.byteLength);
  const files = await listVaultFiles();
  assert.equal(files[0].annotations.length, 0);

  // Signature Vault CRUD
  const sig = await saveSignatureToVault({
    dataUrl: TINY_PNG_DATA_URL,
    width: 240,
    height: 80,
    color: '#0F172A',
  });
  assert.ok(sig.id);
  const list1 = await listSavedSignatures();
  assert.ok(list1.some((s) => s.id === sig.id));

  await deleteSavedSignature(sig.id);
  const list2 = await listSavedSignatures();
  assert.equal(list2.some((s) => s.id === sig.id), false);
});

test('V2.7 pdfAnnotationExport: normToPdfPoint handles 0/90/180/270 rotations & exportAnnotatedPdf embeds all annotation types', async () => {
  const p0 = normToPdfPoint(0.25, 0.25, 400, 800, 0);
  assert.deepEqual(p0, { x: 100, y: 600 });

  const p90 = normToPdfPoint(0.25, 0.25, 400, 800, 90);
  assert.deepEqual(p90, { x: 300, y: 600 });

  const p180 = normToPdfPoint(0.25, 0.25, 400, 800, 180);
  assert.deepEqual(p180, { x: 300, y: 200 });

  const p270 = normToPdfPoint(0.25, 0.25, 400, 800, 270);
  assert.deepEqual(p270, { x: 100, y: 200 });

  // Build real 2-page PDF and embed every V2.7 annotation type
  const srcDoc = await PDFDocument.create();
  srcDoc.addPage([595, 842]);
  srcDoc.addPage([595, 842]);
  const srcBytes = await srcDoc.save();

  const annotations = [
    {
      id: 'mk-hl',
      type: 'markup',
      style: 'highlight',
      pageNumber: 1,
      color: '#FACC15',
      opacity: 0.36,
      rects: [{ x: 0.1, y: 0.15, width: 0.45, height: 0.03 }],
    },
    {
      id: 'mk-ul',
      type: 'markup',
      style: 'underline',
      pageNumber: 1,
      color: '#E11D48',
      opacity: 0.9,
      rects: [{ x: 0.1, y: 0.22, width: 0.35, height: 0.025 }],
    },
    {
      id: 'mk-st',
      type: 'markup',
      style: 'strikethrough',
      pageNumber: 1,
      color: '#111111',
      opacity: 0.9,
      rects: [{ x: 0.1, y: 0.28, width: 0.3, height: 0.025 }],
    },
    {
      id: 'stroke-ink',
      type: 'stroke',
      mode: 'pen',
      pageNumber: 1,
      color: '#E11D48',
      widthNorm: 0.005,
      opacity: 0.95,
      points: [
        { x: 0.15, y: 0.4 },
        { x: 0.35, y: 0.45 },
        { x: 0.55, y: 0.42 },
      ],
    },
    {
      id: 'stroke-marker',
      type: 'stroke',
      mode: 'marker',
      pageNumber: 2,
      color: '#10B981',
      widthNorm: 0.018,
      opacity: 0.35,
      points: [
        { x: 0.2, y: 0.3 },
        { x: 0.7, y: 0.32 },
      ],
    },
    {
      id: 'sig-1',
      type: 'signature',
      pageNumber: 1,
      dataUrl: TINY_PNG_DATA_URL,
      x: 0.55,
      y: 0.65,
      width: 0.25,
      height: 0.08,
    },
    {
      id: 'note-1',
      type: 'note',
      pageNumber: 2,
      x: 0.6,
      y: 0.5,
      color: '#38BDF8',
      text: 'مراجعة الصفحة الثانية — Review page 2',
    },
  ];

  const exported = await exportAnnotatedPdf(srcBytes, annotations);
  assert.ok(exported instanceof Uint8Array);
  assert.ok(exported.byteLength > srcBytes.byteLength);

  // Verify exported PDF reloads cleanly with pdf-lib and preserves 2 pages
  const reloaded = await PDFDocument.load(exported);
  assert.equal(reloaded.getPageCount(), 2);
});
