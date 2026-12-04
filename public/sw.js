const BUILD_ID = '__AP_BUILD_ID__';
const CACHE_NAME = `ahmeds-paper-v3.1.0-${BUILD_ID}`;
const SHARE_CACHE_NAME = 'ahmeds-paper-share-target-v1';
const PRESERVED_CACHE_RE = /tess|tesseract|ocr|traineddata/i;

const CORE_SHELL = [
  './',
  './index.html',
  './manifest.json?v=3.1',
  './ap-icon.png?v=3',
  './icon-192.png?v=3',
  './icon-512.png?v=3',
  './icon-maskable-512.png?v=3',
];

async function cacheFreshRequest(cache, url) {
  const req = new Request(url, { cache: 'reload' });
  const res = await fetch(req);
  if (res && res.ok) {
    await cache.put(url, res);
  }
}

async function precacheOfflineManifest(cache) {
  try {
    const res = await fetch('./offline-precache.json', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const rawUrls = Array.isArray(data?.urls) ? data.urls : [];
    const urls = rawUrls.filter(
      (u) =>
        typeof u === 'string' &&
        !/\.apk(?:$|[?#])/i.test(u) &&
        !/version\.json(?:$|[?#])/i.test(u)
    );
    // Cache in small chunks so a single missing file never breaks full offline precaching
    for (const url of urls) {
      try {
        await cacheFreshRequest(cache, url);
      } catch {
        // Ignore individual non-critical precache failure
      }
    }
  } catch {
    // Dev server or offline install — core shell still cached
  }
}

self.addEventListener('install', (event) => {
  // Activate newly deployed service worker immediately without waiting for old tabs to close
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.all(
          CORE_SHELL.map((url) => cacheFreshRequest(cache, url).catch(() => {}))
        );
        await precacheOfflineManifest(cache);
      })
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (key) =>
              key !== CACHE_NAME &&
              key !== SHARE_CACHE_NAME &&
              !PRESERVED_CACHE_RE.test(key)
          )
          .map((key) => caches.delete(key))
      );
      // Take control of all open clients immediately so the new deployment is active right away
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

const SHARE_IDB_NAME = 'ahmeds_paper_share_queue';
const SHARE_IDB_STORE = 'shared-files';
const GITHUB_BYPASS_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

function openShareQueueDb() {
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(SHARE_IDB_NAME, 1);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(SHARE_IDB_STORE)) {
          db.createObjectStore(SHARE_IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      reject(err);
    }
  });
}

function isSupportedShareFile(file) {
  if (!file || typeof file !== 'object' || typeof file.arrayBuffer !== 'function') return false;
  const name = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  return (
    type === 'application/pdf' ||
    name.endsWith('.pdf') ||
    type.includes('wordprocessingml') ||
    name.endsWith('.docx') ||
    type.includes('presentationml') ||
    name.endsWith('.pptx') ||
    type.startsWith('image/') ||
    /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i.test(name)
  );
}

async function handleShareTargetPost(request) {
  try {
    const formData = await request.formData();
    const incomingFiles = [];
    for (const [, value] of formData.entries()) {
      if (isSupportedShareFile(value)) {
        incomingFiles.push(value);
      }
    }

    if (incomingFiles.length > 0) {
      const db = await openShareQueueDb();
      const records = [];
      for (let i = 0; i < incomingFiles.length; i += 1) {
        const file = incomingFiles[i];
        const buf = await file.arrayBuffer();
        if (buf.byteLength === 0) continue;
        records.push({
          id: `share-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `shared_${i + 1}`,
          type: file.type || 'application/octet-stream',
          size: buf.byteLength,
          buffer: buf,
          createdAt: Date.now(),
        });
      }

      if (records.length > 0) {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(SHARE_IDB_STORE, 'readwrite');
          const store = tx.objectStore(SHARE_IDB_STORE);
          for (const rec of records) {
            store.put(rec);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      }
      try {
        db.close();
      } catch {
        // Ignore close error
      }
    }
  } catch {
    // Gracefully redirect to app even if payload parsing fails
  }

  return Response.redirect('/?shared=1', 303);
}

async function networkFirst(request, { cacheKey = null, fallbackUrls = [] } = {}) {
  try {
    const freshRequest = new Request(request, { cache: 'no-cache' });
    const response = await fetch(freshRequest);
    if (response && response.status === 200) {
      const clone = response.clone();
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(cacheKey || request, clone))
        .catch(() => {});
    }
    return response;
  } catch {
    const directHit = await caches.match(request);
    if (directHit) return directHit;
    for (const url of fallbackUrls) {
      const fallbackHit = await caches.match(url);
      if (fallbackHit) return fallbackHit;
    }
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Never intercept or cache external GitHub release download or API URLs
  if (
    GITHUB_BYPASS_HOSTS.has(url.hostname) ||
    url.hostname.endsWith('.githubusercontent.com')
  ) {
    return;
  }

  // Web Share Target POST handler (PDF, DOCX, PPTX, Images -> IndexedDB -> Instant Open)
  if (
    event.request.method === 'POST' &&
    url.origin === self.location.origin &&
    url.pathname === '/share-target'
  ) {
    event.respondWith(handleShareTargetPost(event.request));
    return;
  }

  if (event.request.method !== 'GET') return;

  // Never intercept Vite dev server / HMR / unbundled source paths
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith('/node_modules/') ||
      url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/@'))
  ) {
    return;
  }

  // Always pure NetworkOnly (never cache or fallback) for service worker scripts, version.json, and APK packages
  const pathnameLower = url.pathname.toLowerCase();
  if (
    pathnameLower.endsWith('.apk') ||
    pathnameLower === '/version.json' ||
    pathnameLower.endsWith('/version.json') ||
    (url.origin === self.location.origin &&
      (pathnameLower === '/sw.js' || pathnameLower === '/registerSW.js'.toLowerCase()))
  ) {
    event.respondWith(fetch(new Request(event.request, { cache: 'no-store' })));
    return;
  }

  // Always network-first (no stale cache) for precache manifest and web manifest
  if (
    pathnameLower.endsWith('/offline-precache.json') ||
    pathnameLower.endsWith('/manifest.json') ||
    pathnameLower.endsWith('/manifest.webmanifest')
  ) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  // Never rewrite binary decoder/module or APK files (.wasm, .bcmap, .mjs, .apk) to index.html
  const isDecoderAsset = /\.(?:wasm|bcmap|mjs|apk)$/i.test(url.pathname);

  // Cache-first ONLY for content-hashed Vite bundles (/assets/*), static /pdfjs/* font/cmap/wasm packs, and Google Fonts
  const isHashedBundleAsset =
    url.origin === self.location.origin && url.pathname.startsWith('/assets/');
  const isPdfJsAsset =
    url.origin === self.location.origin && url.pathname.startsWith('/pdfjs/');
  const isGoogleFont =
    url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com';

  if (isHashedBundleAsset || isPdfJsAsset || isGoogleFont) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request)
          .then((response) => {
            if (response && response.status === 200) {
              const clone = response.clone();
              caches
                .open(CACHE_NAME)
                .then((cache) => cache.put(event.request, clone))
                .catch(() => {});
            }
            return response;
          })
          .catch(() => cached || Response.error());
      })
    );
    return;
  }

  // Network-first with offline fallback for HTML / navigation requests (index.html & SPA routes)
  const acceptHeader = event.request.headers.get('accept') || '';
  const isHtmlRequest =
    !isDecoderAsset &&
    url.origin === self.location.origin &&
    (event.request.mode === 'navigate' ||
      url.pathname === '/' ||
      url.pathname.endsWith('/index.html') ||
      acceptHeader.includes('text/html'));

  if (isHtmlRequest) {
    event.respondWith(
      networkFirst(event.request, {
        cacheKey: './index.html',
        fallbackUrls: ['./index.html', './', '/index.html', '/'],
      })
    );
    return;
  }

  // Network-first with offline fallback for non-hashed same-origin core assets (icons, scripts, CSS, SVGs, wasm)
  const isSameOriginCoreAsset =
    url.origin === self.location.origin &&
    /\.(?:js|mjs|css|png|jpg|jpeg|webp|svg|ico|woff2?|ttf|wasm|bcmap)$/i.test(url.pathname);

  if (isSameOriginCoreAsset) {
    event.respondWith(networkFirst(event.request));
  }
});
