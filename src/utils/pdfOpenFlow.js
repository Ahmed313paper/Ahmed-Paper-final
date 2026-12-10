/**
 * Ahmed's Paper — Native-Safe 2-Tier PDF Opening Flow
 *
 * Avoids iOS Safari Standalone PWA (`display: standalone`) black-screen WebView trap
 * caused by `window.open(blobUrl)` or loading `blob:` PDFs inside `<iframe>`.
 *
 * Tier 1: Native OS Share Sheet (`navigator.share({ files: [pdfFile], title })`)
 *         when `navigator.canShare({ files: [pdfFile] })` is supported.
 * Tier 2: In-App Visual Page Preview Modal rendering pages via high-DPI canvas/PNG.
 */

export function buildPdfFileFromBytes(bytesOrBlob, fileName = 'document.pdf') {
  const safeName =
    typeof fileName === 'string' && fileName.trim().length > 0
      ? fileName.trim()
      : 'document.pdf';
  const pdfBlob =
    typeof Blob !== 'undefined' && bytesOrBlob instanceof Blob
      ? bytesOrBlob.type === 'application/pdf'
        ? bytesOrBlob
        : new Blob([bytesOrBlob], { type: 'application/pdf' })
      : new Blob([bytesOrBlob || new Uint8Array(0)], { type: 'application/pdf' });

  const pdfFile = new File([pdfBlob], safeName, { type: 'application/pdf' });
  return { pdfBlob, pdfFile, fileName: safeName };
}

export function canShareFileWithSystem(file, nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav || !file) return false;
  if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') {
    return false;
  }
  try {
    return Boolean(nav.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

/**
 * Clean `<a download>` trigger that never uses `window.open(blobUrl)` or `location.href = blobUrl`.
 */
export function triggerCleanPdfDownload(bytesOrBlob, fileName = 'document.pdf') {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  const { pdfBlob, fileName: safeName } = buildPdfFileFromBytes(bytesOrBlob, fileName);
  const url = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked blob URLs
      }
    }, 60000);
  }
  return true;
}

/**
 * Executes the mandatory 2-tier native-safe PDF open flow when the user taps "فتح الآن":
 * 1) Checks `navigator.canShare({ files: [pdfFile] })` synchronously during user activation
 *    and invokes `navigator.share({ files: [pdfFile], title: fileName })`.
 *    Silently ignores `AbortError` if the user cancels/dismisses the OS share sheet.
 * 2) Falls back to the In-App Visual Page Preview Modal if `canShare` with files is
 *    unavailable (e.g. desktop browsers) or if `navigator.share` rejects with non-AbortError.
 */
export async function openPdfWithNativeSafeFlow(
  { bytes, fileName = 'document.pdf', pageCount, onOpenPreviewModal },
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  if (!bytes) return { status: 'empty' };

  const { pdfFile, fileName: safeName } = buildPdfFileFromBytes(bytes, fileName);

  if (canShareFileWithSystem(pdfFile, nav)) {
    try {
      await nav.share({ files: [pdfFile], title: safeName });
      return { status: 'shared', fileName: safeName };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { status: 'aborted', fileName: safeName };
      }
      // Non-AbortError (e.g., restricted desktop WebShare or gesture timeout) -> fall back to modal
    }
  }

  if (typeof onOpenPreviewModal === 'function') {
    onOpenPreviewModal({
      bytes,
      fileName: safeName,
      pageCount,
    });
    return { status: 'preview-modal', fileName: safeName };
  }

  return { status: 'no-handler', fileName: safeName };
}

/**
 * Secondary explicit "مشاركة" (Share) flow via native OS Share Sheet.
 * Never called by primary "فتح الآن" (which opens directly inside FocusPdfReader).
 */
export async function sharePdfWithSystem(
  { bytes, fileName = 'document.pdf', mimeType = 'application/pdf' },
  nav = typeof navigator !== 'undefined' ? navigator : null
) {
  if (!bytes) return { status: 'empty' };
  const safeName =
    typeof fileName === 'string' && fileName.trim().length > 0
      ? fileName.trim()
      : 'document.pdf';
  const resolvedMime = mimeType || 'application/pdf';
  const shareFile =
    resolvedMime === 'application/pdf'
      ? buildPdfFileFromBytes(bytes, safeName).pdfFile
      : new File(
          [
            typeof Blob !== 'undefined' && bytes instanceof Blob
              ? bytes
              : new Blob([bytes || new Uint8Array(0)], { type: resolvedMime }),
          ],
          safeName,
          { type: resolvedMime }
        );

  if (
    nav &&
    typeof nav.share === 'function' &&
    (typeof nav.canShare !== 'function' || canShareFileWithSystem(shareFile, nav))
  ) {
    try {
      await nav.share({ files: [shareFile], title: safeName });
      return { status: 'shared', fileName: safeName };
    } catch (err) {
      if (err?.name === 'AbortError') {
        return { status: 'aborted', fileName: safeName };
      }
    }
  }

  return { status: 'unavailable', fileName: safeName };
}
