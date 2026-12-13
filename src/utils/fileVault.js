/**
 * Ahmed's Paper V2.6 — Local IndexedDB File Vault & Focus Reader Metadata Engine
 * Stores imported, scanned, and generated PDF binaries + reading state (lastReadPage,
 * bookmarks, highlights, favorites, and folder paths) 100% locally on device.
 * Gracefully falls back to an in-memory Map in Node unit tests or restricted contexts.
 */

import { normalizeAnnotationCoordinates } from './annotationEngine.js';

export const VAULT_DB_NAME = 'ahmeds_paper_vault_v26';
export const VAULT_DB_VERSION = 5;
export const VAULT_STORE_FILES = 'files';
export const VAULT_STORE_SIGNATURES = 'signatures';
export const VAULT_STORE_STAMPS = 'stamps';
export const VAULT_STORE_FONTS = 'fonts';
export const VAULT_STORE_FOLDERS = 'folders';

export const READER_TONES = ['original', 'smart-dark', 'sepia'];

export function normalizeReaderTone(tone) {
  if (tone === 'smart-dark' || tone === 'oled-dark' || tone === 'dim') return 'smart-dark';
  if (tone === 'sepia') return 'sepia';
  return 'original';
}

export function normalizeBookmarkEntry(entry, totalPages = 9999) {
  if (typeof entry === 'number' && Number.isFinite(entry)) {
    const p = clampPageNumber(entry, totalPages);
    return {
      id: `bm-p${p}`,
      pageNumber: p,
      label: '',
      createdAt: 0,
    };
  }
  if (entry && typeof entry === 'object') {
    const rawPage = entry.pageNumber ?? entry.page;
    if (typeof rawPage === 'number' && Number.isFinite(rawPage)) {
      const p = clampPageNumber(rawPage, totalPages);
      return {
        id: String(entry.id || `bm-p${p}`),
        pageNumber: p,
        label: String(entry.label || '').trim().slice(0, 120),
        createdAt: Number(entry.createdAt) || 0,
      };
    }
  }
  return null;
}

export function normalizeBookmarkList(bookmarks, totalPages = 9999) {
  const byPage = new Map();
  for (const raw of Array.isArray(bookmarks) ? bookmarks : []) {
    const norm = normalizeBookmarkEntry(raw, totalPages);
    if (!norm) continue;
    const prev = byPage.get(norm.pageNumber);
    if (!prev || (!prev.label && norm.label)) {
      byPage.set(norm.pageNumber, norm);
    }
  }
  return Array.from(byPage.values()).sort((a, b) => a.pageNumber - b.pageNumber);
}

export function clampPageNumber(page, totalPages) {
  const max = Math.max(1, Number(totalPages) || 1);
  const num = Math.floor(Number(page) || 1);
  return Math.max(1, Math.min(max, num));
}

export function normalizePathLabel(customPath, sourceType = 'imported') {
  if (customPath && String(customPath).trim()) {
    const cleaned = String(customPath).trim().replace(/\\/g, '/');
    return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  }
  switch (sourceType) {
    case 'scanned':
      return "/Ahmed's Paper/Scans";
    case 'generated':
      return "/Ahmed's Paper/Studio";
    case 'linked':
      return '/Device/Folder';
    case 'guide':
      return "/Ahmed's Paper/Guides";
    case 'external':
      return '/External/Opened';
    default:
      return '/Device/Imported';
  }
}

/**
 * Normalizes Arabic & English text for forgiving, instant in-document and library search:
 * strips Arabic tashkeel (diacritics) and unifies Alef/Alef-Maksura/Teh-Marbuta forms.
 */
