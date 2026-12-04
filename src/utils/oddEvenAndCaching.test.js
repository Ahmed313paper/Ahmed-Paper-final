import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

import { splitOddEvenPdf } from './pdfEngine.js';
import {
  LATEST_ANDROID_APK_URL,
  LOCAL_APP_VERSION,
  buildCacheBustedDownloadUrl,
  resolvePlatformUpdateInfo,
} from './versionUtils.js';

const ROOT = process.cwd();

async function makeMixedSizePdf(sizes) {
  const doc = await PDFDocument.create();
  for (const [w, h] of sizes) {
    doc.addPage([w, h]);
  }
  return new Uint8Array(await doc.save());
}

test('splitOddEvenPdf: odd page count with equalizeWithBlank=true appends matching blank page at end when reverseEven=false', async () => {
  const bytes = await makeMixedSizePdf([
    [595, 842],
    [595, 842],
    [595, 842],
    [595, 842],
    [420, 595], // 5th (last) page custom dimensions
  ]);

  const res = await splitOddEvenPdf(bytes, {
    reverseEven: false,
    equalizeWithBlank: true,
  });

  assert.equal(res.totalPages, 5);
  assert.equal(res.oddPageCount, 3);
  assert.equal(res.evenPageCount, 3);
  assert.equal(res.addedBlankPage, true);
  assert.equal(res.blankPosition, 'end');
  assert.ok(res.oddBytes instanceof Uint8Array);
  assert.ok(res.evenBytes instanceof Uint8Array);

  const evenDoc = await PDFDocument.load(res.evenBytes);
  assert.equal(evenDoc.getPageCount(), 3);
  const lastBlankSize = evenDoc.getPage(2).getSize();
  assert.equal(Math.round(lastBlankSize.width), 420);
  assert.equal(Math.round(lastBlankSize.height), 595);
});

test('splitOddEvenPdf: odd page count with equalizeWithBlank=true prepends matching blank page at start (index 0) when reverseEven=true', async () => {
  const bytes = await makeMixedSizePdf([
    [595, 842],
    [595, 842],
    [595, 842],
    [595, 842],
    [420, 595],
  ]);

  const res = await splitOddEvenPdf(bytes, {
    reverseEven: true,
    equalizeWithBlank: true,
  });

  assert.equal(res.oddPageCount, 3);
  assert.equal(res.evenPageCount, 3);
  assert.equal(res.addedBlankPage, true);
  assert.equal(res.blankPosition, 'start');

  const evenDoc = await PDFDocument.load(res.evenBytes);
  assert.equal(evenDoc.getPageCount(), 3);
  const firstBlankSize = evenDoc.getPage(0).getSize();
  assert.equal(Math.round(firstBlankSize.width), 420);
  assert.equal(Math.round(firstBlankSize.height), 595);
});

test('splitOddEvenPdf: 1-page PDF creates 1 blank even page when equalizeWithBlank=true, and omits even PDF when false', async () => {
  const bytes = await makeMixedSizePdf([[500, 700]]);

  const withBlank = await splitOddEvenPdf(bytes, { equalizeWithBlank: true });
  assert.equal(withBlank.oddPageCount, 1);
  assert.equal(withBlank.evenPageCount, 1);
  assert.equal(withBlank.addedBlankPage, true);
  assert.ok(withBlank.evenBytes instanceof Uint8Array);

  const withoutBlank = await splitOddEvenPdf(bytes, { equalizeWithBlank: false });
  assert.equal(withoutBlank.oddPageCount, 1);
  assert.equal(withoutBlank.evenPageCount, 0);
  assert.equal(withoutBlank.addedBlankPage, false);
  assert.equal(withoutBlank.evenBytes, null);
});

test('splitOddEvenPdf: even page count NEVER adds a blank page even when equalizeWithBlank=true', async () => {
  const bytes = await makeMixedSizePdf([
    [595, 842],
    [595, 842],
    [595, 842],
    [595, 842],
  ]);

  const res = await splitOddEvenPdf(bytes, {
    reverseEven: true,
    equalizeWithBlank: true,
  });

  assert.equal(res.totalPages, 4);
  assert.equal(res.oddPageCount, 2);
  assert.equal(res.evenPageCount, 2);
  assert.equal(res.addedBlankPage, false);
  assert.equal(res.blankPosition, null);
});

