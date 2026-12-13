/**
 * Pure localStorage persistence for Ahmed's Paper v2.0
 * Stores ONLY favorites, preferences, and lightweight metadata history (never PDF binaries).
 */

export const STORAGE_KEYS = {
  SETTINGS: 'ahmeds_paper_v2_settings',
  FAVORITES: 'ahmeds_paper_v2_favorites',
  HISTORY: 'ahmeds_paper_v2_history',
};

export const DEFAULT_SETTINGS = {
  theme: 'oled', // 'oled' | 'light'
  language: 'ar', // 'ar' | 'en'
  defaultPaperSize: 'A4', // 'A4' | 'A3'
  defaultDirection: 'rtl', // 'rtl' | 'ltr'
  autoSuffixAP: false,
  soundEnabled: true,
  hapticsEnabled: true,
  defaultReaderTheme: 'normal', // 'normal' | 'smart-dark' | 'sepia'
  defaultScrollMode: 'continuous', // 'continuous' | 'single'
  pdfRenderQuality: 'balanced', // 'balanced' | 'high'
  keepScreenAwake: false,
};

export const MAX_HISTORY_ENTRIES = 100;

function safeGetStorage(storage) {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function normalizeDefaultReaderTheme(raw) {
  if (raw === 'smart-dark' || raw === 'oled-dark' || raw === 'dim') return 'smart-dark';
  if (raw === 'sepia') return 'sepia';
  return 'normal';
}

export function loadSettings(storage) {
  const store = safeGetStorage(storage);
  if (!store) return { ...DEFAULT_SETTINGS };
  try {
    const raw = store.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_SETTINGS };
    }
    const migratedTheme = parsed.theme === 'light' ? 'light' : 'oled';
    // Persist automatic migration when legacy 'dark' or 'system' was stored
    if (parsed.theme && parsed.theme !== migratedTheme) {
      try {
        store.setItem(
          STORAGE_KEYS.SETTINGS,
          JSON.stringify({ ...parsed, theme: migratedTheme })
        );
      } catch {
        // Ignore storage write errors
      }
    }
    return {
      theme: migratedTheme,
      language: ['ar', 'en'].includes(parsed.language) ? parsed.language : 'ar',
      defaultPaperSize: ['A4', 'A3'].includes(parsed.defaultPaperSize)
        ? parsed.defaultPaperSize
        : 'A4',
      defaultDirection: ['rtl', 'ltr'].includes(parsed.defaultDirection)
        ? parsed.defaultDirection
        : 'rtl',
      autoSuffixAP: Boolean(parsed.autoSuffixAP),
      soundEnabled: parsed.soundEnabled !== false,
      hapticsEnabled: parsed.hapticsEnabled !== false,
      defaultReaderTheme: normalizeDefaultReaderTheme(parsed.defaultReaderTheme),
      defaultScrollMode: ['continuous', 'single'].includes(parsed.defaultScrollMode)
        ? parsed.defaultScrollMode
        : 'continuous',
      pdfRenderQuality: ['balanced', 'high'].includes(parsed.pdfRenderQuality)
        ? parsed.pdfRenderQuality
        : 'balanced',
      keepScreenAwake: Boolean(parsed.keepScreenAwake),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings, storage) {
  const store = safeGetStorage(storage);
  const rawMerged = { ...DEFAULT_SETTINGS, ...settings };
  const merged = {
    ...rawMerged,
    theme: rawMerged.theme === 'light' ? 'light' : 'oled',
  };
  if (store) {
    try {
      store.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(merged));
    } catch {
      // Ignore quota errors
    }
  }
  return merged;
}

export function loadFavorites(storage) {
  const store = safeGetStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEYS.FAVORITES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavorites(favoriteIds, storage) {
  const store = safeGetStorage(storage);
  const unique = Array.from(new Set((favoriteIds || []).filter((id) => typeof id === 'string')));
  if (store) {
    try {
      store.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(unique));
    } catch {
      // Ignore quota errors
    }
  }
  return unique;
}

export function toggleFavoriteId(currentFavorites, toolId) {
  const list = Array.isArray(currentFavorites) ? currentFavorites : [];
  if (list.includes(toolId)) {
    return list.filter((id) => id !== toolId);
  }
  return [...list, toolId];
}

export function loadHistory(storage) {
  const store = safeGetStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEYS.HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHistory(entries, storage) {
  const store = safeGetStorage(storage);
  const trimmed = (entries || []).slice(0, MAX_HISTORY_ENTRIES);
  if (store) {
    try {
      store.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(trimmed));
    } catch {
      // Ignore quota errors
    }
  }
  return trimmed;
}

export function createHistoryEntry({ toolId, toolName, fileName, details = '' }) {
  return {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    toolId: String(toolId || ''),
    toolName: String(toolName || ''),
    fileName: String(fileName || 'ملف.pdf'),
    details: String(details || ''),
    timestamp: new Date().toISOString(),
  };
}

export function addHistoryEntry(currentEntries, payload) {
  const entry = createHistoryEntry(payload);
  return [entry, ...(Array.isArray(currentEntries) ? currentEntries : [])].slice(
    0,
    MAX_HISTORY_ENTRIES
  );
}

export function removeHistoryEntry(currentEntries, entryId) {
  return (Array.isArray(currentEntries) ? currentEntries : []).filter((e) => e.id !== entryId);
}

export function applyAutoSuffix(fileName, enabled) {
  if (!enabled || !fileName) return fileName;
  const str = String(fileName);
  const extMatch = str.match(/(\.[^.]+)$/);
  if (!extMatch) {
    return str.endsWith('_AP') ? str : `${str}_AP`;
  }
  const ext = extMatch[1];
  const base = str.slice(0, -ext.length);
  if (base.endsWith('_AP')) return str;
  return `${base}_AP${ext}`;
}

export function formatArabicRelativeTime(isoString, lang = 'ar') {
  try {
    const date = new Date(isoString);
    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (lang === 'en') {
      if (diffMin < 1) return 'Just now';
      if (diffMin === 1) return '1 min ago';
      if (diffMin < 60) return `${diffMin} mins ago`;
      const diffHours = Math.floor(diffMin / 60);
      if (diffHours === 1) return '1 hr ago';
      if (diffHours < 24) return `${diffHours} hrs ago`;
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (diffMin < 1) return 'الآن';
    if (diffMin === 1) return 'منذ دقيقة';
    if (diffMin === 2) return 'منذ دقيقتين';
    if (diffMin < 60) return `منذ ${diffMin} دقيقة`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours === 1) return 'منذ ساعة';
    if (diffHours === 2) return 'منذ ساعتين';
    if (diffHours < 24) return `منذ ${diffHours} ساعات`;
    return date.toLocaleDateString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}