export function normalizeSearchString(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure filtering & sorting for the File-First Home screen.
 * Tabs: 'library' (default; alias 'recent') | 'downloads' | 'folders' | 'favorites' | legacy 'all'
 * sortBy: 'recent' | 'name' | 'size'
 */
export function filterVaultFiles(
  files,
  { filterTab = 'library', sortBy = 'recent', sortOrder = 'desc', folderId = null, query = '' } = {}
) {
  const list = Array.isArray(files) ? [...files] : [];
  const normQuery = normalizeSearchString(query);

  let filtered = list;
  if (filterTab === 'favorites') {
    filtered = filtered.filter((f) => Boolean(f.favorite));
  } else if (filterTab === 'downloads') {
    filtered = filtered.filter((f) => Boolean(f.isGenerated));
  } else if (filterTab === 'folders' && folderId) {
    filtered = filtered.filter((f) => f.folderId === folderId);
  }

  if (normQuery) {
    filtered = filtered.filter((f) => {
      const hay = normalizeSearchString(`${f.name || ''} ${f.sourceTool || ''}`);
      return hay.includes(normQuery);
    });
  }

  if (filterTab === 'downloads') {
    filtered.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } else if (filterTab === 'all') {
    filtered.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } else if (sortBy === 'name') {
    filtered.sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'ar', { sensitivity: 'base' })
    );
  } else if (sortBy === 'size') {
    filtered.sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0));
  } else {
    filtered.sort((a, b) => (b.lastOpened || b.createdAt || 0) - (a.lastOpened || a.createdAt || 0));
  }

  if (sortOrder === 'asc') {
    filtered.reverse();
  }

  return filtered;
}

export function computeVaultStats(files) {
  const list = Array.isArray(files) ? files : [];
  const seenIds = new Set();
  let count = 0;
  let totalBytes = 0;
  let favoritesCount = 0;
  let highlightsCount = 0;
  for (const item of list) {
    if (!item) continue;
    const key = item.id ? String(item.id) : null;
    if (key && seenIds.has(key)) continue;
    if (key) seenIds.add(key);
    count += 1;
    totalBytes += Number(item?.size) || 0;
    if (item?.favorite) favoritesCount += 1;
    const annLen = Array.isArray(item?.annotations) ? item.annotations.length : 0;
    const hlLen = Array.isArray(item?.highlights) ? item.highlights.length : 0;
    highlightsCount += Math.max(annLen, hlLen);
  }
  return {
    count,
    totalBytes,
    favoritesCount,
    highlightsCount,
  };
}

/**
 * Pure full-text search across extracted PDF page strings.
 * Returns flat array of matches: { id, pageNumber, matchIndex, snippet }.
 */
export function searchDocumentText(pagesText, rawQuery) {
  const normQuery = normalizeSearchString(rawQuery);
  if (!normQuery || !Array.isArray(pagesText)) return [];

  const results = [];
  for (let i = 0; i < pagesText.length; i++) {
    const entry = pagesText[i];
    const pageNumber =
      entry && typeof entry === 'object' && entry.pageNumber
        ? Number(entry.pageNumber)
        : i + 1;
    const rawPage =
      entry && typeof entry === 'object' ? String(entry.text || '') : String(entry || '');
    const normPage = normalizeSearchString(rawPage);
    if (!normPage) continue;

    let searchFrom = 0;
    let occurrence = 0;
    while (searchFrom < normPage.length) {
      const idx = normPage.indexOf(normQuery, searchFrom);
      if (idx === -1) break;
      const start = Math.max(0, idx - 28);
      const end = Math.min(normPage.length, idx + normQuery.length + 36);
      const snippet = normPage.slice(start, end).trim();
      results.push({
        id: `m-${pageNumber}-${occurrence}`,
        pageNumber,
        matchIndex: occurrence,
        snippet: `${start > 0 ? '…' : ''}${snippet}${end < normPage.length ? '…' : ''}`,
      });
      occurrence += 1;
      searchFrom = idx + Math.max(1, normQuery.length);
      if (results.length >= 250) return results;
    }
  }
  return results;
}

/**
 * Creates a lightweight metadata projection (omitting the binary blob) for fast UI listing.
 */
export function toVaultMetadata(record) {
  if (!record) return null;
  const { blob: _blob, ...meta } = record;
  return {
    ...meta,
    docType: meta.docType || inferDocTypeFromName(meta.name, 'pdf'),
    isGenerated: Boolean(meta.isGenerated),
    sourceTool: meta.sourceTool || null,
    folderId: meta.folderId || null,
    nativePath: meta.nativePath || null,
    nativeWebUrl: meta.nativeWebUrl || null,
    readerThemeOverride: meta.readerThemeOverride
      ? normalizeReaderTone(meta.readerThemeOverride)
      : null,
    autoCropMargins: Boolean(meta.autoCropMargins),
    bookmarks: normalizeBookmarkList(meta.bookmarks, meta.pageCount || 1),
    highlights: Array.isArray(meta.highlights) ? meta.highlights : [],
    annotations: Array.isArray(meta.annotations) ? meta.annotations : [],
    lastReadPage: clampPageNumber(meta.lastReadPage || 1, meta.pageCount || 1),
    favorite: Boolean(meta.favorite),
  };
}

