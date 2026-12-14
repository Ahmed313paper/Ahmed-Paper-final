import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

export interface NativeIncomingDocument {
  hasDocument: boolean;
  docId?: string | null;
  path: string | null;
  webUrl: string | null;
  name: string | null;
  mimeType: string | null;
  size: number;
  remainingCount?: number;
}

export interface StoragePermissionResult {
  granted: boolean;
  openedSettings?: boolean;
  sdkInt?: number;
}

export interface NativeFormatCounts {
  pdf: number;
  docx: number;
  doc: number;
  pptx: number;
  ppt: number;
}

export interface NativeScannedFile {
  name: string;
  path: string;
  webUrl: string;
  extension: 'pdf' | 'docx' | 'doc' | 'pptx' | 'ppt' | string;
  mimeType: string;
  size: number;
  lastModified: number;
  folderName: string;
  folderPath: string;
  relativeFolder: string;
}

export interface NativeDeviceFolder {
  folderPath: string;
  folderName: string;
  relativePath: string;
  total: number;
  counts: NativeFormatCounts;
  files: NativeScannedFile[];
}

export interface DeviceDocumentsScanResult {
  totalFiles: number;
  counts: NativeFormatCounts;
  folders: NativeDeviceFolder[];
  files: NativeScannedFile[];
  hasAllFilesAccess: boolean;
}

export interface MirvaDownloadsResult {
  folderPath: string;
  totalFiles: number;
  counts: NativeFormatCounts;
  files: NativeScannedFile[];
}

export interface SaveOutputDocumentOptions {
  base64OrTempPath: string;
  fileName: string;
  subFolder?: string;
}

export interface SaveOutputDocumentResult {
  path: string;
  webUrl: string;
  name: string;
  mimeType: string;
  size: number;
  folder: string;
}

export interface ShareNativeFileResult {
  shared: boolean;
  path: string;
  mimeType: string;
}

export interface VibratePulseResult {
  vibrated: boolean;
  throttled?: boolean;
  durationMs?: number;
}

export interface NativePdfThumbnailResult {
  thumbnailUrl: string;
  path?: string;
  cached?: boolean;
}

export interface NativePdfPageResult {
  pageUrl: string;
  path?: string;
  cached?: boolean;
  width?: number;
  height?: number;
  pageCount?: number;
}

export interface CaptureScannerPhotoResult {
  captured: boolean;
  cancelled?: boolean;
  path?: string;
  webUrl?: string;
  name?: string;
  size?: number;
}

export interface ApkDownloadProgressEvent {
  downloadedBytes: number;
  totalBytes: number;
  progress: number;
}

interface AhmedPaperNativePlugin {
  getLaunchIntentDocument(): Promise<NativeIncomingDocument>;
  checkStoragePermission(): Promise<StoragePermissionResult>;
  requestStoragePermission(): Promise<StoragePermissionResult>;
  scanDeviceDocuments(): Promise<DeviceDocumentsScanResult>;
  listMirvaDownloads(): Promise<MirvaDownloadsResult>;
  saveOutputDocument(options: SaveOutputDocumentOptions): Promise<SaveOutputDocumentResult>;
  renameNativeFile(options: {
    path: string;
    newName: string;
  }): Promise<{ renamed: boolean; path: string; webUrl: string; name: string }>;
  deleteNativeFile(options: { path: string }): Promise<{ deleted: boolean; path: string }>;
  shareFile(options: {
    path: string;
    mimeType?: string;
    title?: string;
  }): Promise<ShareNativeFileResult>;
  downloadAndInstallApk(options: {
    url: string;
    version?: string;
  }): Promise<{
    started: boolean;
    needsInstallPermission?: boolean;
    path?: string;
    version?: string;
    size?: number;
  }>;
  vibrateOnce(): Promise<VibratePulseResult>;
  renderPdfThumbnail(options: {
    path: string;
    width?: number;
  }): Promise<NativePdfThumbnailResult>;
  renderPdfPageNative(options: {
    path: string;
    pageIndex: number;
    width?: number;
    quality?: number;
  }): Promise<NativePdfPageResult>;
  closePdfNativeSession(): Promise<{ closed: boolean }>;
  captureScannerPhoto(): Promise<CaptureScannerPhotoResult>;
  clearThumbnailCache(): Promise<{ cleared: boolean; deletedCount: number }>;
  setSystemBarsVisible(options: { visible: boolean }): Promise<{ visible: boolean }>;
  exitApp(): Promise<{ exited: boolean }>;
  addListener(
    eventName: 'mirva:incomingDocument',
    listenerFunc: (doc: NativeIncomingDocument) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'apkDownloadProgress',
    listenerFunc: (progress: { downloadedBytes: number; totalBytes: number; progress: number }) => void
  ): Promise<PluginListenerHandle>;
}