test('buildCacheBustedDownloadUrl busts static APK/same-origin links and leaves signed/cloud links intact', () => {
  const fixedNow = 1764650000000;

  const githubApk = buildCacheBustedDownloadUrl(LATEST_ANDROID_APK_URL, LOCAL_APP_VERSION, fixedNow);
  assert.ok(githubApk.includes(`v=${LOCAL_APP_VERSION}`));
  assert.ok(githubApk.includes(`t=${fixedNow}`));

  const relApk = buildCacheBustedDownloadUrl('./downloads/Ahmed.apk', '3.2.0', fixedNow);
  assert.equal(relApk, `./downloads/Ahmed.apk?v=3.2.0&t=${fixedNow}`);

  const driveUrl = 'https://drive.google.com/file/d/abc123/view?usp=sharing';
  assert.equal(buildCacheBustedDownloadUrl(driveUrl, '3.2.0', fixedNow), driveUrl);

  const mediaFireUrl = 'https://www.mediafire.com/file/xyz999/AhmedPaper.apk/file';
  assert.equal(buildCacheBustedDownloadUrl(mediaFireUrl, '3.2.0', fixedNow), mediaFireUrl);

  const signedUrl = 'https://bucket.s3.amazonaws.com/app.apk?X-Amz-Signature=deadbeef&Expires=999';
  assert.equal(buildCacheBustedDownloadUrl(signedUrl, '3.2.0', fixedNow), signedUrl);
});

test('Zero-cache Vercel headers, SW NetworkOnly exclusions, and top-level apkUrl resolution are consistent', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const getHeaderMap = (src) => {
    const rule = vercelCfg.headers.find((h) => h.source === src);
    assert.ok(rule, `Missing vercel.json header rule for ${src}`);
    return Object.fromEntries(rule.headers.map((h) => [h.key, h.value]));
  };

  for (const pathRule of [
    '/',
    '/index.html',
    '/sw.js',
    '/registerSW.js',
    '/manifest.webmanifest',
    '/manifest.json',
    '/version.json',
    '/(.*).apk',
  ]) {
    const hdrs = getHeaderMap(pathRule);
    assert.ok(hdrs['Cache-Control'].includes('no-store'), `${pathRule} missing no-store`);
    assert.ok(hdrs['Cache-Control'].includes('max-age=0'), `${pathRule} missing max-age=0`);
    assert.equal(hdrs['Pragma'], 'no-cache', `${pathRule} missing Pragma: no-cache`);
    assert.equal(hdrs['Expires'], '0', `${pathRule} missing Expires: 0`);
  }

  const rewriteSrc = vercelCfg.rewrites[0].source;
  assert.ok(rewriteSrc.includes('registerSW\\.js'));
  assert.ok(rewriteSrc.includes('manifest\\.webmanifest'));
  assert.ok(rewriteSrc.includes('apk|'));

  const swSrc = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.ok(!swSrc.includes("'./version.json'"));
  assert.ok(swSrc.includes("pathnameLower.endsWith('.apk')"));
  assert.ok(swSrc.includes("cache: 'no-store'"));

  const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/version.json'), 'utf8'));
  assert.ok(versionJson.buildId);
  assert.ok(versionJson.apkUrl);
  assert.ok(versionJson.downloadUrl);

  const androidResolved = resolvePlatformUpdateInfo(
    { latest: '3.2.0', apkUrl: 'https://example.com/v32/App.apk' },
    'android'
  );
  assert.equal(androidResolved.url, 'https://example.com/v32/App.apk');

  const winResolved = resolvePlatformUpdateInfo(
    { latest: '3.2.0', apkUrl: 'https://example.com/v32/App.apk', downloadUrl: 'https://example.com/v32/App.apk' },
    'windows'
  );
  assert.equal(winResolved.hasDirectDownload, false);
});
