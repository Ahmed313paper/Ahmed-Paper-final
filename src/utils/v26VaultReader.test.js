import test from 'node:test';
import assert from 'node:assert/strict';
import {
  savePdfToVault,
  listVaultFiles,
  getVaultFileBytes,
  renameVaultFile,
  toggleVaultFileFavorite,
  saveVaultLastReadPage,
  toggleVaultBookmark,
  addVaultHighlight,
  removeVaultHighlight,
  deleteVaultFile,
  clearVaultCache,
  filterVaultFiles,
  computeVaultStats,
  normalizeSearchString,
  searchDocumentText,
  normalizeReaderTone,
  clampPageNumber,
  __resetMemoryVaultForTests,
} from './fileVault.js';
import { createFocusReaderSamplePdf } from './samplePdfGenerator.js';

test('normalizeSearchString handles Arabic tashkeel, Alef/Yeh variants, and English case', () => {
  assert.equal(normalizeSearchString('أحمد إسلام آلة'), 'احمد اسلام اله');
  assert.equal(normalizeSearchString('مُذَكِّرَاتُ الطَّالِبِ'), 'مذكرات الطالب');
  assert.equal(normalizeSearchString('  Focus   READER  '), 'focus reader');
});

test('searchDocumentText finds multi-page matches in Arabic and English', () => {
  const pages = [
    { pageNumber: 1, text: 'Welcome to Focus Reader OLED edition' },
    { pageNumber: 2, text: 'هذا ملف تجريبي يحتوي على مُلاحظات أحمد للدراسة' },
    { pageNumber: 3, text: 'Focus mode hides toolbars automatically for focus reading' },
  ];
  const enMatches = searchDocumentText(pages, 'FOCUS');
  assert.equal(enMatches.length, 3);
  assert.equal(enMatches[0].pageNumber, 1);
  assert.equal(enMatches[1].pageNumber, 3);

  const arMatches = searchDocumentText(pages, 'احمد');
  assert.equal(arMatches.length, 1);
  assert.equal(arMatches[0].pageNumber, 2);
});

test('clampPageNumber & normalizeReaderTone sanitize invalid inputs safely', () => {
  assert.equal(clampPageNumber(-5, 10), 1);
  assert.equal(clampPageNumber(99, 10), 10);
  assert.equal(clampPageNumber(4, 10), 4);
  assert.equal(normalizeReaderTone('oled-dark'), 'oled-dark');
  assert.equal(normalizeReaderTone('invalid-tone'), 'original');
});

test('File Vault full CRUD lifecycle: save, rename, favorite, lastReadPage, bookmarks, highlights, clearCache', async () => {
  __resetMemoryVaultForTests();

  const bytesA = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
  const bytesB = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 56, 10, 11]);

  const fileA = await savePdfToVault({
    name: 'Lecture_01.pdf',
    path: "/Ahmed's Paper/Scans",
    bytes: bytesA,
    pageCount: 12,
  });
  const fileB = await savePdfToVault({
    name: 'Anatomy_Notes.pdf',
    path: '/Device/Imported',
    bytes: bytesB,
    pageCount: 24,
  });

  let all = await listVaultFiles();
  assert.equal(all.length, 2);

  // Verify bytes retrieval
  const retrievedBytes = await getVaultFileBytes(fileA.id);
  assert.equal(retrievedBytes.byteLength, bytesA.byteLength);

  // Rename preserves .pdf extension
  const renamed = await renameVaultFile(fileA.id, 'Physics_Chapter_1');
  assert.equal(renamed.name, 'Physics_Chapter_1.pdf');

  // Favorite toggle (PDF files only)
  const favA = await toggleVaultFileFavorite(fileA.id);
  assert.equal(favA.favorite, true);

  // Last read page clamped to pageCount
  const readUpdated = await saveVaultLastReadPage(fileA.id, 9);
  assert.equal(readUpdated.lastReadPage, 9);

  // Bookmarks add & remove
  let bm = await toggleVaultBookmark(fileA.id, 5);
  assert.deepEqual(bm.bookmarks, [5]);
  bm = await toggleVaultBookmark(fileA.id, 2);
  assert.deepEqual(bm.bookmarks, [2, 5]);
  bm = await toggleVaultBookmark(fileA.id, 5);
  assert.deepEqual(bm.bookmarks, [2]);

  // Highlights add & remove
  const hlAdded = await addVaultHighlight(fileA.id, {
    pageNumber: 2,
    color: 'crimson',
    text: 'Key equation',
    note: 'Review before exam',
    rects: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.04 }],
  });
  assert.equal(hlAdded.highlights.length, 1);
  assert.equal(hlAdded.highlights[0].note, 'Review before exam');

  // Filter tabs & stats
  all = await listVaultFiles();
  const favOnly = filterVaultFiles(all, { filterTab: 'favorites' });
  assert.equal(favOnly.length, 1);
  assert.equal(favOnly[0].id, fileA.id);

  const searched = filterVaultFiles(all, { filterTab: 'all', query: 'anatomy' });
  assert.equal(searched.length, 1);
  assert.equal(searched[0].id, fileB.id);

  const stats = computeVaultStats(all);
  assert.equal(stats.count, 2);
  assert.equal(stats.favoritesCount, 1);
  assert.equal(stats.highlightsCount, 1);
  assert.equal(stats.totalBytes, bytesA.byteLength + bytesB.byteLength);

  // Remove highlight
  const hlRemoved = await removeVaultHighlight(fileA.id, hlAdded.highlights[0].id);
  assert.equal(hlRemoved.highlights.length, 0);

  // Clear non-favorites preserves fileA and deletes fileB
  await clearVaultCache({ preserveFavorites: true });
  all = await listVaultFiles();
  assert.equal(all.length, 1);
  assert.equal(all[0].id, fileA.id);

  // Delete remaining file
  await deleteVaultFile(fileA.id);
  all = await listVaultFiles();
  assert.equal(all.length, 0);
});

test('createFocusReaderSamplePdf generates a real valid multi-page PDF document', async () => {
  const sample = await createFocusReaderSamplePdf();
  assert.ok(sample.name.endsWith('.pdf'));
  assert.ok(sample.bytes instanceof Uint8Array);
  assert.ok(sample.bytes.byteLength > 1000);
  // Check PDF magic header %PDF-
  assert.equal(
    String.fromCharCode(sample.bytes[0], sample.bytes[1], sample.bytes[2], sample.bytes[3]),
    '%PDF'
  );
});