let cachedPlugin: AhmedPaperNativePlugin | null | undefined;

function getNativePlugin(): AhmedPaperNativePlugin | null {
  if (cachedPlugin !== undefined) return cachedPlugin;
  try {
    cachedPlugin = registerPlugin<AhmedPaperNativePlugin>('AhmedPaperNative');
  } catch {
    cachedPlugin = null;
  }
  return cachedPlugin;
}

const EMPTY_COUNTS: NativeFormatCounts = {
  pdf: 0,
  docx: 0,
  doc: 0,
  pptx: 0,
  ppt: 0,
};

const EMPTY_SCAN: DeviceDocumentsScanResult = {
  totalFiles: 0,
  counts: { ...EMPTY_COUNTS },
  folders: [],
  files: [],
  hasAllFilesAccess: false,
};

const nativeThumbnailUrlCache = new Map<string, string | null>();
const nativeThumbnailInflight = new Map<string, Promise<string | null>>();

// Max concurrency = 2 for native PdfRenderer thumbnail rendering (keeps UI strictly 60fps)
const MAX_THUMBNAIL_CONCURRENCY = 2;
let activeThumbnailWorkers = 0;
const thumbnailQueue: Array<() => void> = [];

function runWithThumbnailLimit<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeThumbnailWorkers += 1;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeThumbnailWorkers = Math.max(0, activeThumbnailWorkers - 1);
          const next = thumbnailQueue.shift();
          if (next) next();
        });
    };
    if (activeThumbnailWorkers < MAX_THUMBNAIL_CONCURRENCY) {
      start();
    } else {
      thumbnailQueue.push(start);
    }
  });
}

// In-memory cache for scanDeviceDocuments() so tab switches never re-traverse Android storage
let cachedDeviceScanResult: DeviceDocumentsScanResult | null = null;
let inflightDeviceScan: Promise<DeviceDocumentsScanResult> | null = null;

export function invalidateDeviceDocumentsCache(): void {
  cachedDeviceScanResult = null;
}

/**
 * Converts a local native file path into a zero-copy Capacitor WebView stream URL.
 */
export function toNativeStreamUrl(filePath: string | null | undefined): string | null {
  if (!filePath || !isNativeAndroid()) return null;
  try {
    return Capacitor.convertFileSrc(filePath);
  } catch {
    return null;
  }
}

/**
 * Renders (or retrieves from deterministic SHA-256 WebP cache) a PDF cover thumbnail
 * via native Android PdfRenderer without blocking the JS thread.
 */
export async function getNativePdfThumbnail(
  filePath: string | null | undefined,
  width = 240
): Promise<string | null> {
  if (!filePath || !isNativeAndroid()) return null;
  const key = `${filePath}::${width}`;
  if (nativeThumbnailUrlCache.has(key)) {
    return nativeThumbnailUrlCache.get(key) ?? null;
  }
  const existingPromise = nativeThumbnailInflight.get(key);
  if (existingPromise) return existingPromise;

  const plugin = getNativePlugin();
  if (!plugin) return null;

  const task = runWithThumbnailLimit(() =>
    plugin.renderPdfThumbnail({ path: filePath, width })
  )
    .then((res) => {
      const url = res?.thumbnailUrl || (res?.path ? toNativeStreamUrl(res.path) : null);
      nativeThumbnailUrlCache.set(key, url || null);
      return url || null;
    })
    .catch(() => {
      nativeThumbnailUrlCache.set(key, null);
      return null;
    })
    .finally(() => {
      nativeThumbnailInflight.delete(key);
    });

  nativeThumbnailInflight.set(key, task);
  return task;
}

/**
 * Returns true strictly when running inside the Capacitor native Android APK shell.
 */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Encodes a Uint8Array / ArrayBuffer cleanly into Base64 in chunked blocks
 * so large PDFs/presentations never overflow call-stack argument limits.
 */
