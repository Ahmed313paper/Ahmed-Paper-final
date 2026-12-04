import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';

import {
  assignFileToFolder,
  clearVaultCache,
  createVaultFolder,
  deleteVaultFolder,
  filterVaultFiles,
  getVaultFileBytes,
  listVaultFiles,
  listVaultFolders,
  renameVaultFolder,
  saveGeneratedDocument,
  savePdfToVault,
} from './fileVault.js';
import { SCANNER_TOOL_DEF, V2_TOOLS, getToolById } from './toolsRegistry.js';
import { LAYOUT_OPTIONS, generateBlankRuledPdf } from './blankPdfEngine.js';
import { detectPdfEncryption, encryptPdfBytes, unlockPdfBytes } from './pdfSecurityEngine.js';
import { TRANSLATIONS } from './i18n.js';

async function makeTinyPdf(label = 'Test') {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 400]);
  page.drawText(label, { x: 24, y: 340, size: 14 });
  return new Uint8Array(await doc.save());
}

test('Actions registry holds 7 tools while Scanner stays accessible via bottom tab', () => {
  const ids = V2_TOOLS.map((t) => t.id);
  assert.equal(ids.length, 7);
  assert.deepEqual(ids, [
    'office-converter',
    'merge-organize',
    'crop-slicer',
    'pdf-images',
    'blank-pdf',
    'protect-pdf',
    'compare-pdf',
  ]);
  assert.equal(getToolById('smart-scanner')?.id, SCANNER_TOOL_DEF.id);
  assert.equal(getToolById('print-studio'), null);
  assert.equal(getToolById('compress-pdf'), null);
  assert.equal(getToolById('local-ocr'), null);
  const officeTool = getToolById('office-converter');
  assert.equal(officeTool?.shortDesc, 'Word و Excel و PPT');
});

test('Single-copy saveGeneratedDocument stores output ONCE with metadata and surfaces in library & downloads tabs', async () => {
  await clearVaultCache({ preserveFavorites: false });

  const importedBytes = await makeTinyPdf('Imported');
  const imported = await savePdfToVault({
    name: 'lecture_notes.pdf',
    bytes: importedBytes,
    pageCount: 12,
    docType: 'pdf',
  });

  const generatedBytes = await makeTinyPdf('Generated Notebook');
  const generated = await saveGeneratedDocument({
    name: 'notebook_grid.pdf',
    bytes: generatedBytes,
    pageCount: 3,
    docType: 'pdf',
    sourceTool: 'PDF مخطط',
  });

  assert.equal(generated.isGenerated, true);
  assert.equal(generated.sourceTool, 'PDF مخطط');
  assert.ok(typeof generated.createdAt === 'number' && generated.createdAt > 0);

  const allFiles = await listVaultFiles();
  assert.equal(allFiles.length, 2, 'must store generated output once without duplicating records');

  const storedBytes = await getVaultFileBytes(generated.id);
  assert.ok(storedBytes && storedBytes.byteLength === generatedBytes.byteLength);

  // Library tab shows both sorted by recent/name/size
  const byName = filterVaultFiles(allFiles, { filterTab: 'library', sortBy: 'name' });
  assert.equal(byName.length, 2);
  assert.equal(byName[0].id, imported.id);

  // Downloads tab lists ONLY isGenerated === true files
  const downloadsOnly = filterVaultFiles(allFiles, { filterTab: 'downloads' });
  assert.equal(downloadsOnly.length, 1);
  assert.equal(downloadsOnly[0].id, generated.id);
  assert.equal(downloadsOnly[0].sourceTool, 'PDF مخطط');
});

test('Custom Folders CRUD persists folders, assigns files cleanly, and unassigns files on folder delete', async () => {
  await clearVaultCache({ preserveFavorites: false });

  const folderA = await createVaultFolder('الجامعة');
  const folderB = await createVaultFolder('مشاريع');
  assert.ok(folderA?.id && folderB?.id);

  let folders = await listVaultFolders();
  assert.equal(folders.length, 2);

  const renamed = await renameVaultFolder(folderA.id, 'مواد الجامعة');
  assert.equal(renamed?.name, 'مواد الجامعة');

  const pdfBytes = await makeTinyPdf('Physics');
  const doc = await savePdfToVault({
    name: 'physics_ch1.pdf',
    bytes: pdfBytes,
    pageCount: 5,
    docType: 'pdf',
  });

  const assigned = await assignFileToFolder(doc.id, folderA.id);
  assert.equal(assigned?.folderId, folderA.id);

  const allFiles = await listVaultFiles();
  const inFolderA = filterVaultFiles(allFiles, { filterTab: 'folders', folderId: folderA.id });
  const inFolderB = filterVaultFiles(allFiles, { filterTab: 'folders', folderId: folderB.id });
  assert.equal(inFolderA.length, 1);
  assert.equal(inFolderA[0].id, doc.id);
  assert.equal(inFolderB.length, 0);

  // Deleting folder must keep the file intact in the library with folderId cleared
  await deleteVaultFolder(folderA.id);
  folders = await listVaultFolders();
  assert.equal(folders.length, 1);
  const afterDelete = await listVaultFiles();
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].folderId, null);
});

test('Blank PDF engine generates Engineering Grid and Dotted Paper templates cleanly', async () => {
  const layoutIds = LAYOUT_OPTIONS.map((o) => o.id);
  assert.ok(layoutIds.includes('grid'));
  assert.ok(layoutIds.includes('dotted'));
  assert.ok(layoutIds.includes('ruled'));
  assert.ok(layoutIds.includes('cornell'));

  const gridOption = LAYOUT_OPTIONS.find((o) => o.id === 'grid');
  const dottedOption = LAYOUT_OPTIONS.find((o) => o.id === 'dotted');
  assert.equal(gridOption?.label, 'مربعات هندسية');
  assert.equal(dottedOption?.label, 'ورق منقّط');

  const gridPdf = await generateBlankRuledPdf({ layout: 'grid', pageCount: 2, paperSize: 'A4' });
  const dottedPdf = await generateBlankRuledPdf({ layout: 'dotted', pageCount: 2, paperSize: 'A4' });
  assert.equal(gridPdf.outputPageCount, 2);
  assert.equal(dottedPdf.outputPageCount, 2);
  assert.ok(gridPdf.bytes.byteLength > 800);
  assert.ok(dottedPdf.bytes.byteLength > 800);
});

test('PDF encryption always verifies encrypted output and never exports an unlocked PDF', async () => {
  const plain = await makeTinyPdf('Confidential');
  const locked = await encryptPdfBytes(plain, {
    userPassword: 'LockPass!2026',
    allowPrinting: true,
    allowCopying: false,
    allowModifying: false,
  });
  const check = await detectPdfEncryption(locked.bytes);
  assert.equal(check.isEncrypted, true);
  assert.equal(check.requiresUserPassword, true);

  const unlocked = await unlockPdfBytes(locked.bytes, 'LockPass!2026');
  const checkUnlocked = await detectPdfEncryption(unlocked.bytes);
  assert.equal(checkUnlocked.isEncrypted, false);
});

test('i18n parity and critical preservation assets remain intact', () => {
  assert.deepEqual(Object.keys(TRANSLATIONS.ar).sort(), Object.keys(TRANSLATIONS.en).sort());
  const root = process.cwd();
  assert.ok(fs.existsSync(path.join(root, 'public/.well-known/assetlinks.json')));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.json'), 'utf8'));
  assert.equal(manifest.orientation, 'any');
});
