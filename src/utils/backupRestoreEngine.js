/**
 * Ahmed's Paper V3.0 — Local JSON Backup & Merge-Safe Restore Engine
 * Exports/imports a single portable .json snapshot containing:
 *   - User Settings & Reading Preferences
 *   - Tool Favorites (pinned Actions tools)
 *   - Custom Folder Structure
 *   - Per-Document Metadata (annotations, custom labeled bookmarks, favorite flag,
 *     folder assignment, lastReadPage, per-document reader theme & auto-crop overrides)
 * Never embeds bloated PDF binaries; validates schema and merges cleanly without
 * overwriting newly created local folders, bookmarks, or annotations.
 */

import { DEFAULT_SETTINGS, normalizeDefaultReaderTheme } from './storage.js';
import {
  normalizeBookmarkList,
  normalizeReaderTone,
  normalizeSearchString,
} from './fileVault.js';
import { sanitizeTextInput } from './fileSecurityValidator.js';

export const BACKUP_SCHEMA_VERSION = 1;
export const BACKUP_APP_IDENTIFIER = "Ahmed's Paper";

export function formatBackupFilename(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `ahmed-paper-backup-${yyyy}-${mm}-${dd}.json`;
}

const VALID_APP_THEMES = ['dark', 'light', 'system'];
const VALID_LANGUAGES = ['ar', 'en'];
const VALID_PAPER_SIZES = ['A4', 'A3'];
const VALID_DIRECTIONS = ['rtl', 'ltr'];
const VALID_SCROLL_MODES = ['continuous', 'single'];

function buildDocumentFingerprint(doc) {
  const normName = normalizeSearchString(doc?.name || '');
  const size = Math.max(0, Number(doc?.size) || 0);
  return `${normName}::${size}`;
}

function sanitizeSettingsSnapshot(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    theme: VALID_APP_THEMES.includes(src.theme) ? src.theme : DEFAULT_SETTINGS.theme,
    language: VALID_LANGUAGES.includes(src.language) ? src.language : DEFAULT_SETTINGS.language,
    defaultPaperSize: VALID_PAPER_SIZES.includes(src.defaultPaperSize)
      ? src.defaultPaperSize
      : DEFAULT_SETTINGS.defaultPaperSize,
    defaultDirection: VALID_DIRECTIONS.includes(src.defaultDirection)
      ? src.defaultDirection
      : DEFAULT_SETTINGS.defaultDirection,
    autoSuffixAP: Boolean(src.autoSuffixAP),
    soundEnabled: src.soundEnabled !== false,
    hapticsEnabled: src.hapticsEnabled !== false,
    defaultReaderTheme: normalizeDefaultReaderTheme(src.defaultReaderTheme),
    defaultScrollMode: VALID_SCROLL_MODES.includes(src.defaultScrollMode)
      ? src.defaultScrollMode
      : DEFAULT_SETTINGS.defaultScrollMode,
    keepScreenAwake: Boolean(src.keepScreenAwake),
  };
}

/**
 * Creates a clean, deterministic JSON backup object (zero binary payloads).
 */
export function buildLocalBackupPayload({
  settings = DEFAULT_SETTINGS,
  favorites = [],
  folders = [],
  files = [],
} = {}) {
  const safeFolders = (Array.isArray(folders) ? folders : [])
    .filter((f) => f && f.id && String(f.name || '').trim())
    .map((f) => ({
      id: String(f.id),
      name: sanitizeTextInput(String(f.name || '').trim(), 60),
      createdAt: Number(f.createdAt) || Date.now(),
    }));

  const safeDocuments = (Array.isArray(files) ? files : [])
    .filter((doc) => doc && doc.id && doc.name)
    .map((doc) => ({
      id: String(doc.id),
      name: sanitizeTextInput(String(doc.name), 180),
      size: Math.max(0, Number(doc.size) || 0),
      pageCount: Math.max(1, Number(doc.pageCount) || 1),
      folderId: doc.folderId ? String(doc.folderId) : null,
      favorite: Boolean(doc.favorite),
      lastReadPage: Math.max(1, Number(doc.lastReadPage) || 1),
      readerThemeOverride: doc.readerThemeOverride
        ? normalizeReaderTone(doc.readerThemeOverride)
        : null,
      autoCropMargins: Boolean(doc.autoCropMargins),
      bookmarks: normalizeBookmarkList(doc.bookmarks, doc.pageCount || 9999),
      // Preserve ALL properties on every annotation object (including future layer fields like zIndex, visible, locked, label)
      annotations: Array.isArray(doc.annotations)
        ? doc.annotations
            .filter((a) => a && typeof a === 'object')
            .map((a) => ({ ...a }))
        : [],
    }));

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: BACKUP_APP_IDENTIFIER,
    exportedAt: new Date().toISOString(),
    settings: sanitizeSettingsSnapshot(settings),
    favorites: Array.from(
      new Set((Array.isArray(favorites) ? favorites : []).filter((id) => typeof id === 'string'))
    ),
    folders: safeFolders,
    documentMetadata: safeDocuments,
  };
}