export function uint8ArrayToBase64(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < arr.length; i += chunkSize) {
    const slice = arr.subarray(i, Math.min(i + chunkSize, arr.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

/**
 * Consumes the next incoming ACTION_VIEW / ACTION_SEND / ACTION_SEND_MULTIPLE document
 * staged by AhmedPaperPlugin.kt.
 */
export async function getLaunchIntentDocument(): Promise<NativeIncomingDocument | null> {
  if (!isNativeAndroid()) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    const res = await plugin.getLaunchIntentDocument();
    if (!res || !res.hasDocument || !res.webUrl) return null;
    return res;
  } catch {
    return null;
  }
}

/**
 * Subscribes to warm-start incoming documents dispatched via `mirva:incomingDocument`.
 * Returns a clean teardown function.
 */
export function onIncomingDocument(
  handler: (doc: NativeIncomingDocument) => void
): () => void {
  if (!isNativeAndroid() || typeof handler !== 'function') {
    return () => {};
  }

  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  try {
    const plugin = getNativePlugin();
    if (!plugin) return () => {};
    plugin
      .addListener('mirva:incomingDocument', (payload) => {
        if (!disposed) {
          handler(payload);
        }
      })
      .then((listenerHandle) => {
        if (disposed) {
          listenerHandle.remove().catch(() => {});
        } else {
          handle = listenerHandle;
        }
      })
      .catch(() => {});
  } catch {
    return () => {};
  }

  return () => {
    disposed = true;
    handle?.remove().catch(() => {});
  };
}

/**
 * Subscribes to native Android Activity resume (`mirva:appResume`) and visibility resume.
 */
export function onNativeResume(handler: () => void): () => void {
  if (typeof window === 'undefined' || typeof handler !== 'function') {
    return () => {};
  }
  const onMirvaResume = () => handler();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      handler();
    }
  };
  window.addEventListener('mirva:appResume', onMirvaResume);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('mirva:appResume', onMirvaResume);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/**
 * Checks MANAGE_EXTERNAL_STORAGE (Android 11+) or READ_EXTERNAL_STORAGE (Android 10-).
 */
export async function checkStoragePermission(): Promise<StoragePermissionResult> {
  if (!isNativeAndroid()) {
    return { granted: true };
  }
  try {
    const plugin = getNativePlugin();
    if (!plugin) return { granted: false };
    return await plugin.checkStoragePermission();
  } catch {
    return { granted: false };
  }
}

/**
 * Requests All Files Access (Android 11+) or runtime storage permission (Android 10-).
 */
export async function requestStoragePermission(): Promise<StoragePermissionResult> {
  if (!isNativeAndroid()) {
    return { granted: true };
  }
  try {
    const plugin = getNativePlugin();
    if (!plugin) return { granted: false };
    return await plugin.requestStoragePermission();
  } catch {
    return { granted: false };
  }
}

/**
 * Scans device storage for PDF, DOCX, DOC, PPTX, and PPT documents grouped by folder.
 * Uses in-memory caching so switching tabs never triggers redundant filesystem traversals;
 * pass `{ force: true }` for explicit Pull-to-Refresh or after saving a new Studio output.
 */
export async function scanDeviceDocuments(
  options: { force?: boolean } = {}
): Promise<DeviceDocumentsScanResult> {
  if (!isNativeAndroid()) {
    return { ...EMPTY_SCAN, counts: { ...EMPTY_COUNTS }, folders: [], files: [] };
  }
  const force = Boolean(options?.force);
  if (!force && cachedDeviceScanResult) {
    return cachedDeviceScanResult;
  }
  if (inflightDeviceScan) {
    return inflightDeviceScan;
  }

  inflightDeviceScan = (async () => {
    try {
      const plugin = getNativePlugin();
      if (!plugin) {
        return { ...EMPTY_SCAN, counts: { ...EMPTY_COUNTS }, folders: [], files: [] };
      }
      const res = await plugin.scanDeviceDocuments();
      const normalized: DeviceDocumentsScanResult = {
        totalFiles: Number(res?.totalFiles) || 0,
        counts: {
          pdf: Number(res?.counts?.pdf) || 0,
          docx: Number(res?.counts?.docx) || 0,
          doc: Number(res?.counts?.doc) || 0,
          pptx: Number(res?.counts?.pptx) || 0,
          ppt: Number(res?.counts?.ppt) || 0,
        },
        folders: Array.isArray(res?.folders) ? res.folders : [],
        files: Array.isArray(res?.files) ? res.files : [],
        hasAllFilesAccess: Boolean(res?.hasAllFilesAccess),
      };
      cachedDeviceScanResult = normalized;
      return normalized;
    } catch {
      return (
        cachedDeviceScanResult || {
          ...EMPTY_SCAN,
          counts: { ...EMPTY_COUNTS },
          folders: [],
          files: [],
        }
      );
    } finally {
      inflightDeviceScan = null;
    }
  })();

  return inflightDeviceScan;
}

/**
 * Lists documents saved in /storage/emulated/0/Download/MIRVA/AhmedsPaper/.
 */
export async function listMirvaDownloads(): Promise<MirvaDownloadsResult> {
  if (!isNativeAndroid()) {
    return {
      folderPath: '/storage/emulated/0/Download/MIRVA/AhmedsPaper',
      totalFiles: 0,
      counts: { ...EMPTY_COUNTS },
      files: [],
    };
  }
  try {
    const plugin = getNativePlugin();
    if (!plugin) {
      return {
        folderPath: '/storage/emulated/0/Download/MIRVA/AhmedsPaper',
        totalFiles: 0,
        counts: { ...EMPTY_COUNTS },
        files: [],
      };
    }
    const res = await plugin.listMirvaDownloads();
    return {
      folderPath: res?.folderPath || '/storage/emulated/0/Download/MIRVA/AhmedsPaper',
      totalFiles: Number(res?.totalFiles) || 0,
      counts: {
        pdf: Number(res?.counts?.pdf) || 0,
        docx: Number(res?.counts?.docx) || 0,
        doc: Number(res?.counts?.doc) || 0,
        pptx: Number(res?.counts?.pptx) || 0,
        ppt: Number(res?.counts?.ppt) || 0,
      },
      files: Array.isArray(res?.files) ? res.files : [],
    };
  } catch {
    return {
      folderPath: '/storage/emulated/0/Download/MIRVA/AhmedsPaper',
      totalFiles: 0,
      counts: { ...EMPTY_COUNTS },
      files: [],
    };
  }
}

/**
 * Writes a Studio tool output into /storage/emulated/0/Download/MIRVA/AhmedsPaper/
 * and registers it with Android MediaScanner.
 */
export async function saveOutputDocument(
  payload: Uint8Array | ArrayBuffer | string,
  fileName: string,
  subFolder = ''
): Promise<SaveOutputDocumentResult | null> {
  if (!isNativeAndroid()) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    const base64OrTempPath =
      typeof payload === 'string' ? payload : uint8ArrayToBase64(payload);
    const saved = await plugin.saveOutputDocument({
      base64OrTempPath,
      fileName,
      subFolder,
    });
    // Invalidate cached device scan so newly saved Studio outputs appear immediately on next scan
    cachedDeviceScanResult = null;
    return saved;
  } catch {
    return null;
  }
}

