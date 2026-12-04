import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

import {
  LOCAL_APP_VERSION,
  ORDERED_PLATFORM_IDS,
  PLATFORM_META,
  detectUserPlatform,
  resolvePlatformUpdateInfo,
} from './versionUtils.js';
import {
  READY_FONTS_PACK_URL,
  classifyImportedFont,
  detectCategoryFromPath,
  extractFontsFromZipBuffer,
  inspectFontCmapForArabic,
  isIgnoredArchiveEntry,
  isZipArchiveFile,
  normalizeFontNameKey,
} from './fontVaultEngine.js';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  attachEmergencyFlushListeners,
  checkPersistentStorageStatus,
  clearEmergencyDraft,
  createAutoSaveController,
  readEmergencyDraft,
  requestPersistentVaultStorage,
  saveEmergencyDraft,
} from './autoSaveEngine.js';
import {
  MIVRA_CHIME_SPEC,
  getAudioHapticsPrefs,
  isHapticsEnabled,
  playMivraChime,
  syncAudioHapticsPrefs,
} from './soundService.js';
import {
  dismissWelcomePermissions,
  hasDismissedWelcomePermissions,
  inspectAppPermissions,
  requestNotificationsPermission,
  requestStorageAndFilesPermission,
} from './permissionsEngine.js';
import { TRANSLATIONS } from './i18n.js';

/**
 * Helper: build a minimal valid TrueType SFNT buffer with a Format 4 cmap table
 * covering the specified [startCode, endCode] Unicode ranges.
 */
