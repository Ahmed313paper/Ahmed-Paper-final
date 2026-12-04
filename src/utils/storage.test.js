import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  loadFavorites,
  saveFavorites,
  toggleFavoriteId,
  loadHistory,
  saveHistory,
  addHistoryEntry,
  removeHistoryEntry,
  applyAutoSuffix,
} from './storage.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('Settings load default dark OLED theme and persist updates safely', () => {
  const mem = createMemoryStorage();
  assert.deepEqual(loadSettings(mem), DEFAULT_SETTINGS);

  saveSettings({ theme: 'light', defaultPaperSize: 'A3', autoSuffixAP: true }, mem);
  const loaded = loadSettings(mem);
  assert.equal(loaded.theme, 'light');
  assert.equal(loaded.defaultPaperSize, 'A3');
  assert.equal(loaded.defaultDirection, 'rtl');
  assert.equal(loaded.autoSuffixAP, true);
});

test('Favorites toggle pins/unpins and persists without duplicates', () => {
  const mem = createMemoryStorage();
  let favs = loadFavorites(mem);
  assert.deepEqual(favs, []);

  favs = toggleFavoriteId(favs, 'merge-organize');
  favs = toggleFavoriteId(favs, 'crop-slicer');
  saveFavorites(favs, mem);
  assert.deepEqual(loadFavorites(mem), ['merge-organize', 'crop-slicer']);

  favs = toggleFavoriteId(favs, 'merge-organize');
  saveFavorites(favs, mem);
  assert.deepEqual(loadFavorites(mem), ['crop-slicer']);
});

test('Activity history stores metadata newest-first without binary blobs and supports delete', () => {
  const mem = createMemoryStorage();
  let hist = loadHistory(mem);
  hist = addHistoryEntry(hist, {
    toolId: 'crop-slicer',
    toolName: 'القص وتقطيع الشيتات',
    fileName: 'plan_A4.pdf',
    details: '16 صفحة (A0 ← A4)',
  });
  hist = addHistoryEntry(hist, {
    toolId: 'merge-organize',
    toolName: 'دمج وتنظيم الصفحات',
    fileName: 'book_مقسم.zip',
    details: 'قسمين · 69 صفحة',
  });
  saveHistory(hist, mem);

  const loaded = loadHistory(mem);
  assert.equal(loaded.length, 2);
  assert.equal(loaded[0].fileName, 'book_مقسم.zip');
  assert.equal(loaded[1].fileName, 'plan_A4.pdf');
  assert.equal('bytes' in loaded[0], false);

  const afterDel = removeHistoryEntry(loaded, loaded[0].id);
  saveHistory(afterDel, mem);
  assert.equal(loadHistory(mem).length, 1);
});

test('applyAutoSuffix appends _AP cleanly before file extension without duplicating', () => {
  assert.equal(applyAutoSuffix('ملف_مدمج.pdf', false), 'ملف_مدمج.pdf');
  assert.equal(applyAutoSuffix('ملف_مدمج.pdf', true), 'ملف_مدمج_AP.pdf');
  assert.equal(applyAutoSuffix('ملف_مدمج_AP.pdf', true), 'ملف_مدمج_AP.pdf');
  assert.equal(applyAutoSuffix('كتاب_مقسم.zip', true), 'كتاب_مقسم_AP.zip');
});