// =========================================================================
// IndexedDB Storage Driver (with safe in-memory fallback for Node/private mode)
// =========================================================================

const memoryStore = new Map();
const memorySignaturesStore = new Map();
const memoryStampsStore = new Map();
const memoryFontsStore = new Map();
const memoryFoldersStore = new Map();
let dbPromise = null;

function hasIndexedDb() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openVaultDb() {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(VAULT_STORE_FILES)) {
          const store = db.createObjectStore(VAULT_STORE_FILES, { keyPath: 'id' });
          store.createIndex('lastOpened', 'lastOpened', { unique: false });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(VAULT_STORE_SIGNATURES)) {
          const sigStore = db.createObjectStore(VAULT_STORE_SIGNATURES, { keyPath: 'id' });
          sigStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(VAULT_STORE_STAMPS)) {
          const stampStore = db.createObjectStore(VAULT_STORE_STAMPS, { keyPath: 'id' });
          stampStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(VAULT_STORE_FONTS)) {
          const fontStore = db.createObjectStore(VAULT_STORE_FONTS, { keyPath: 'id' });
          fontStore.createIndex('createdAt', 'createdAt', { unique: false });
          fontStore.createIndex('category', 'category', { unique: false });
        }
        if (!db.objectStoreNames.contains(VAULT_STORE_FOLDERS)) {
          const folderStore = db.createObjectStore(VAULT_STORE_FOLDERS, { keyPath: 'id' });
          folderStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function runTx(db, mode, fn, storeName = VAULT_STORE_FILES) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = fn(store);
      if (req && typeof req === 'object' && 'onsuccess' in req) {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } else {
        tx.oncomplete = () => resolve(req);
        tx.onerror = () => reject(tx.error);
      }
    } catch (err) {
      reject(err);
    }
  });
}

function toArrayBufferCopy(bytesOrBuffer) {
  if (!bytesOrBuffer) return new ArrayBuffer(0);
  if (bytesOrBuffer instanceof ArrayBuffer) {
    return bytesOrBuffer.slice(0);
  }
  if (ArrayBuffer.isView(bytesOrBuffer)) {
    return bytesOrBuffer.buffer.slice(
      bytesOrBuffer.byteOffset,
      bytesOrBuffer.byteOffset + bytesOrBuffer.byteLength
    );
  }
  return new ArrayBuffer(0);
}

export async function listVaultFiles() {
  const db = await openVaultDb();
  if (!db) {
    return Array.from(memoryStore.values()).map(toVaultMetadata);
  }
  try {
    const all = await runTx(db, 'readonly', (store) => store.getAll());
    return (Array.isArray(all) ? all : []).map(toVaultMetadata);
  } catch {
    return Array.from(memoryStore.values()).map(toVaultMetadata);
  }
}

export async function getVaultFileById(id) {
  if (!id) return null;
  const db = await openVaultDb();
  if (!db) {
    return memoryStore.get(id) || null;
  }
  try {
    const rec = await runTx(db, 'readonly', (store) => store.get(id));
    return rec || memoryStore.get(id) || null;
  } catch {
    return memoryStore.get(id) || null;
  }
}

export async function getVaultFileBytes(id) {
  const rec = await getVaultFileById(id);
  if (!rec || !rec.blob) return null;
  return new Uint8Array(toArrayBufferCopy(rec.blob));
}

export function inferDocTypeFromName(name = '', fallback = 'pdf') {
  const lower = String(name || '').toLowerCase();
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.pdf')) return 'pdf';
  return fallback;
}

