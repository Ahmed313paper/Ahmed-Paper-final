export const LOCAL_APP_VERSION = '4.0.0';
export const APP_SEMVER = LOCAL_APP_VERSION;
export const APP_VERSION_BADGE = 'V4.0';
export const APP_PUBLIC_URL = 'https://ahmed-paper.vercel.app';
export const REMOTE_VERSION_ENDPOINT = `${APP_PUBLIC_URL}/version.json`;
export const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/Ahmed313paper/project/releases?per_page=100';
export const LATEST_ANDROID_APK_URL =
  'https://github.com/Ahmed313paper/project/releases';
export const REMOTE_VERSION_TIMEOUT_MS = 4000;
export const PRESERVED_OCR_CACHE_RE = /tess|tesseract|ocr|traineddata/i;

/**
 * Compares two semantic version strings (e.g. "3.0.1" vs "3.0.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a, b) {
  const parse = (v) =>
    String(v || '0.0.0')
      .replace(/^[^0-9]*/, '')
      .split('.')
      .slice(0, 3)
      .map((part) => {
        const num = parseInt(part, 10);
        return Number.isFinite(num) ? num : 0;
      });

  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Decoupled Remote Version Check:
 * Fetches https://ahmed-paper.vercel.app/version.json?t=<timestamp> when online
 * with a strict 4000ms timeout and compares remote `latest` against LOCAL_APP_VERSION ("3.0.0").
 * Strictly silent and non-blocking when offline or unreachable.
 */
