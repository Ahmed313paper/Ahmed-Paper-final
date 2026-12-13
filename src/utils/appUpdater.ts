/**
 * MIRVA — Ahmed's Paper v4.0.0 SnapTube-Style Smart Auto-Updater (`Ahmed313paper/project`)
 * Queries central GitHub Releases API, filters strictly for Ahmed's Paper releases,
 * compares semver against APP_CURRENT_VERSION ('4.0.0'), and caches results locally.
 */

export const APP_CURRENT_VERSION = '4.0.0';
export const AHMED_PAPER_PUBLIC_URL = 'https://ahmed-paper.vercel.app/';
export const MIRVA_ECOSYSTEM_URL = 'https://mirvax.vercel.app/';

const RELEASES_API_URL = 'https://api.github.com/repos/Ahmed313paper/project/releases?per_page=100';
const UPDATER_CACHE_KEY = 'mirva_ahmedpaper_updater_cache_v4';
const FETCH_TIMEOUT_MS = 6500;

export interface AhmedPaperUpdateInfo {
  status: 'update-available' | 'up-to-date' | 'offline' | 'error';
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseName: string;
  apkDownloadUrl: string;
  body: string;
  html_url: string;
  publishedAt: string;
  checkedAt: number;
}

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubRelease {
  draft?: boolean;
  prerelease?: boolean;
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string): [number, number, number] => {
    const clean = String(v || '0.0.0').replace(/^[^0-9]*/, '');
    const parts = clean.split('.').slice(0, 3).map((p) => {
      const n = parseInt(p, 10);
      return Number.isFinite(n) ? n : 0;
    });
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  };
  const [aMaj, aMin, aPat] = parse(a);
  const [bMaj, bMin, bPat] = parse(b);
  if (aMaj !== bMaj) return aMaj > bMaj ? 1 : -1;
  if (aMin !== bMin) return aMin > bMin ? 1 : -1;
  if (aPat !== bPat) return aPat > bPat ? 1 : -1;
  return 0;
}

export function extractSemverFromString(raw: string): string | null {
  const str = String(raw || '');
  const full = str.match(/(\d+)\.(\d+)\.(\d+)/);
  if (full) return `${full[1]}.${full[2]}.${full[3]}`;
  const two = str.match(/v?(\d+)\.(\d+)(?!\d)/i);
  if (two) return `${two[1]}.${two[2]}.0`;
  return null;
}

function isAhmedPaperRelease(release: GitHubRelease): boolean {
  if (!release || release.draft || release.prerelease) return false;

  const tag = String(release.tag_name || '').trim().toLowerCase();
  if (
    tag.startsWith('ahmed-paper-v') ||
    tag.startsWith('ahmed-paper-') ||
    tag.startsWith('ahmedpaper-v') ||
    tag.startsWith('ahmedpaper-')
  ) {
    return true;
  }

  const name = String(release.name || '').trim().toLowerCase();
  if (
    name.includes("ahmed's paper") ||
    name.includes('ahmed paper') ||
    name.includes('ahmedpaper') ||
    name.includes('أحمد بيبر')
  ) {
    return true;
  }

  const assets = Array.isArray(release.assets) ? release.assets : [];
  for (const asset of assets) {
    const assetName = String(asset?.name || '').trim().toLowerCase();
    if (
      assetName.endsWith('.apk') &&
      (assetName.startsWith('ahmedpaper') || assetName.startsWith('ahmed-paper'))
    ) {
      return true;
    }
  }

  return false;
}

function findApkAssetUrl(release: GitHubRelease): string {
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const preferred = assets.find((a) => {
    const n = String(a?.name || '').toLowerCase();
    return n.endsWith('.apk') && (n.startsWith('ahmedpaper') || n.startsWith('ahmed-paper'));
  });
  if (preferred?.browser_download_url) return preferred.browser_download_url;
  const anyApk = assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.apk'));
  return anyApk?.browser_download_url || '';
}

export function getCachedUpdateInfo(): AhmedPaperUpdateInfo | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(UPDATER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AhmedPaperUpdateInfo;
    if (!parsed || typeof parsed !== 'object' || !parsed.latestVersion) return null;
    const hasUpdate = compareSemver(parsed.latestVersion, APP_CURRENT_VERSION) > 0;
    return {
      ...parsed,
      currentVersion: APP_CURRENT_VERSION,
      hasUpdate,
      status: hasUpdate ? 'update-available' : 'up-to-date',
    };
  } catch {
    return null;
  }
}

