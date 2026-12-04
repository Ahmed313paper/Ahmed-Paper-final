import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const appBuildTime = new Date().toISOString();
  const appBuildId =
    process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ||
    process.env.GITHUB_SHA?.slice(0, 12) ||
    Date.now().toString(36);

  return {
    base: './',
    define: {
      __APP_BUILD_TIME__: JSON.stringify(appBuildTime),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // V2.8 Offline PDF.js Fonts/CMaps + Service Worker Precache Manifest Generator
      {
        name: 'pdfjs-offline-assets',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const rawUrl = req.url?.split('?')[0] || '';
            if (
              rawUrl.startsWith('/pdfjs/standard_fonts/') ||
              rawUrl.startsWith('/pdfjs/cmaps/') ||
              rawUrl.startsWith('/pdfjs/wasm/')
            ) {
              const relSubPath = rawUrl.replace(/^\/pdfjs\//, '');
              const normalized = path.normalize(relSubPath).replace(/^(\.\.[/\\])+/, '');
              const filePath = path.resolve(__dirname, 'node_modules/pdfjs-dist', normalized);
              if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
                if (filePath.endsWith('.ttf')) res.setHeader('Content-Type', 'font/ttf');
                else if (filePath.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
                else if (filePath.endsWith('.mjs') || filePath.endsWith('.js')) {
                  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                }
                else if (filePath.endsWith('.pfb')) res.setHeader('Content-Type', 'application/octet-stream');
                else if (filePath.endsWith('.bcmap')) res.setHeader('Content-Type', 'application/octet-stream');
                res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                fs.createReadStream(filePath).pipe(res);
                return;
              }
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;

          const pdfjsRoot = path.resolve(__dirname, 'node_modules/pdfjs-dist');
          const stdFontsSrc = path.join(pdfjsRoot, 'standard_fonts');
          const cmapsSrc = path.join(pdfjsRoot, 'cmaps');
          const wasmSrc = path.join(pdfjsRoot, 'wasm');
          const distPdfjs = path.join(distDir, 'pdfjs');

          if (fs.existsSync(stdFontsSrc)) {
            fs.cpSync(stdFontsSrc, path.join(distPdfjs, 'standard_fonts'), {
              recursive: true,
              force: true,
            });
          }
          if (fs.existsSync(cmapsSrc)) {
            fs.cpSync(cmapsSrc, path.join(distPdfjs, 'cmaps'), {
              recursive: true,
              force: true,
            });
          }
          if (fs.existsSync(wasmSrc)) {
            fs.cpSync(wasmSrc, path.join(distPdfjs, 'wasm'), {
              recursive: true,
              force: true,
            });
          }

          // Generate offline-precache.json with relative ./ paths for PWA & standalone Capacitor bundles
          const precacheUrls: string[] = [];
          const assetsDir = path.join(distDir, 'assets');
          if (fs.existsSync(assetsDir)) {
            for (const file of fs.readdirSync(assetsDir)) {
              if (/\.(?:js|mjs|css|woff2?|png|svg|wasm)$/i.test(file)) {
                precacheUrls.push(`./assets/${file}`);
              }
            }
          }
          const distStdFonts = path.join(distPdfjs, 'standard_fonts');
          if (fs.existsSync(distStdFonts)) {
            for (const file of fs.readdirSync(distStdFonts)) {
              if (/\.(?:pfb|ttf|otf)$/i.test(file)) {
                precacheUrls.push(`./pdfjs/standard_fonts/${file}`);
              }
            }
          }
          const distWasm = path.join(distPdfjs, 'wasm');
          if (fs.existsSync(distWasm)) {
            for (const file of fs.readdirSync(distWasm)) {
              if (/\.(?:wasm|mjs|js)$/i.test(file)) {
                precacheUrls.push(`./pdfjs/wasm/${file}`);
              }
            }
          }

          const buildId = appBuildId;

          const filteredPrecacheUrls = precacheUrls.filter(
            (u) => !/\.apk(?:$|[?#])/i.test(u) && !/version\.json(?:$|[?#])/i.test(u)
          );

          fs.writeFileSync(
            path.join(distDir, 'offline-precache.json'),
            JSON.stringify({version: '3.1.0', buildId, urls: filteredPrecacheUrls}, null, 2),
            'utf8'
          );

          // Stamp dist/version.json with matching buildId & buildTime so clients never run a stale bundle
          const distVersionPath = path.join(distDir, 'version.json');
          const srcVersionPath = path.resolve(__dirname, 'public/version.json');
          const versionTemplatePath = fs.existsSync(distVersionPath) ? distVersionPath : srcVersionPath;
          if (fs.existsSync(versionTemplatePath)) {
            try {
              const versionObj = JSON.parse(fs.readFileSync(versionTemplatePath, 'utf8'));
              versionObj.buildId = buildId;
              versionObj.buildTime = appBuildTime;
              fs.writeFileSync(distVersionPath, JSON.stringify(versionObj, null, 2), 'utf8');
            } catch {
              // Keep original version.json if parse fails
            }
          }

          // Stamp dist/sw.js with the unique buildId so every deployment emits a byte-distinct SW
          // and rolls over CACHE_NAME automatically on activate.
          const distSwPath = path.join(distDir, 'sw.js');
          if (fs.existsSync(distSwPath)) {
            const swSource = fs.readFileSync(distSwPath, 'utf8');
            const stampedSw = swSource.replace(/__AP_BUILD_ID__/g, buildId);
            fs.writeFileSync(distSwPath, stampedSw, 'utf8');
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'pdf-lib',
        'jszip',
        'mammoth',
        'docx-preview',
        'dompurify',
        'xlsx',
        'docx',
        'pptxgenjs',
        'qrcode',
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