export async function savePdfToVault({
  id,
  name,
  bytes,
  size = null,
  pageCount = 1,
  path,
  sourceType = 'imported',
  docType,
  thumbnailDataUrl = null,
  favorite = false,
  lastReadPage = 1,
  isGenerated = false,
  sourceTool = null,
  folderId = null,
  nativePath = null,
  nativeWebUrl = null,
}) {
  const now = Date.now();
  const safeName = String(name || 'document.pdf').trim() || 'document.pdf';
  const resolvedDocType = docType || inferDocTypeFromName(safeName, 'pdf');
  const buf = bytes ? toArrayBufferCopy(bytes) : new ArrayBuffer(0);
  const resolvedSize = buf.byteLength > 0 ? buf.byteLength : Math.max(0, Number(size) || 0);
  const record = {
    id: id || `pdf-${now}-${Math.random().toString(36).slice(2, 8)}`,
    name: safeName,
    docType: resolvedDocType,
    size: resolvedSize,
    pageCount: Math.max(1, Number(pageCount) || 1),
    path: normalizePathLabel(path, sourceType),
    sourceType,
    isGenerated: Boolean(isGenerated),
    sourceTool: sourceTool ? String(sourceTool).trim() : null,
    folderId: folderId || null,
    nativePath: nativePath ? String(nativePath) : null,
    nativeWebUrl: nativeWebUrl ? String(nativeWebUrl) : null,
    readerThemeOverride: null,
    autoCropMargins: false,
    createdAt: now,
    lastOpened: now,
    lastReadPage: clampPageNumber(lastReadPage, pageCount),
    favorite: Boolean(favorite),
    thumbnailDataUrl: thumbnailDataUrl || null,
    bookmarks: [],
    highlights: [],
    annotations: [],
    blob: buf,
  };

  memoryStore.set(record.id, record);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(record));
    } catch {
      // Memory fallback still holds the record
    }
  }
  return toVaultMetadata(record);
}

/**
 * Single-copy IndexedDB helper for ALL tool-generated/exported outputs ("التحميلات").
 * Stores the file ONCE in VAULT_STORE_FILES with `isGenerated: true` and `sourceTool` metadata.
 */
export async function saveGeneratedDocument({
  id,
  name,
  bytes,
  pageCount = 1,
  docType,
  sourceTool = 'أدوات التطبيق',
  thumbnailDataUrl = null,
  folderId = null,
  nativePath = null,
  nativeWebUrl = null,
  path = null,
}) {
  const isScan = sourceTool === 'الماسح' || sourceTool === 'Scanner';
  return savePdfToVault({
    id,
    name,
    bytes,
    pageCount,
    docType,
    path: path || (nativePath ? '/Download/MIRVA/AhmedsPaper' : undefined),
    sourceType: isScan ? 'scanned' : 'generated',
    isGenerated: true,
    sourceTool,
    thumbnailDataUrl,
    folderId,
    nativePath,
    nativeWebUrl,
  });
}

export async function updateVaultFileMeta(id, patchOrUpdater) {
  const existing = await getVaultFileById(id);
  if (!existing) return null;

  const patch = typeof patchOrUpdater === 'function' ? patchOrUpdater(existing) : patchOrUpdater;
  const updated = {
    ...existing,
    ...patch,
    id: existing.id,
    blob: existing.blob,
  };
  memoryStore.set(updated.id, updated);

  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(updated));
    } catch {
      // Keep memory copy updated
    }
  }
  return toVaultMetadata(updated);
}

export async function renameVaultFile(id, nextName) {
  const trimmed = String(nextName || '').trim();
  if (!trimmed) return null;
  const existing = await getVaultFileById(id);
  const docType = existing?.docType || inferDocTypeFromName(existing?.name || '', 'pdf');
  const ext = docType === 'docx' ? '.docx' : docType === 'pptx' ? '.pptx' : '.pdf';
  const finalName = trimmed.toLowerCase().endsWith(ext) ? trimmed : `${trimmed}${ext}`;
  return updateVaultFileMeta(id, { name: finalName });
}

export async function toggleVaultFileFavorite(id) {
  return updateVaultFileMeta(id, (existing) => ({
    favorite: !existing.favorite,
  }));
}

export async function touchVaultFileOpened(id, lastReadPage = null) {
  return updateVaultFileMeta(id, (existing) => ({
    lastOpened: Date.now(),
    ...(lastReadPage !== null
      ? { lastReadPage: clampPageNumber(lastReadPage, existing.pageCount) }
      : {}),
  }));
}

export async function saveVaultLastReadPage(id, pageNumber, totalPages = null) {
  return updateVaultFileMeta(id, (existing) => {
    const resolvedTotal = Math.max(
      1,
      Number(totalPages) || Number(existing.pageCount) || 1
    );
    return {
      pageCount: resolvedTotal,
      lastReadPage: clampPageNumber(pageNumber, resolvedTotal),
      lastOpened: Date.now(),
    };
  });
}