/**
 * Renames a real device document on shared storage.
 */
export async function renameNativeFile(
  path: string,
  newName: string
): Promise<{ renamed: boolean; path: string; webUrl: string; name: string } | null> {
  if (!isNativeAndroid() || !path || !newName) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    return await plugin.renameNativeFile({ path, newName });
  } catch {
    return null;
  }
}

/**
 * Deletes a real device document on shared storage.
 */
export async function deleteNativeFile(path: string): Promise<boolean> {
  if (!isNativeAndroid() || !path) return false;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return false;
    const res = await plugin.deleteNativeFile({ path });
    return Boolean(res?.deleted);
  } catch {
    return false;
  }
}

/**
 * Shares a local file via Android FileProvider and native share sheet.
 */
export async function shareNativeFile(
  path: string,
  mimeType?: string,
  title?: string
): Promise<ShareNativeFileResult | null> {
  if (!isNativeAndroid() || !path) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    return await plugin.shareFile({ path, mimeType, title });
  } catch {
    return null;
  }
}

/**
 * Triggers strictly a single 18ms haptic pulse with atomic 350ms native cooldown.
 */
export async function vibrateSinglePulse(): Promise<VibratePulseResult> {
  if (isNativeAndroid()) {
    try {
      const plugin = getNativePlugin();
      if (!plugin) return { vibrated: false };
      return await plugin.vibrateOnce();
    } catch {
      return { vibrated: false };
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(18);
      return { vibrated: true, durationMs: 18 };
    } catch {
      return { vibrated: false };
    }
  }
  return { vibrated: false };
}

