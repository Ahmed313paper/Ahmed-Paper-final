/**
 * Ahmed's Paper V3.0 Part 2 — Real Client-Side PDF Encryption & Unlock Engine
 * Powered by `@cantoo/pdf-lib` (drop-in pdf-lib with real RC4/AES standard PDF encryption).
 * Exported encrypted PDFs genuinely require the password in Adobe Acrobat, Chrome, Xodo & Ahmed's Paper.
 */

import { PDFDocument as CantooPDFDocument } from '@cantoo/pdf-lib';

/**
 * Evaluates password strength on a 0..3 scale for instant UI feedback.
 */
export function evaluatePasswordStrength(password = '') {
  const value = String(password || '');
  if (!value) return { level: 'empty', score: 0 };

  let score = 0;
  if (value.length >= 6) score += 1;
  if (value.length >= 10) score += 1;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (/[^A-Za-z0-9]/.test(value)) score += 1;

  if (value.length < 6 || score <= 1) return { level: 'weak', score: 1 };
  if (score <= 3) return { level: 'fair', score: 2 };
  return { level: 'strong', score: 3 };
}

/**
 * Checks whether raw PDF bytes appear encrypted (requires password to open or modify).
 */
export async function detectPdfEncryption(bytes) {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    const doc = await CantooPDFDocument.load(raw, { ignoreEncryption: false });
    return {
      isEncrypted: Boolean(doc.isEncrypted),
      requiresUserPassword: false,
      pageCount: doc.getPageCount(),
    };
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('encrypt') || msg.includes('password')) {
      return {
        isEncrypted: true,
        requiresUserPassword: true,
        pageCount: 0,
      };
    }
    throw err;
  }
}

/**
 * Encrypts a PDF locally with a real standard PDF User Password (and optional Owner Password + Permissions).
 * Returns Uint8Array bytes of the newly encrypted PDF.
 */
export async function encryptPdfBytes(
  sourceBytes,
  {
    userPassword,
    ownerPassword = '',
    allowPrinting = true,
    allowCopying = false,
    allowModifying = false,
  } = {}
) {
  const cleanUser = String(userPassword || '');
  if (!cleanUser) {
    throw new Error('PASSWORD_REQUIRED');
  }
  const cleanOwner = String(ownerPassword || '').trim() || cleanUser;
  const raw = sourceBytes instanceof Uint8Array ? sourceBytes : new Uint8Array(sourceBytes);

  const doc = await CantooPDFDocument.load(raw, { ignoreEncryption: false });
  const pageCount = doc.getPageCount();
  if (pageCount <= 0) {
    throw new Error('EMPTY_PDF');
  }

  doc.encrypt({
    userPassword: cleanUser,
    ownerPassword: cleanOwner,
    permissions: {
      printing: allowPrinting ? 'highResolution' : false,
      modifying: Boolean(allowModifying),
      copying: Boolean(allowCopying),
      annotating: Boolean(allowModifying),
      fillingForms: Boolean(allowModifying),
      contentAccessibility: true,
      documentAssembly: Boolean(allowModifying),
    },
  });

  const encryptedBytes = new Uint8Array(await doc.save({ useObjectStreams: false }));

  // Post-save verification: ensure the output PDF genuinely enforces password encryption
  const verification = await detectPdfEncryption(encryptedBytes);
  if (!verification.isEncrypted || !verification.requiresUserPassword) {
    throw new Error('ENCRYPTION_VERIFICATION_FAILED');
  }

  return {
    bytes: encryptedBytes,
    pageCount,
  };
}

/**
 * Unlocks a password-protected PDF locally using the supplied password and outputs a clean,
 * completely unencrypted standard PDF copy.
 */
export async function unlockPdfBytes(sourceBytes, password = '') {
  const cleanPass = String(password || '');
  const raw = sourceBytes instanceof Uint8Array ? sourceBytes : new Uint8Array(sourceBytes);

  let loadedDoc;
  try {
    loadedDoc = await CantooPDFDocument.load(raw, {
      password: cleanPass,
      ignoreEncryption: false,
    });
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('password') || msg.includes('encrypt') || msg.includes('decrypt')) {
      const wrongErr = new Error('WRONG_PASSWORD');
      wrongErr.code = 'WRONG_PASSWORD';
      throw wrongErr;
    }
    throw err;
  }

  const pageCount = loadedDoc.getPageCount();
  const cleanDoc = await CantooPDFDocument.create();
  const copiedPages = await cleanDoc.copyPages(
    loadedDoc,
    Array.from({ length: pageCount }, (_, i) => i)
  );
  copiedPages.forEach((p) => cleanDoc.addPage(p));

  const unlockedBytes = await cleanDoc.save({ useObjectStreams: true });
  return {
    bytes: new Uint8Array(unlockedBytes),
    pageCount,
  };
}