export async function toggleVaultBookmark(id, pageNumber, label = '') {
  return updateVaultFileMeta(id, (existing) => {
    const p = clampPageNumber(pageNumber, existing.pageCount);
    const list = normalizeBookmarkList(existing.bookmarks, existing.pageCount);
    const exists = list.some((b) => b.pageNumber === p);
    const next = exists
      ? list.filter((b) => b.pageNumber !== p)
      : [
          ...list,
          {
            id: `bm-p${p}-${Date.now()}`,
            pageNumber: p,
            label: String(label || '').trim().slice(0, 120),
            createdAt: Date.now(),
          },
        ].sort((a, b) => a.pageNumber - b.pageNumber);
    return { bookmarks: next };
  });
}

export async function upsertVaultBookmark(id, { pageNumber, label = '' }) {
  return updateVaultFileMeta(id, (existing) => {
    const p = clampPageNumber(pageNumber, existing.pageCount);
    const cleanLabel = String(label || '').trim().slice(0, 120);
    const list = normalizeBookmarkList(existing.bookmarks, existing.pageCount);
    const idx = list.findIndex((b) => b.pageNumber === p);
    if (idx >= 0) {
      const updated = [...list];
      updated[idx] = { ...updated[idx], label: cleanLabel };
      return { bookmarks: updated };
    }
    return {
      bookmarks: [
        ...list,
        {
          id: `bm-p${p}-${Date.now()}`,
          pageNumber: p,
          label: cleanLabel,
          createdAt: Date.now(),
        },
      ].sort((a, b) => a.pageNumber - b.pageNumber),
    };
  });
}

export async function removeVaultBookmark(id, pageNumberOrId) {
  return updateVaultFileMeta(id, (existing) => {
    const list = normalizeBookmarkList(existing.bookmarks, existing.pageCount);
    return {
      bookmarks: list.filter(
        (b) => b.pageNumber !== pageNumberOrId && b.id !== pageNumberOrId
      ),
    };
  });
}

export async function setVaultBookmarks(id, bookmarks) {
  return updateVaultFileMeta(id, (existing) => ({
    bookmarks: normalizeBookmarkList(bookmarks, existing.pageCount),
  }));
}

export async function saveVaultReaderOverrides(id, overrides = {}) {
  return updateVaultFileMeta(id, (existing) => {
    const next = {};
    if ('readerThemeOverride' in overrides) {
      next.readerThemeOverride = overrides.readerThemeOverride
        ? normalizeReaderTone(overrides.readerThemeOverride)
        : null;
    }
    if ('autoCropMargins' in overrides) {
      next.autoCropMargins = Boolean(overrides.autoCropMargins);
    }
    return { ...next, lastOpened: existing.lastOpened || Date.now() };
  });
}