/**
 * Shows or hides native Android Status Bar (clock/battery) and bottom Navigation/Gesture Bar.
 * Safely no-ops on Web / PWABuilder.
 */
export async function setSystemBarsVisible(visible: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return visible;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return visible;
    const res = await plugin.setSystemBarsVisible({ visible: Boolean(visible) });
    return Boolean(res?.visible ?? visible);
  } catch {
    return visible;
  }
}

/**
 * Minimizes / exits the native Android activity when user confirms double-back exit.
 */
export async function exitNativeApp(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return false;
    const res = await plugin.exitApp();
    return Boolean(res?.exited);
  } catch {
    return false;
  }
}

/**
 * Downloads and launches the native Android installer for an APK update.
 */
export async function downloadAndInstallApk(url: string, version?: string) {
  if (!isNativeAndroid()) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    return await plugin.downloadAndInstallApk({ url, version });
  } catch {
    return null;
  }
}

/**
 * Subscribes to live APK download progress events (0% -> 100%) emitted by AhmedPaperPlugin.kt.
 */
export function onApkDownloadProgress(
  handler: (event: ApkDownloadProgressEvent) => void
): () => void {
  if (!isNativeAndroid() || typeof handler !== 'function') {
    return () => {};
  }
  let disposed = false;
  let handle: PluginListenerHandle | null = null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return () => {};
    plugin
      .addListener('apkDownloadProgress', (evt) => {
        if (!disposed) handler(evt);
      })
      .then((h) => {
        if (disposed) h.remove().catch(() => {});
        else handle = h;
      })
      .catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    disposed = true;
    handle?.remove().catch(() => {});
  };
}

/**
 * Launches Android's native camera intent (MediaStore.ACTION_IMAGE_CAPTURE) with runtime
 * CAMERA permission check for the Smart Scanner.
 */
export async function captureScannerPhoto(): Promise<CaptureScannerPhotoResult | null> {
  if (!isNativeAndroid()) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    return await plugin.captureScannerPhoto();
  } catch {
    return null;
  }
}

/**
 * Renders a PDF page via Android's native C++ PDFium engine (`PdfRenderer`) on a dedicated
 * background thread pool with persistent session reuse and deterministic WebP disk caching.
 */
export async function renderPdfPageNative(options: {
  path: string;
  pageIndex: number;
  width?: number;
  quality?: number;
}): Promise<NativePdfPageResult | null> {
  if (!options?.path || !isNativeAndroid()) return null;
  try {
    const plugin = getNativePlugin();
    if (!plugin) return null;
    const res = await plugin.renderPdfPageNative(options);
    if (!res?.pageUrl && !res?.path) return null;
    return {
      ...res,
      pageUrl: res.pageUrl || toNativeStreamUrl(res.path) || '',
    };
  } catch {
    return null;
  }
}

/**
 * Releases the active native Android PdfRenderer & ParcelFileDescriptor session cleanly.
 */
export async function closePdfNativeSession(): Promise<{ closed: boolean }> {
  if (!isNativeAndroid()) return { closed: false };
  try {
    const plugin = getNativePlugin();
    if (!plugin) return { closed: false };
    return await plugin.closePdfNativeSession();
  } catch {
    return { closed: false };
  }
}

/**
 * Clears cached native PDF WebP cover thumbnails on device and in JS memory.
 */
export async function clearNativeThumbnailCache(): Promise<{ cleared: boolean; deletedCount: number }> {
  nativeThumbnailUrlCache.clear();
  if (!isNativeAndroid()) {
    return { cleared: true, deletedCount: 0 };
  }
  try {
    const plugin = getNativePlugin();
    if (!plugin) return { cleared: false, deletedCount: 0 };
    return await plugin.clearThumbnailCache();
  } catch {
    return { cleared: false, deletedCount: 0 };
  }
}

/**
 * Fetches bytes from a Capacitor portable file URL (webUrl) and converts into a browser File object.
 */
export async function fetchNativeDocumentAsFile(
  webUrl: string,
  fileName: string,
  mimeType = 'application/octet-stream'
): Promise<File | null> {
  if (!webUrl) return null;
  try {
    const res = await fetch(webUrl);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0) return null;
    return new File([buf], fileName || 'document', { type: mimeType });
  } catch {
    return null;
  }
}