export async function checkRemoteAppVersion({
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  localVersion = LOCAL_APP_VERSION,
  endpoint = REMOTE_VERSION_ENDPOINT,
  isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  timeoutMs = REMOTE_VERSION_TIMEOUT_MS,
} = {}) {
  if (!isOnline || !fetchImpl) {
    return {
      status: 'offline',
      hasUpdate: false,
      localVersion,
      remoteVersion: null,
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId =
    controller && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const sep = endpoint.includes('?') ? '&' : '?';
    const fetchOpts = { cache: 'no-store' };
    if (controller) fetchOpts.signal = controller.signal;

    const res = await fetchImpl(`${endpoint}${sep}t=${Date.now()}`, fetchOpts);
    if (!res || !res.ok) {
      return {
        status: 'error',
        hasUpdate: false,
        localVersion,
        remoteVersion: null,
      };
    }

    const data = await res.json();
    if (!data || typeof data !== 'object' || !data.latest) {
      return {
        status: 'error',
        hasUpdate: false,
        localVersion,
        remoteVersion: null,
      };
    }

    const hasUpdate = compareSemver(data.latest, localVersion) > 0;
    return {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      hasUpdate,
      localVersion,
      remoteVersion: data,
    };
  } catch {
    return {
      status: 'error',
      hasUpdate: false,
      localVersion,
      remoteVersion: null,
    };
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

/**
 * Detects user's operating system and device form-factor cleanly from UA string.
 * Returns { platform: 'android'|'harmony'|'ios'|'windows'|'macos'|'linux', isMobile: boolean }
 */
export function detectPlatform(userAgent = '', maxTouchPoints = 0) {
  const ua = String(userAgent || '');

  // HarmonyOS / OpenHarmony / Huawei devices
  if (/HarmonyOS|OpenHarmony|HMOS/i.test(ua)) {
    return { platform: 'harmony', isMobile: true };
  }

  // Android
  if (/Android/i.test(ua)) {
    return { platform: 'android', isMobile: true };
  }

  // iOS / iPadOS (including iPad desktop UA with touch points)
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(maxTouchPoints) > 1)) {
    return { platform: 'ios', isMobile: true };
  }

  // Desktop platforms
  if (/Windows|Win32|Win64|WOW64/i.test(ua)) {
    return { platform: 'windows', isMobile: false };
  }
  if (/Macintosh|Mac OS X|MacPPC|MacIntel/i.test(ua)) {
    return { platform: 'macos', isMobile: false };
  }
  if (/Linux|X11|CrOS/i.test(ua)) {
    return { platform: 'linux', isMobile: false };
  }

  return { platform: 'windows', isMobile: false };
}

export const PLATFORM_META = {
  android: {
    id: 'android',
    displayName: 'Android',
    labelAr: 'أندرويد (Android)',
    labelEn: 'Android',
    shortAr: 'لأندرويد',
    shortEn: 'for Android',
    defaultExt: 'APK',
    isMobile: true,
  },
  windows: {
    id: 'windows',
    displayName: 'Windows',
    labelAr: 'ويندوز (Windows)',
    labelEn: 'Windows',
    shortAr: 'لويندوز',
    shortEn: 'for Windows',
    defaultExt: 'Desktop',
    isMobile: false,
  },
  ios: {
    id: 'ios',
    displayName: 'iOS / iPadOS',
    labelAr: 'آيفون / آيباد (iOS)',
    labelEn: 'iOS / iPadOS',
    shortAr: 'لآيفون / آيباد',
    shortEn: 'for iOS / iPadOS',
    defaultExt: 'PWA',
    isMobile: true,
  },
  mac: {
    id: 'mac',
    displayName: 'macOS',
    labelAr: 'ماك (macOS)',
    labelEn: 'macOS',
    shortAr: 'لماك',
    shortEn: 'for macOS',
    defaultExt: 'macOS',
    isMobile: false,
  },
  linux: {
    id: 'linux',
    displayName: 'Linux',
    labelAr: 'لينكس (Linux)',
    labelEn: 'Linux',
    shortAr: 'للينكس',
    shortEn: 'for Linux',
    defaultExt: 'Linux',
    isMobile: false,
  },
};

export const ORDERED_PLATFORM_IDS = ['android', 'windows', 'ios', 'mac', 'linux'];

/**
 * V3.0 Part 3A — Accurate Platform Detector:
 * Priority:
 *  1) Native Capacitor `window.Capacitor?.getPlatform?.()`
 *  2) `navigator.userAgentData?.platform`
 *  3) `navigator.userAgent` + `navigator.maxTouchPoints > 1` (distinguishes iPadOS from macOS)
 * Returns normalized platform id: 'android' | 'windows' | 'ios' | 'mac' | 'linux'
 */
export function detectUserPlatform(env = {}) {
  const win = env.window ?? (typeof window !== 'undefined' ? window : null);
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);

  let id = null;
  let isNativeCapacitor = false;

  // 1) Capacitor native platform
  try {
    const capPlat = String(win?.Capacitor?.getPlatform?.() || '').toLowerCase();
    if (capPlat === 'android') {
      id = 'android';
      isNativeCapacitor = true;
    } else if (capPlat === 'ios') {
      id = 'ios';
      isNativeCapacitor = true;
    }
  } catch {
    // Ignore Capacitor bridge errors
  }

  const ua = String(env.userAgent ?? nav?.userAgent ?? '');
  const uadPlatform = String(env.userAgentDataPlatform ?? nav?.userAgentData?.platform ?? '');
  const maxTouchPoints = Number(env.maxTouchPoints ?? nav?.maxTouchPoints ?? 0);

  // 2) userAgentData.platform (Chromium / Edge / Android WebView)
  if (!id && uadPlatform) {
    if (/android|harmony/i.test(uadPlatform)) id = 'android';
    else if (/ios|iphone|ipad|ipod/i.test(uadPlatform)) id = 'ios';
    else if (/win/i.test(uadPlatform)) id = 'windows';
    else if (/mac/i.test(uadPlatform)) id = maxTouchPoints > 1 ? 'ios' : 'mac';
    else if (/linux|chromeos|cros/i.test(uadPlatform)) id = 'linux';
  }

  // 3) UserAgent + maxTouchPoints fallback (accurately splits iPadOS vs macOS)
  if (!id) {
    if (/Android|HarmonyOS|OpenHarmony|HMOS/i.test(ua)) {
      id = 'android';
    } else if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh|Mac OS X/i.test(ua) && maxTouchPoints > 1)) {
      id = 'ios';
    } else if (/Windows|Win32|Win64|WOW64/i.test(ua)) {
      id = 'windows';
    } else if (/Macintosh|Mac OS X|MacPPC|MacIntel/i.test(ua)) {
      id = 'mac';
    } else if (/Linux|X11|CrOS/i.test(ua)) {
      id = 'linux';
    } else {
      id = 'windows';
    }
  }

  const meta = PLATFORM_META[id] || PLATFORM_META.windows;
  return {
    ...meta,
    isNativeCapacitor,
  };
}

