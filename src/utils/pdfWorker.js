import { PDFJS_FONT_CONFIG, buildPdfJsDocumentParams } from './pdfJsConfig.js';

export { PDFJS_FONT_CONFIG, buildPdfJsDocumentParams };

let pdfJsModulePromise = null;
let resolvedWorkerUrl = null;

async function resolveLocalWorkerUrl() {
  if (resolvedWorkerUrl !== null) return resolvedWorkerUrl;
  try {
    const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    if (workerMod?.default) {
      resolvedWorkerUrl = workerMod.default;
      return resolvedWorkerUrl;
    }
  } catch {
    // Fall through to URL constructor fallback
  }
  try {
    resolvedWorkerUrl = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
    return resolvedWorkerUrl;
  } catch {
    resolvedWorkerUrl = '';
    return '';
  }
}

/**
 * Dynamically lazy-loads pdfjs-dist on demand so initial app boot never executes
 * heavy PDF worker/parser initialization on web or Android WebView.
 */
export async function loadPdfJs() {
  if (!pdfJsModulePromise) {
    pdfJsModulePromise = import('pdfjs-dist')
      .then(async (mod) => {
        const lib = mod?.default && typeof mod.default.getDocument === 'function' ? mod.default : mod;
        try {
          const workerUrl = await resolveLocalWorkerUrl();
          if (workerUrl && lib?.GlobalWorkerOptions) {
            lib.GlobalWorkerOptions.workerSrc = workerUrl;
          }
        } catch {
          // Graceful fallback: openPdfJsDocument retries with disableWorker: true
        }
        return lib;
      })
      .catch((err) => {
        pdfJsModulePromise = null;
        throw err;
      });
  }
  return pdfJsModulePromise;
}

export async function configurePdfWorker() {
  try {
    const lib = await loadPdfJs();
    const workerUrl = await resolveLocalWorkerUrl();
    if (workerUrl && lib?.GlobalWorkerOptions) {
      lib.GlobalWorkerOptions.workerSrc = workerUrl;
    }
  } catch {
    // Safe no-op; openPdfJsDocument handles disableWorker fallback
  }
}

/**
 * Safely opens a PDF document with pdfjs-dist 100% locally (zero CDN):
 * - Supports zero-copy URL streaming (`Capacitor.convertFileSrc` / `webUrl`) or binary `Uint8Array`
 * 1) Local Vite-bundled module worker + local standard fonts & CMaps
 * 2) Main-thread fallback (`disableWorker: true`) if worker instantiation is restricted
 */
export async function openPdfJsDocument(sourceOrBytes, options = {}) {
  const pdfjsLib = await loadPdfJs();
  const extra = {};
  if (typeof options?.password === 'string' && options.password.length > 0) {
    extra.password = options.password;
  }

  const isPasswordErr = (err) => {
    const name = String(err?.name || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    return name === 'passwordexception' || msg.includes('password');
  };

  try {
    await configurePdfWorker();
    const task = pdfjsLib.getDocument(buildPdfJsDocumentParams(sourceOrBytes, extra));
    return await task.promise;
  } catch (firstErr) {
    if (isPasswordErr(firstErr)) {
      throw firstErr;
    }

    // Offline graceful fallback: disable worker so previews never crash or touch an external CDN
    const fallbackTask = pdfjsLib.getDocument(
      buildPdfJsDocumentParams(sourceOrBytes, { ...extra, disableWorker: true })
    );
    return await fallbackTask.promise;
  }
}

export async function renderPdfPageToCanvas(pdfDoc, pageNumber, canvas, targetWidth = 420) {
  if (!pdfDoc || !canvas) return null;
  const clamped = Math.max(1, Math.min(pageNumber, pdfDoc.numPages));
  const page = await pdfDoc.getPage(clamped);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = targetWidth / Math.max(1, baseViewport.width);
  const deviceMem = typeof navigator !== 'undefined' ? Number(navigator.deviceMemory) || 8 : 8;
  const maxDpr = deviceMem <= 4 ? 1.5 : 2;
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  let renderScale = scale * dpr;

  // Enforce safe pixel ceiling so 300-600 DPI scanned pages never blank-wipe on mobile
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(String(navigator.userAgent || ''));
  const maxEdge = isMobile ? 2048 : 4096;
  const maxArea = isMobile ? 3_000_000 : 12_000_000;
  const maxEdgeScale = maxEdge / Math.max(1, baseViewport.width, baseViewport.height);
  if (renderScale > maxEdgeScale) renderScale = maxEdgeScale;
  const area = baseViewport.width * renderScale * (baseViewport.height * renderScale);
  if (area > maxArea) renderScale *= Math.sqrt(maxArea / area);

  const viewport = page.getViewport({ scale: Math.max(0.1, renderScale) });

  canvas.setAttribute('dir', 'ltr');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.direction = 'ltr';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  });
  await renderTask.promise;

  return {
    width: baseViewport.width,
    height: baseViewport.height,
    aspectRatio: baseViewport.width / Math.max(1, baseViewport.height),
    isLandscape: baseViewport.width > baseViewport.height,
  };
}