function saveCachedUpdateInfo(info: AhmedPaperUpdateInfo): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(UPDATER_CACHE_KEY, JSON.stringify(info));
  } catch {
    // Ignore storage quota errors
  }
}

export async function checkForAhmedPaperUpdate(): Promise<AhmedPaperUpdateInfo> {
  const cached = getCachedUpdateInfo();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (!isOnline || typeof fetch !== 'function') {
    if (cached) return { ...cached, status: 'offline' };
    return {
      status: 'offline',
      hasUpdate: false,
      currentVersion: APP_CURRENT_VERSION,
      latestVersion: APP_CURRENT_VERSION,
      tagName: `ahmed-paper-v${APP_CURRENT_VERSION}`,
      releaseName: `Ahmed's Paper v${APP_CURRENT_VERSION}`,
      apkDownloadUrl: '',
      body: '',
      html_url: 'https://github.com/Ahmed313paper/project/releases',
      publishedAt: '',
      checkedAt: Date.now(),
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId = controller ? window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;

  try {
    const res = await fetch(RELEASES_API_URL, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const releases = (await res.json()) as GitHubRelease[];
    const matched = (Array.isArray(releases) ? releases : [])
      .filter(isAhmedPaperRelease)
      .map((rel) => {
        const apkUrl = findApkAssetUrl(rel);
        const extracted =
          extractSemverFromString(rel.tag_name || '') ||
          extractSemverFromString(rel.name || '') ||
          extractSemverFromString(apkUrl) ||
          '0.0.0';
        return {
          release: rel,
          version: extracted,
          apkDownloadUrl: apkUrl,
        };
      })
      .filter((item) => compareSemver(item.version, '0.0.0') > 0)
      .sort((a, b) => compareSemver(b.version, a.version));

    const top = matched[0];
    if (!top) {
      const upToDate: AhmedPaperUpdateInfo = {
        status: 'up-to-date',
        hasUpdate: false,
        currentVersion: APP_CURRENT_VERSION,
        latestVersion: APP_CURRENT_VERSION,
        tagName: `ahmed-paper-v${APP_CURRENT_VERSION}`,
        releaseName: `Ahmed's Paper v${APP_CURRENT_VERSION}`,
        apkDownloadUrl: '',
        body: '',
        html_url: 'https://github.com/Ahmed313paper/project/releases',
        publishedAt: '',
        checkedAt: Date.now(),
      };
      saveCachedUpdateInfo(upToDate);
      return upToDate;
    }

    const hasUpdate = compareSemver(top.version, APP_CURRENT_VERSION) > 0;
    const info: AhmedPaperUpdateInfo = {
      status: hasUpdate ? 'update-available' : 'up-to-date',
      hasUpdate,
      currentVersion: APP_CURRENT_VERSION,
      latestVersion: top.version,
      tagName: String(top.release.tag_name || ''),
      releaseName: String(top.release.name || `Ahmed's Paper v${top.version}`),
      apkDownloadUrl: top.apkDownloadUrl,
      body: String(top.release.body || '').trim(),
      html_url: String(top.release.html_url || 'https://github.com/Ahmed313paper/project/releases'),
      publishedAt: String(top.release.published_at || ''),
      checkedAt: Date.now(),
    };
    saveCachedUpdateInfo(info);
    return info;
  } catch {
    if (cached) return { ...cached, status: 'error' };
    return {
      status: 'error',
      hasUpdate: false,
      currentVersion: APP_CURRENT_VERSION,
      latestVersion: APP_CURRENT_VERSION,
      tagName: `ahmed-paper-v${APP_CURRENT_VERSION}`,
      releaseName: `Ahmed's Paper v${APP_CURRENT_VERSION}`,
      apkDownloadUrl: '',
      body: '',
      html_url: 'https://github.com/Ahmed313paper/project/releases',
      publishedAt: '',
      checkedAt: Date.now(),
    };
  } finally {
    if (timerId !== null) window.clearTimeout(timerId);
  }
}