/**
 * Backward-compatible version.json parser for a specific platform.
 * Supports optional `data.downloads?.[platform]` (`{ url, latestUrl, size, label }`)
 * with graceful fallback to existing top-level fields (`downloadUrl`, `url`, `downloads.android.latestUrl`).
 */
export function resolvePlatformUpdateInfo(versionData, platformId = 'android') {
  const data = versionData && typeof versionData === 'object' ? versionData : {};
  const normId = platformId === 'macos' ? 'mac' : platformId === 'harmony' ? 'android' : platformId;
  const meta = PLATFORM_META[normId] || PLATFORM_META.windows;

  const downloads = data.downloads && typeof data.downloads === 'object' ? data.downloads : {};
  const entry =
    downloads[normId] ||
    (normId === 'mac' ? downloads.macos : null) ||
    (normId === 'android' ? downloads.harmony : null) ||
    null;

  const directEntryUrl =
    typeof entry === 'string'
      ? entry
      : entry?.url || entry?.latestUrl || '';

  const rawTopLevelUrl =
    normId === 'android'
      ? data.apkUrl || data.downloadUrl || data.latestUrl || data.url || downloads?.android?.latestUrl || ''
      : [data.downloadUrl, data.latestUrl, data.url].find(
          (candidate) => candidate && !/\.apk(?:$|[?#])/i.test(String(candidate))
        ) || '';

  const url = String(directEntryUrl || rawTopLevelUrl || '').trim();
  const size = typeof entry === 'object' && entry?.size ? String(entry.size).trim() : '';
  const customLabel = typeof entry === 'object' && entry?.label ? String(entry.label).trim() : '';
  const older = Array.isArray(entry?.older) ? entry.older : [];

  return {
    platform: normId,
    meta,
    url,
    size,
    label: customLabel,
    older,
    hasDirectDownload: Boolean(url),
  };
}

/**
 * Fetches live version manifest bypassing all HTTP and SW caches (`cache: 'no-store'` + `?t=`).
 * Checks same-origin `./version.json` first and falls back to `REMOTE_VERSION_ENDPOINT`.
 */
export async function fetchLiveVersionManifest({
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  timeoutMs = REMOTE_VERSION_TIMEOUT_MS,
  sameOriginPath = './version.json',
  remoteEndpoint = REMOTE_VERSION_ENDPOINT,
} = {}) {
  if (!isOnline || !fetchImpl) return null;

  const tryFetchJson = async (baseUrl) => {
    if (!baseUrl) return null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timerId =
      controller && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
    try {
      const sep = baseUrl.includes('?') ? '&' : '?';
      const opts = { cache: 'no-store' };
      if (controller) opts.signal = controller.signal;
      const res = await fetchImpl(`${baseUrl}${sep}t=${Date.now()}`, opts);
      if (!res || !res.ok) return null;
      const data = await res.json();
      if (!data || typeof data !== 'object' || (!data.latest && !data.buildId && !data.downloads && !data.apkUrl)) {
        return null;
      }
      return data;
    } catch {
      return null;
    } finally {
      if (timerId !== null) clearTimeout(timerId);
    }
  };

  const localManifest = await tryFetchJson(sameOriginPath);
  if (localManifest) return localManifest;
  return tryFetchJson(remoteEndpoint);
}

/**
 * Appends ?v=<version>&t=<timestamp> to same-origin paths and direct static `.apk` links
 * while preserving third-party cloud share links (Google Drive, MediaFire, Dropbox, etc.)
 * and signed URLs untouched so query signatures never break.
 */
export function buildCacheBustedDownloadUrl(rawUrl, version = LOCAL_APP_VERSION, nowMs = Date.now()) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';

  // Keep signed URLs & third-party cloud storage links completely untouched
  if (/[?&](?:X-Amz-|Signature=|Expires=|token=|auth=|Policy=|Key-Pair-Id=|sv=|sig=|se=)/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\/(?:[^/]+\.)?(?:drive\.google\.com|docs\.google\.com|mediafire\.com|dropbox\.com|mega\.nz|1drv\.ms|onedrive\.live\.com|box\.com)\b/i.test(trimmed)) {
    return trimmed;
  }

  try {
    const cleanVersion =
      String(version || LOCAL_APP_VERSION)
        .trim()
        .replace(/^v/i, '') || LOCAL_APP_VERSION;
    const isRelative = /^(?:\.\/|\/(?!\/))/.test(trimmed);
    const currentOrigin =
      typeof window !== 'undefined' && window.location?.origin ? window.location.origin : APP_PUBLIC_URL;
    const parsed = new URL(trimmed, currentOrigin);
    const pathLower = parsed.pathname.toLowerCase();
    const isSameOrigin =
      isRelative ||
      (typeof window !== 'undefined' && window.location?.origin && parsed.origin === window.location.origin);
    const isDirectStaticApk = pathLower.endsWith('.apk');

    if (!isSameOrigin && !isDirectStaticApk) {
      return trimmed;
    }

    parsed.searchParams.set('v', cleanVersion);
    parsed.searchParams.set('t', String(nowMs));

    if (isRelative) {
      const prefix = trimmed.startsWith('./') ? './' : '/';
      const relPath = parsed.pathname.replace(/^\/+/, '');
      return `${prefix}${relPath}${parsed.search}${parsed.hash}`;
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

/**
 * Deletes only static HTTP caches in window.caches (preserving OCR language packs if present).
 * Strictly NEVER touches IndexedDB (user PDFs/files) or localStorage (settings/scores).
 */
export async function clearStaticAppCaches({ includeAllCaches = false } = {}) {
  if (typeof window === 'undefined' || !('caches' in window)) return 0;
  try {
    const keys = await window.caches.keys();
    const targets = includeAllCaches
      ? keys
      : keys.filter((key) => !PRESERVED_OCR_CACHE_RE.test(key));
    await Promise.all(targets.map((key) => window.caches.delete(key).catch(() => false)));
    return targets.length;
  } catch {
    return 0;
  }
}

/**
 * Unregisters Service Workers, deletes static HTTP caches (preserving IndexedDB & localStorage),
 * re-fetches /version.json live, and hard-reloads the app with a cache-busting query string.
 */
export async function forceCheckAndRefreshAppUpdate() {
  if (typeof window === 'undefined') return;
  try {
    await fetchLiveVersionManifest({ timeoutMs: 2500 });
  } catch {
    // Proceed cleanly even if version fetch times out
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
    }
  } catch {
    // Ignore SW unregister failure
  }

  await clearStaticAppCaches();

  const targetPath = window.location?.pathname || '/';
  window.location.replace(`${targetPath}?v=${Date.now()}`);
}

/**
 * Silent background check against GitHub Releases API for the latest tag.
 * Compares parsed `tag_name` (e.g. "v3.1.0") against LOCAL_APP_VERSION ("3.0.0").
 * Never throws, never blocks UI, and returns `hasUpdate: false` when offline or rate-limited.
 */
export async function checkLatestGitHubRelease({
  fetchImpl = typeof fetch === 'function' ? fetch : null,
  localVersion = LOCAL_APP_VERSION,
  endpoint = GITHUB_LATEST_RELEASE_URL,
  isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  timeoutMs = REMOTE_VERSION_TIMEOUT_MS,
} = {}) {
  if (!isOnline || !fetchImpl) {
    return { status: 'offline', hasUpdate: false, localVersion, latestTag: null, release: null };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId =
    controller && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;

  try {
    const fetchOpts = {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
    };
    if (controller) fetchOpts.signal = controller.signal;

    const res = await fetchImpl(endpoint, fetchOpts);
    if (!res || !res.ok) {
      return { status: 'error', hasUpdate: false, localVersion, latestTag: null, release: null };
    }

    const payload = await res.json();
    let data = payload;
    if (Array.isArray(payload)) {
      const matching = payload.filter((rel) => {
        if (!rel || rel.draft || rel.prerelease) return false;
        const tag = String(rel.tag_name || '').toLowerCase();
        const name = String(rel.name || '').toLowerCase();
        const assets = Array.isArray(rel.assets) ? rel.assets : [];
        return (
          tag.startsWith('ahmed-paper-v') ||
          tag.startsWith('ahmed-paper-') ||
          tag.startsWith('ahmedpaper-v') ||
          tag.startsWith('ahmedpaper-') ||
          name.includes("ahmed's paper") ||
          name.includes('ahmed paper') ||
          name.includes('ahmedpaper') ||
          name.includes('أحمد بيبر') ||
          assets.some((a) => {
            const n = String(a?.name || '').toLowerCase();
            return n.endsWith('.apk') && (n.startsWith('ahmedpaper') || n.startsWith('ahmed-paper'));
          })
        );
      });
      if (matching.length === 0) {
        return {
          status: 'up-to-date',
          hasUpdate: false,
          localVersion,
          latestTag: `v${localVersion}`,
          latestVersion: localVersion,
          downloadUrl: LATEST_ANDROID_APK_URL,
          releaseUrl: 'https://github.com/Ahmed313paper/project/releases',
          body: '',
          release: null,
        };
      }
      data = matching[0];
    }

    const rawTag = String(data?.tag_name || data?.name || '').trim();
    if (!rawTag) {
      return { status: 'error', hasUpdate: false, localVersion, latestTag: null, release: null };
    }

    const semverMatch = rawTag.match(/(\d+\.\d+\.\d+)/);
    const normalizedVersion = semverMatch ? semverMatch[1] : rawTag.replace(/^v/i, '');
    const hasUpdate = compareSemver(normalizedVersion, localVersion) > 0;
    const apkAsset = Array.isArray(data?.assets)
      ? data.assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.apk'))
      : null;

    return {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      hasUpdate,
      localVersion,
      latestTag: rawTag,
      latestVersion: normalizedVersion,
      downloadUrl: apkAsset?.browser_download_url || LATEST_ANDROID_APK_URL,
      releaseUrl: data?.html_url || 'https://github.com/Ahmed313paper/project/releases',
      body: String(data?.body || '').trim(),
      release: data,
    };
  } catch {
    return { status: 'error', hasUpdate: false, localVersion, latestTag: null, release: null };
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

/**
 * Accurately detects iOS / iPadOS (including iPadOS reporting MacIntel + maxTouchPoints > 1),
 * standalone installed PWA mode, and in-app browsers (Instagram, WhatsApp, Telegram, Facebook, etc.)
 * where Safari's "Add to Home Screen" is unavailable.
 */
export function detectIosEnvironment(env = {}) {
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const win = env.window ?? (typeof window !== 'undefined' ? window : null);

  const ua = String(env.userAgent ?? nav?.userAgent ?? '');
  const platform = String(env.platform ?? nav?.platform ?? '');
  const maxTouchPoints = Number(env.maxTouchPoints ?? nav?.maxTouchPoints ?? 0);

  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    ((/MacIntel|Macintosh/i.test(platform) || /Macintosh/i.test(ua)) && maxTouchPoints > 1);

  const isStandalone = Boolean(
    env.isStandalone ??
      (nav?.standalone === true ||
        win?.matchMedia?.('(display-mode: standalone)')?.matches ||
        win?.matchMedia?.('(display-mode: fullscreen)')?.matches)
  );

  // Common iOS in-app webviews (Instagram, WhatsApp, Telegram, Facebook, Snapchat, Line, TikTok, Twitter/X, CriOS/FxiOS/EdgiOS)
  const isInAppBrowser =
    isIosDevice &&
    !isStandalone &&
    /Instagram|WhatsApp|Telegram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|Snapchat|TikTok|BytedanceWebview|Twitter|MicroMessenger|GSA\//i.test(
      ua
    );

  const isNonSafariIosBrowser =
    isIosDevice && !isStandalone && !isInAppBrowser && /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);

  return {
    isIos: isIosDevice,
    isIpad:
      /iPad/i.test(ua) ||
      ((/MacIntel|Macintosh/i.test(platform) || /Macintosh/i.test(ua)) && maxTouchPoints > 1),
    isStandalone,
    isInAppBrowser,
    isNonSafariIosBrowser,
    needsSafariHint: isInAppBrowser || isNonSafariIosBrowser,
  };
}