export async function addVaultHighlight(id, highlight) {
  const item = {
    id: highlight?.id || `hl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    pageNumber: Math.max(1, Number(highlight?.pageNumber) || 1),
    color: ['yellow', 'crimson', 'green'].includes(highlight?.color) ? highlight.color : 'yellow',
    text: String(highlight?.text || '').slice(0, 600),
    note: String(highlight?.note || '').slice(0, 500),
    rects: Array.isArray(highlight?.rects) ? highlight.rects : [],
    createdAt: Date.now(),
  };
  return updateVaultFileMeta(id, (existing) => ({
    highlights: [...(Array.isArray(existing.highlights) ? existing.highlights : []), item],
  }));
}

export async function removeVaultHighlight(id, highlightId) {
  return updateVaultFileMeta(id, (existing) => ({
    highlights: (Array.isArray(existing.highlights) ? existing.highlights : []).filter(
      (h) => h.id !== highlightId
    ),
  }));
}

export async function deleteVaultFile(id) {
  memoryStore.delete(id);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.delete(id));
    } catch {
      // Ignore delete error
    }
  }
}

export async function clearVaultCache({ preserveFavorites = false } = {}) {
  const all = await listVaultFiles();
  for (const file of all) {
    if (preserveFavorites && file.favorite) continue;
    await deleteVaultFile(file.id);
  }
}

export async function saveVaultAnnotations(id, annotations) {
  const clean = Array.isArray(annotations)
    ? annotations
        .filter((item) => item && item.id)
        .map((item, idx) => normalizeAnnotationCoordinates(item, { fallbackZIndex: idx }))
    : [];
  return updateVaultFileMeta(id, {
    annotations: clean,
    highlights: [],
    lastOpened: Date.now(),
  });
}

export async function updateVaultFileBytes(id, bytes, metaPatch = {}) {
  const existing = await getVaultFileById(id);
  if (!existing) return null;
  const buf = toArrayBufferCopy(bytes);
  const updated = {
    ...existing,
    ...metaPatch,
    id: existing.id,
    size: buf.byteLength,
    blob: buf,
    lastOpened: Date.now(),
  };
  memoryStore.set(updated.id, updated);

  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(updated));
    } catch {
      // Keep memory copy updated
    }
  }
  return toVaultMetadata(updated);
}

// =========================================================================
// V2.7 Local Signature Vault (IndexedDB `signatures` store)
// =========================================================================

export async function listSavedSignatures() {
  const db = await openVaultDb();
  if (!db) {
    return Array.from(memorySignaturesStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
  try {
    const all = await runTx(
      db,
      'readonly',
      (store) => store.getAll(),
      VAULT_STORE_SIGNATURES
    );
    return (Array.isArray(all) ? all : []).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  } catch {
    return Array.from(memorySignaturesStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
}

export async function saveSignatureToVault({
  id,
  name = '',
  dataUrl,
  width = 320,
  height = 120,
  color = '#0F172A',
}) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const record = {
    id: id || `sig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || '').trim(),
    dataUrl,
    width: Math.max(20, Number(width) || 320),
    height: Math.max(12, Number(height) || 120),
    aspectRatio: Math.max(0.3, (Number(width) || 320) / Math.max(12, Number(height) || 120)),
    color,
    createdAt: Date.now(),
  };
  memorySignaturesStore.set(record.id, record);

  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(
        db,
        'readwrite',
        (store) => store.put(record),
        VAULT_STORE_SIGNATURES
      );
    } catch {
      // Memory store retains signature
    }
  }
  return record;
}

export async function deleteSavedSignature(id) {
  memorySignaturesStore.delete(id);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(
        db,
        'readwrite',
        (store) => store.delete(id),
        VAULT_STORE_SIGNATURES
      );
    } catch {
      // Ignore delete error
    }
  }
}

// =========================================================================
// V2.9 Local Saved Stamps Vault (IndexedDB `stamps` store)
// =========================================================================

export async function listSavedStamps() {
  const db = await openVaultDb();
  if (!db) {
    return Array.from(memoryStampsStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
  try {
    const all = await runTx(db, 'readonly', (store) => store.getAll(), VAULT_STORE_STAMPS);
    return (Array.isArray(all) ? all : []).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  } catch {
    return Array.from(memoryStampsStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
}

export async function saveStampToVault({
  id,
  name = '',
  dataUrl,
  width = 240,
  height = 240,
}) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const safeW = Math.max(16, Number(width) || 240);
  const safeH = Math.max(16, Number(height) || 240);
  const record = {
    id: id || `stamp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: String(name || '').trim() || 'Stamp',
    dataUrl,
    width: safeW,
    height: safeH,
    aspectRatio: Math.max(0.15, Math.min(8, safeW / safeH)),
    createdAt: Date.now(),
  };
  memoryStampsStore.set(record.id, record);

  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(record), VAULT_STORE_STAMPS);
    } catch {
      // Memory store retains stamp
    }
  }
  return record;
}

export async function deleteSavedStamp(id) {
  memoryStampsStore.delete(id);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.delete(id), VAULT_STORE_STAMPS);
    } catch {
      // Ignore delete error
    }
  }
}

// =========================================================================
// V3.0 Local Custom Text Fonts Vault (IndexedDB `fonts` store)
// =========================================================================

export async function listCustomFonts() {
  const db = await openVaultDb();
  if (!db) {
    return Array.from(memoryFontsStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
  try {
    const all = await runTx(db, 'readonly', (store) => store.getAll(), VAULT_STORE_FONTS);
    return (Array.isArray(all) ? all : []).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  } catch {
    return Array.from(memoryFontsStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
}

export async function saveCustomFontToVault({
  id,
  name,
  category = 'ar',
  cssFamilyKey,
  format = 'truetype',
  fileName = '',
  buffer,
}) {
  const buf = toArrayBufferCopy(buffer);
  if (!buf || buf.byteLength === 0) return null;
  const fontId = id || `font-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const cleanName = String(name || 'Custom Font').trim() || 'Custom Font';
  const cleanCategory = category === 'en' ? 'en' : 'ar';
  const cleanKey =
    cssFamilyKey ||
    `APCustom_${fontId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28)}`;

  const record = {
    id: fontId,
    name: cleanName,
    category: cleanCategory,
    cssFamilyKey: cleanKey,
    format,
    fileName: String(fileName || ''),
    size: buf.byteLength,
    buffer: buf,
    createdAt: Date.now(),
  };

  memoryFontsStore.set(record.id, record);

  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(record), VAULT_STORE_FONTS);
    } catch {
      // Memory fallback holds font record
    }
  }
  return record;
}

export async function deleteCustomFontFromVault(id) {
  memoryFontsStore.delete(id);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.delete(id), VAULT_STORE_FONTS);
    } catch {
      // Ignore delete error
    }
  }
}