function buildSyntheticSfntWithCmapFormat4(ranges) {
  const segs = [...ranges, [0xffff, 0xffff]];
  const segCount = segs.length;
  const segCountX2 = segCount * 2;
  const searchRange = 2 * Math.pow(2, Math.floor(Math.log2(segCount)));
  const entrySelector = Math.floor(Math.log2(searchRange / 2));
  const rangeShift = segCountX2 - searchRange;

  const subtableLength = 14 + 2 + segCount * 2 * 4;
  const cmapLength = 4 + 8 + subtableLength;
  const cmapOffset = 28;
  const totalBytes = cmapOffset + cmapLength;
  const buf = new ArrayBuffer(totalBytes);
  const view = new DataView(buf);

  view.setUint32(0, 0x00010000, false);
  view.setUint16(4, 1, false);
  view.setUint16(6, 16, false);
  view.setUint16(8, 0, false);
  view.setUint16(10, 0, false);

  view.setUint8(12, 'c'.charCodeAt(0));
  view.setUint8(13, 'm'.charCodeAt(0));
  view.setUint8(14, 'a'.charCodeAt(0));
  view.setUint8(15, 'p'.charCodeAt(0));
  view.setUint32(16, 0, false);
  view.setUint32(20, cmapOffset, false);
  view.setUint32(24, cmapLength, false);

  view.setUint16(cmapOffset, 0, false);
  view.setUint16(cmapOffset + 2, 1, false);
  view.setUint16(cmapOffset + 4, 3, false);
  view.setUint16(cmapOffset + 6, 1, false);
  view.setUint32(cmapOffset + 8, 12, false);

  const st = cmapOffset + 12;
  view.setUint16(st, 4, false);
  view.setUint16(st + 2, subtableLength, false);
  view.setUint16(st + 4, 0, false);
  view.setUint16(st + 6, segCountX2, false);
  view.setUint16(st + 8, searchRange, false);
  view.setUint16(st + 10, entrySelector, false);
  view.setUint16(st + 12, rangeShift, false);

  const endCodeOffset = st + 14;
  const startCodeOffset = endCodeOffset + segCountX2 + 2;
  const idDeltaOffset = startCodeOffset + segCountX2;
  const idRangeOffset = idDeltaOffset + segCountX2;

  segs.forEach(([start, end], i) => {
    view.setUint16(endCodeOffset + i * 2, end, false);
    view.setUint16(startCodeOffset + i * 2, start, false);
    view.setInt16(idDeltaOffset + i * 2, 1, false);
    view.setUint16(idRangeOffset + i * 2, 0, false);
  });

  return new Uint8Array(buf);
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

// =========================================================================
// 1. SMART PLATFORM DETECTION & UPDATE RESOLUTION
// =========================================================================

test('detectUserPlatform accurately identifies Capacitor, iPadOS vs macOS, Windows, Android, Linux', () => {
  const capAndroid = detectUserPlatform({
    window: { Capacitor: { getPlatform: () => 'android' } },
  });
  assert.equal(capAndroid.id, 'android');
  assert.equal(capAndroid.isNativeCapacitor, true);

  const capIos = detectUserPlatform({
    window: { Capacitor: { getPlatform: () => 'ios' } },
  });
  assert.equal(capIos.id, 'ios');
  assert.equal(capIos.isNativeCapacitor, true);

  // Modern iPadOS reports Macintosh UA with maxTouchPoints > 1
  assert.equal(
    detectUserPlatform({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 5,
    }).id,
    'ios'
  );
  // Desktop macOS has maxTouchPoints === 0
  assert.equal(
    detectUserPlatform({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      maxTouchPoints: 0,
    }).id,
    'mac'
  );

  // userAgentData priority
  assert.equal(
    detectUserPlatform({ userAgentDataPlatform: 'Windows', userAgent: 'Mozilla/5.0' }).id,
    'windows'
  );
  assert.equal(
    detectUserPlatform({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
    }).id,
    'linux'
  );
  assert.deepEqual(ORDERED_PLATFORM_IDS, ['android', 'windows', 'ios', 'mac', 'linux']);
  assert.ok(PLATFORM_META.android.labelAr && PLATFORM_META.windows.labelEn);
});

test('resolvePlatformUpdateInfo supports both new per-platform links and legacy version.json fallback', () => {
  const legacyVersionJson = {
    latest: '2.9.0',
    badge: 'V2.9',
    downloads: {
      android: {
        latestUrl: 'https://example.com/app.apk',
        older: [{ version: 'V2.0', url: 'https://example.com/releases' }],
      },
    },
  };
  const androidLegacy = resolvePlatformUpdateInfo(legacyVersionJson, 'android');
  assert.equal(androidLegacy.url, 'https://example.com/app.apk');
  assert.equal(androidLegacy.hasDirectDownload, true);

  const windowsLegacy = resolvePlatformUpdateInfo(legacyVersionJson, 'windows');
  assert.equal(windowsLegacy.hasDirectDownload, false);
  assert.equal(windowsLegacy.meta.id, 'windows');

  const v3VersionJson = {
    latest: '3.0.0',
    downloads: {
      android: { url: 'https://example.com/v3.apk', size: '18.4 MB' },
      windows: { url: 'https://example.com/v3-setup.exe', size: '64 MB' },
    },
  };
  const winV3 = resolvePlatformUpdateInfo(v3VersionJson, 'windows');
  assert.equal(winV3.url, 'https://example.com/v3-setup.exe');
  assert.equal(winV3.size, '64 MB');
  assert.equal(winV3.hasDirectDownload, true);
});

// =========================================================================
// 2. SMART ZIP FONT PACK IMPORTER & DUAL-LAYER AUTO ARABIC/ENGLISH SORTING
// =========================================================================

test('fontVaultEngine detects folder path hints and inspects SFNT cmap for Arabic vs Latin glyphs', () => {
  assert.equal(READY_FONTS_PACK_URL, './downloads/mivra-fonts-pack.zip');
  assert.equal(isZipArchiveFile({ name: 'pack.zip', type: 'application/zip' }), true);
  assert.equal(isZipArchiveFile({ name: 'font.ttf', type: 'font/ttf' }), false);

  assert.equal(isIgnoredArchiveEntry('__MACOSX/._Ignored.ttf'), true);
  assert.equal(isIgnoredArchiveEntry('Arabic/.DS_Store'), true);
  assert.equal(isIgnoredArchiveEntry('Arabic/Cairo-Regular.ttf'), false);

  assert.equal(detectCategoryFromPath('MivraFonts/Arabic/Cairo.ttf'), 'ar');
  assert.equal(detectCategoryFromPath('خطوط عربي/Amiri.otf'), 'ar');
  assert.equal(detectCategoryFromPath('Fonts/English/Inter-Bold.ttf'), 'en');
  assert.equal(detectCategoryFromPath('انكليزي/Roboto.ttf'), 'en');
  assert.equal(detectCategoryFromPath('Mixed/MysteryFont.ttf'), null);

  const arabicSfnt = buildSyntheticSfntWithCmapFormat4([
    [0x0041, 0x005a],
    [0x0621, 0x064a],
  ]);
  const latinOnlySfnt = buildSyntheticSfntWithCmapFormat4([[0x0020, 0x007e]]);

  assert.equal(inspectFontCmapForArabic(arabicSfnt), 'ar');
  assert.equal(inspectFontCmapForArabic(latinOnlySfnt), 'en');

  // Priority 1: Folder hint wins over glyph inspection
  const pathWins = classifyImportedFont({
    path: 'English/Custom.ttf',
    bytes: arabicSfnt,
    fallbackCategory: 'ar',
  });
  assert.equal(pathWins.category, 'en');
  assert.equal(pathWins.reason, 'folder-hint');

  // Priority 2: Glyph cmap inspection when path is neutral
  const cmapAr = classifyImportedFont({
    path: 'Fonts/NeutralA.ttf',
    bytes: arabicSfnt,
    fallbackCategory: 'en',
  });
  assert.equal(cmapAr.category, 'ar');
  assert.equal(cmapAr.reason, 'cmap-arabic');

  const cmapEn = classifyImportedFont({
    path: 'Fonts/NeutralB.ttf',
    bytes: latinOnlySfnt,
    fallbackCategory: 'ar',
  });
  assert.equal(cmapEn.category, 'en');
  assert.equal(cmapEn.reason, 'cmap-latin');

  // Fallback when bytes are not inspectable and path is neutral
  const fallbackRes = classifyImportedFont({
    path: 'Fonts/WebFont.woff2',
    bytes: new Uint8Array([0x77, 0x4f, 0x46, 0x32]),
    fallbackCategory: 'en',
  });
  assert.equal(fallbackRes.category, 'en');
  assert.equal(fallbackRes.reason, 'fallback');
  assert.equal(normalizeFontNameKey('Cairo Regular!'), 'cairo regular');
});

test('extractFontsFromZipBuffer unzips fonts, skips macOS junk & duplicates, and sorts AR/EN', async () => {
  const arabicSfnt = buildSyntheticSfntWithCmapFormat4([[0x0621, 0x064a]]);
  const latinSfnt = buildSyntheticSfntWithCmapFormat4([[0x0041, 0x007a]]);

  const zip = new JSZip();
  zip.file('__MACOSX/._Ignored.ttf', arabicSfnt);
  zip.file('Fonts/.DS_Store', 'junk');
  zip.file('Fonts/readme.txt', 'hello');
  zip.file('Arabic/Tajawal-Regular.ttf', latinSfnt);
  zip.file('Mixed/Almarai-Bold.ttf', arabicSfnt);
  zip.file('Mixed/JetBrains-Mono.ttf', latinSfnt);
  zip.file('English/ExistingFont.ttf', latinSfnt);

  const zipBuf = await zip.generateAsync({ type: 'arraybuffer' });
  const extracted = await extractFontsFromZipBuffer(zipBuf, {
    fallbackCategory: 'ar',
    existingNames: ['ExistingFont'],
  });

  assert.equal(extracted.items.length, 3);
  assert.equal(extracted.skippedDuplicates, 1);
  assert.equal(extracted.limitReached, false);

  const byName = new Map(extracted.items.map((item) => [item.name, item]));
  assert.equal(byName.get('Tajawal Regular')?.category, 'ar');
  assert.equal(byName.get('Almarai Bold')?.category, 'ar');
  assert.equal(byName.get('JetBrains Mono')?.category, 'en');
});

// =========================================================================
// 3. 4-TIER BULLETPROOF AUTO-SAVE & RECOVERY ENGINE
// =========================================================================

test('createAutoSaveController debounces saves and transitions saving -> saved -> idle', async () => {
  assert.equal(AUTO_SAVE_DEBOUNCE_MS, 400);
  const statuses = [];
  const committed = [];

  const controller = createAutoSaveController({
    delayMs: 30,
    savedResetMs: 40,
    onStatusChange: (s) => statuses.push(s),
    onPersist: async (payload) => {
      committed.push(payload);
    },
  });

  controller.schedule({ step: 1 });
  controller.schedule({ step: 2 });
  assert.equal(controller.hasPending(), true);
  assert.equal(statuses[0], 'saving');

  await new Promise((r) => setTimeout(r, 55));
  assert.equal(committed.length, 1);
  assert.deepEqual(committed[0], { step: 2 });
  assert.ok(statuses.includes('saved'));

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(statuses[statuses.length - 1], 'idle');
  controller.cancel();
});

test('emergency draft storage and lifecycle flush listeners persist and recover edits', () => {
  const mem = createMemoryStorage();
  const ok = saveEmergencyDraft('doc-123', { annotations: [{ id: 'a1' }], lastReadPage: 3 }, mem);
  assert.equal(ok, true);

  const recovered = readEmergencyDraft('doc-123', mem);
  assert.equal(recovered.annotations.length, 1);
  assert.equal(recovered.annotations[0].id, 'a1');
  assert.equal(recovered.lastReadPage, 3);

  clearEmergencyDraft('doc-123', mem);
  assert.equal(readEmergencyDraft('doc-123', mem), null);

  let flushCount = 0;
  const winListeners = {};
  const docListeners = {};
  const mockWin = {
    addEventListener: (evt, fn) => {
      winListeners[evt] = fn;
    },
    removeEventListener: (evt) => {
      delete winListeners[evt];
    },
  };
  const mockDoc = {
    visibilityState: 'hidden',
    addEventListener: (evt, fn) => {
      docListeners[evt] = fn;
    },
    removeEventListener: (evt) => {
      delete docListeners[evt];
    },
  };
  const detach = attachEmergencyFlushListeners({
    onFlush: () => {
      flushCount += 1;
    },
    win: mockWin,
    doc: mockDoc,
  });

  docListeners.visibilitychange?.();
  winListeners.pagehide?.();
  winListeners.beforeunload?.();
  assert.equal(flushCount, 3);
  detach();
  assert.equal(Object.keys(winListeners).length, 0);
});

test('persistent vault storage helpers handle persisted() and persist() cleanly', async () => {
  const nav = {
    storage: {
      persisted: async () => false,
      persist: async () => true,
    },
  };
  const before = await checkPersistentStorageStatus(nav);
  assert.equal(before.supported, true);
  assert.equal(before.persisted, false);

  const req = await requestPersistentVaultStorage(nav);
  assert.equal(req.supported, true);
  assert.equal(req.persisted, true);
});

// =========================================================================
// 4. MIVRA SIGNATURE CHIME & SOUND/HAPTICS PREFERENCES
// =========================================================================

test('soundService plays crystalline MIVRA chime when enabled and respects mute toggle', () => {
  assert.ok(MIVRA_CHIME_SPEC.durationMs <= 350);
  assert.equal(MIVRA_CHIME_SPEC.notes.length, 2);

  let oscStarted = 0;
  const makeMockCtx = () => ({
    state: 'running',
    currentTime: 0,
    destination: {},
    createOscillator: () => ({
      type: 'sine',
      frequency: { setValueAtTime: () => {} },
      connect: () => {},
      start: () => {
        oscStarted += 1;
      },
      stop: () => {},
    }),
    createGain: () => ({
      gain: {
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => {},
        exponentialRampToValueAtTime: () => {},
      },
      connect: () => {},
    }),
  });

  syncAudioHapticsPrefs({ soundEnabled: false, hapticsEnabled: false });
  assert.equal(getAudioHapticsPrefs().soundEnabled, false);
  assert.equal(isHapticsEnabled(), false);
  assert.equal(playMivraChime({ audioContext: makeMockCtx() }), false);
  assert.equal(oscStarted, 0);

  // Force preview plays even when muted (2 notes * (fundamental + shimmer) = 4 oscillators)
  assert.equal(playMivraChime({ force: true, audioContext: makeMockCtx() }), true);
  assert.equal(oscStarted, 4);

  syncAudioHapticsPrefs({ soundEnabled: true, hapticsEnabled: true });
  assert.equal(isHapticsEnabled(), true);
  assert.equal(playMivraChime({ audioContext: makeMockCtx() }), true);
  assert.equal(oscStarted, 8);
});

// =========================================================================
// 5. UNIFIED PERMISSIONS & FILE ACCESS CENTER
// =========================================================================

test('permissionsEngine inspects live status, calls Capacitor storage hook, and persists welcome card dismissal', async () => {
  const mem = createMemoryStorage();
  assert.equal(hasDismissedWelcomePermissions(mem), false);
  dismissWelcomePermissions(mem);
  assert.equal(hasDismissedWelcomePermissions(mem), true);

  let nativeHookCalled = false;
  const mockWin = {
    Notification: {
      permission: 'default',
      requestPermission: async () => 'granted',
    },
    __AHMED_PAPER_REQUEST_STORAGE_PERMISSION__: async () => {
      nativeHookCalled = true;
      return { granted: true };
    },
  };
  const mockNav = {
    storage: {
      persisted: async () => true,
      persist: async () => true,
    },
    mediaDevices: {
      getUserMedia: async () => null,
    },
    permissions: {
      query: async ({ name }) => ({ state: name === 'camera' ? 'prompt' : 'granted' }),
    },
  };

  const status = await inspectAppPermissions({ navigator: mockNav, window: mockWin });
  assert.equal(status.storage.granted, true);
  assert.equal(status.notifications.status, 'default');
  assert.equal(status.camera.status, 'prompt');

  const storageReq = await requestStorageAndFilesPermission({ navigator: mockNav, window: mockWin });
  assert.equal(nativeHookCalled, true);
  assert.equal(storageReq.granted, true);

  const notifReq = await requestNotificationsPermission({ window: mockWin });
  assert.equal(notifReq.status, 'granted');
  assert.equal(notifReq.granted, true);
});

// =========================================================================
// 6. CRITICAL PRESERVATION, ICON INTEGRITY & BILINGUAL I18N PARITY
// =========================================================================

test('critical preservation files, LOCAL_APP_VERSION, manifest maskable icons, and AR/EN i18n parity stay intact', () => {
  const root = process.cwd();

  const assetLinksPath = path.join(root, 'public/.well-known/assetlinks.json');
  const versionJsonPath = path.join(root, 'public/version.json');
  const manifestPath = path.join(root, 'public/manifest.json');

  assert.equal(fs.existsSync(assetLinksPath), true);
  assert.equal(fs.existsSync(versionJsonPath), true);

  const versionJson = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
  assert.ok(versionJson.latest);
  assert.ok(versionJson.downloads?.android?.latestUrl);

  // Official Golden Release V3.0.0 version bump
  assert.equal(LOCAL_APP_VERSION, '3.0.0');

  // Manifest enforces #000000 background/theme & separate any + maskable ?v=3 icons
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.background_color, '#000000');
  assert.equal(manifest.theme_color, '#000000');
  assert.ok(manifest.icons.some((i) => i.purpose === 'any' && i.src.includes('?v=3')));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable' && i.src.includes('?v=3')));

  // All opaque AP icon files exist
  for (const iconFile of ['ap-icon.png', 'icon-512.png', 'icon-192.png', 'icon-maskable-512.png']) {
    const stat = fs.statSync(path.join(root, 'public', iconFile));
    assert.ok(stat.size > 5000, `${iconFile} should be a valid non-empty PNG`);
  }

  // 100% bilingual AR/EN i18n key parity
  const arKeys = Object.keys(TRANSLATIONS.ar).sort();
  const enKeys = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(arKeys, enKeys);
});