/**
 * Parses and strictly validates an uploaded local backup JSON string.
 */
export function parseAndValidateBackupJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { valid: false, errorCode: 'EMPTY_FILE', data: null };
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, errorCode: 'INVALID_JSON', data: null };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, errorCode: 'INVALID_SCHEMA', data: null };
  }
  if (parsed.app !== BACKUP_APP_IDENTIFIER || typeof parsed.schemaVersion !== 'number') {
    return { valid: false, errorCode: 'UNRECOGNIZED_BACKUP', data: null };
  }
  if (parsed.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return { valid: false, errorCode: 'UNSUPPORTED_VERSION', data: null };
  }

  const folders = Array.isArray(parsed.folders)
    ? parsed.folders
        .filter((f) => f && typeof f === 'object' && String(f.name || '').trim())
        .map((f) => ({
          id: String(f.id || `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
          name: sanitizeTextInput(String(f.name).trim(), 60),
          createdAt: Number(f.createdAt) || Date.now(),
        }))
    : [];

  const documentMetadata = Array.isArray(parsed.documentMetadata)
    ? parsed.documentMetadata
        .filter((d) => d && typeof d === 'object' && d.name)
        .map((d) => ({
          id: String(d.id || ''),
          name: sanitizeTextInput(String(d.name), 180),
          size: Math.max(0, Number(d.size) || 0),
          pageCount: Math.max(1, Number(d.pageCount) || 1),
          folderId: d.folderId ? String(d.folderId) : null,
          favorite: Boolean(d.favorite),
          lastReadPage: Math.max(1, Number(d.lastReadPage) || 1),
          readerThemeOverride: d.readerThemeOverride
            ? normalizeReaderTone(d.readerThemeOverride)
            : null,
          autoCropMargins: Boolean(d.autoCropMargins),
          bookmarks: normalizeBookmarkList(d.bookmarks, d.pageCount || 9999),
          // Preserve ALL annotation properties intact during restore
          annotations: Array.isArray(d.annotations)
            ? d.annotations
                .filter((a) => a && typeof a === 'object' && a.id)
                .map((a) => ({ ...a }))
            : [],
        }))
    : [];

  return {
    valid: true,
    errorCode: null,
    data: {
      schemaVersion: parsed.schemaVersion,
      app: parsed.app,
      exportedAt: parsed.exportedAt || null,
      settings: parsed.settings ? sanitizeSettingsSnapshot(parsed.settings) : null,
      favorites: Array.isArray(parsed.favorites)
        ? Array.from(new Set(parsed.favorites.filter((id) => typeof id === 'string')))
        : [],
      folders,
      documentMetadata,
    },
  };
}

/**
 * Merges a validated backup into existing local state WITHOUT wiping newly created
 * local folders, bookmarks, favorites, or annotations.
 */
export function mergeBackupData({
  backup,
  existingSettings = DEFAULT_SETTINGS,
  existingFavorites = [],
  existingFolders = [],
  existingFiles = [],
}) {
  const safeExistingFolders = Array.isArray(existingFolders) ? existingFolders : [];
  const safeExistingFiles = Array.isArray(existingFiles) ? existingFiles : [];

  // 1. Settings: merge backed-up preferences cleanly over existing settings
  const mergedSettings = backup?.settings
    ? { ...existingSettings, ...backup.settings }
    : { ...existingSettings };

  // 2. Tool favorites: union without duplicates
  const mergedFavorites = Array.from(
    new Set([...(Array.isArray(existingFavorites) ? existingFavorites : []), ...(backup?.favorites || [])])
  );

  // 3. Folders: merge by ID or normalized name; track backupFolderId -> canonicalFolderId map
  const folderIdRemap = new Map();
  const existingById = new Map(safeExistingFolders.map((f) => [f.id, f]));
  const existingByNormName = new Map(
    safeExistingFolders.map((f) => [normalizeSearchString(f.name), f])
  );
  const foldersToCreate = [];

  for (const bFolder of backup?.folders || []) {
    const normName = normalizeSearchString(bFolder.name);
    if (!normName) continue;
    if (existingById.has(bFolder.id)) {
      folderIdRemap.set(bFolder.id, bFolder.id);
    } else if (existingByNormName.has(normName)) {
      folderIdRemap.set(bFolder.id, existingByNormName.get(normName).id);
    } else {
      folderIdRemap.set(bFolder.id, bFolder.id);
      foldersToCreate.push(bFolder);
      existingById.set(bFolder.id, bFolder);
      existingByNormName.set(normName, bFolder);
    }
  }

  // 4. Per-document metadata: match by id first, fallback to (normalized name + byte size)
  const filesById = new Map(safeExistingFiles.map((f) => [f.id, f]));
  const filesByFingerprint = new Map(
    safeExistingFiles.map((f) => [buildDocumentFingerprint(f), f])
  );

  const filePatches = [];
  let bookmarksAdded = 0;
  let annotationsAdded = 0;

  for (const bDoc of backup?.documentMetadata || []) {
    const target =
      (bDoc.id && filesById.get(bDoc.id)) ||
      filesByFingerprint.get(buildDocumentFingerprint(bDoc)) ||
      null;
    if (!target) continue;

    // Merge bookmarks: union by pageNumber; prefer non-empty custom label
    const existingBookmarks = normalizeBookmarkList(target.bookmarks, target.pageCount);
    const incomingBookmarks = normalizeBookmarkList(bDoc.bookmarks, target.pageCount);
    const bookmarkByPage = new Map(existingBookmarks.map((bm) => [bm.pageNumber, bm]));

    for (const bm of incomingBookmarks) {
      const prev = bookmarkByPage.get(bm.pageNumber);
      if (!prev) {
        bookmarkByPage.set(bm.pageNumber, bm);
        bookmarksAdded += 1;
      } else if (!prev.label && bm.label) {
        bookmarkByPage.set(bm.pageNumber, { ...prev, label: bm.label });
        bookmarksAdded += 1;
      }
    }
    const mergedBookmarks = Array.from(bookmarkByPage.values()).sort(
      (a, b) => a.pageNumber - b.pageNumber
    );

    // Merge annotations: union by id (preserving any newer local annotations)
    const existingAnns = Array.isArray(target.annotations) ? target.annotations : [];
    const annById = new Map(existingAnns.map((a) => [a.id, a]));
    for (const ann of bDoc.annotations || []) {
      if (ann?.id && !annById.has(ann.id)) {
        annById.set(ann.id, ann);
        annotationsAdded += 1;
      }
    }
    const mergedAnnotations = Array.from(annById.values());

    // Remap folderId cleanly if target has no folder yet
    const remappedFolderId = bDoc.folderId
      ? folderIdRemap.get(bDoc.folderId) || null
      : null;

    filePatches.push({
      id: target.id,
      patch: {
        favorite: Boolean(target.favorite || bDoc.favorite),
        folderId: target.folderId || remappedFolderId,
        lastReadPage: Math.max(Number(target.lastReadPage) || 1, Number(bDoc.lastReadPage) || 1),
        readerThemeOverride: target.readerThemeOverride || bDoc.readerThemeOverride || null,
        autoCropMargins: Boolean(target.autoCropMargins || bDoc.autoCropMargins),
        bookmarks: mergedBookmarks,
        annotations: mergedAnnotations,
      },
    });
  }

  return {
    mergedSettings,
    mergedFavorites,
    foldersToCreate,
    filePatches,
    stats: {
      foldersAdded: foldersToCreate.length,
      documentsMatched: filePatches.length,
      bookmarksAdded,
      annotationsAdded,
    },
  };
}