// =========================================================================
// V3.0 Custom User Folders Vault (IndexedDB `folders` store)
// =========================================================================

export async function listVaultFolders() {
  const db = await openVaultDb();
  if (!db) {
    return Array.from(memoryFoldersStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
  try {
    const all = await runTx(db, 'readonly', (store) => store.getAll(), VAULT_STORE_FOLDERS);
    return (Array.isArray(all) ? all : []).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  } catch {
    return Array.from(memoryFoldersStore.values()).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
    );
  }
}

export async function createVaultFolder(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const now = Date.now();
  const folder = {
    id: `folder-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    createdAt: now,
    updatedAt: now,
  };
  memoryFoldersStore.set(folder.id, folder);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(folder), VAULT_STORE_FOLDERS);
    } catch {
      // Memory fallback retains folder
    }
  }
  return folder;
}

export async function renameVaultFolder(id, nextName) {
  const cleanName = String(nextName || '').trim();
  if (!id || !cleanName) return null;
  const folders = await listVaultFolders();
  const existing = folders.find((f) => f.id === id) || memoryFoldersStore.get(id);
  if (!existing) return null;
  const updated = {
    ...existing,
    name: cleanName,
    updatedAt: Date.now(),
  };
  memoryFoldersStore.set(updated.id, updated);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.put(updated), VAULT_STORE_FOLDERS);
    } catch {
      // Memory fallback retains updated folder
    }
  }
  return updated;
}

export async function deleteVaultFolder(id) {
  if (!id) return;
  memoryFoldersStore.delete(id);
  const db = await openVaultDb();
  if (db) {
    try {
      await runTx(db, 'readwrite', (store) => store.delete(id), VAULT_STORE_FOLDERS);
    } catch {
      // Ignore delete error
    }
  }
  // Unassign any files that belonged to the deleted folder without deleting the files
  const files = await listVaultFiles();
  for (const file of files) {
    if (file.folderId === id) {
      await updateVaultFileMeta(file.id, { folderId: null });
    }
  }
}

export async function assignFileToFolder(fileId, folderId) {
  if (!fileId) return null;
  return updateVaultFileMeta(fileId, { folderId: folderId || null });
}

export async function applyMergedBackupToVault({ foldersToCreate = [], filePatches = [] } = {}) {
  const db = await openVaultDb();
  for (const folder of foldersToCreate) {
    const record = {
      id: folder.id,
      name: String(folder.name || '').trim(),
      createdAt: Number(folder.createdAt) || Date.now(),
      updatedAt: Date.now(),
    };
    if (!record.name) continue;
    memoryFoldersStore.set(record.id, record);
    if (db) {
      try {
        await runTx(db, 'readwrite', (store) => store.put(record), VAULT_STORE_FOLDERS);
      } catch {
        // Memory fallback retains folder
      }
    }
  }
  for (const item of filePatches) {
    if (!item?.id || !item?.patch) continue;
    await updateVaultFileMeta(item.id, item.patch);
  }
}

export function __resetMemoryVaultForTests() {
  memoryStore.clear();
  memorySignaturesStore.clear();
  memoryStampsStore.clear();
  memoryFontsStore.clear();
  memoryFoldersStore.clear();
}
