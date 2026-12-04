import React, { useEffect, useState } from 'react';
import { X, FileText, Upload, Loader2, BookOpen } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import { V2_TOOLS, getLocalizedTool } from '../utils/toolsRegistry.js';
import { formatDisplayFilename, formatFileSize } from '../utils/format.js';
import { loadPdfMetadata } from '../utils/pdfEngine.js';
import { detectIsoSheet } from '../utils/sheetSlicerEngine.js';

export function GlobalDropModal({
  droppedFile,
  isDraggingOverlay,
  onClose,
  onOpenInReader,
  onSelectTool,
}) {
  const { lang, t } = useI18n();
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!droppedFile) {
      setMeta(null);
      setError('');
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError('');

    (async () => {
      try {
        const lowerName = String(droppedFile.name || '').toLowerCase();
        if (lowerName.endsWith('.docx') || lowerName.endsWith('.pptx')) {
          if (!cancelled) {
            setMeta({
              pageCount: '—',
              dimLabel: lowerName.endsWith('.docx') ? 'DOCX' : 'PPTX',
            });
          }
          return;
        }
        const arr = new Uint8Array(await droppedFile.arrayBuffer());
        const info = await loadPdfMetadata(arr);
        const first = info.pageOrientations?.[0];
        let dimLabel = '';
        if (first) {
          const wMm = Math.round(first.width / 2.83464567);
          const hMm = Math.round(first.height / 2.83464567);
          const iso = detectIsoSheet(first.width, first.height);
          dimLabel =
            iso?.detectedRawSizeId && iso.matchDelta < 0.08
              ? `${iso.detectedRawSizeId} (${wMm}×${hMm} mm)`
              : `${wMm}×${hMm} mm`;
        }
        if (!cancelled) {
          setMeta({
            pageCount: info.pageCount,
            dimLabel,
          });
        }
      } catch {
        if (!cancelled) {
          setError(t('dropModalInvalid'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [droppedFile, t]);

  useEffect(() => {
    if (!droppedFile) return undefined;
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [droppedFile, onClose]);

  const pdfTools = V2_TOOLS.filter((tool) => tool.acceptsPdfQuickOpen).map((tool) =>
    getLocalizedTool(tool, lang)
  );

  return (
    <>
      {/* Full-viewport drag highlight overlay */}
      {isDraggingOverlay && !droppedFile && (
        <div
          data-testid="global-drop-overlay"
          className="fixed inset-0 z-50 pointer-events-none bg-black/75 backdrop-blur-xs flex items-center justify-center p-6"
        >
          <div className="w-full max-w-md rounded-3xl border-2 border-dashed border-[#E52521] bg-[#0D0D0F]/95 p-8 text-center space-y-3 shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-[#E52521]/15 text-[#E52521] mx-auto flex items-center justify-center">
              <Upload className="w-8 h-8" />
            </div>
            <p className="text-lg font-extrabold text-white">{t('dropOverlayTitle')}</p>
            <p className="text-xs text-[#A1A1AA]">{t('dropOverlaySubtitle')}</p>
          </div>
        </div>
      )}

      {/* Quick tool-picker modal after dropping PDF */}
      {droppedFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="global-drop-modal-title"
          data-testid="global-drop-modal"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
          onClick={onClose}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            data-ui-scroll="true"
            className="animate-sheet-up no-scrollbar w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-11 h-11 rounded-2xl bg-[#E52521]/15 text-[#E52521] flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="global-drop-modal-title"
                    className="text-base font-extrabold text-[#09090B] dark:text-white"
                  >
                    {t('dropModalTitle')}
                  </h2>
                  <p
                    title={droppedFile.name}
                    className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate"
                  >
                    <bdi>{formatDisplayFilename(droppedFile.name, 34)}</bdi>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('close')}
                className="w-9 h-9 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                <Loader2 className="w-4 h-4 animate-spin text-[#E52521]" />
                <span>{t('dropModalAnalyzing')}</span>
              </div>
            ) : error ? (
              <div className="rounded-xl border border-[#E52521]/40 bg-[#E52521]/10 p-3 text-xs font-bold text-[#E52521]">
                {error}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#0D0D0F] border border-[#E5E7EB] dark:border-[#222226] p-3 text-center">
                    <span className="block text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                      {t('dropModalPages')}
                    </span>
                    <span className="block text-sm font-extrabold text-[#09090B] dark:text-white tabular-nums mt-0.5">
                      {meta?.pageCount ?? '—'}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#0D0D0F] border border-[#E5E7EB] dark:border-[#222226] p-3 text-center">
                    <span className="block text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                      {t('dropModalSize')}
                    </span>
                    <span className="block text-sm font-extrabold text-[#09090B] dark:text-white tabular-nums mt-0.5">
                      {formatFileSize(droppedFile.size)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#0D0D0F] border border-[#E5E7EB] dark:border-[#222226] p-3 text-center">
                    <span className="block text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                      {t('dropModalDim')}
                    </span>
                    <span
                      dir="ltr"
                      className="block text-xs font-extrabold text-[#09090B] dark:text-white tabular-nums mt-1 truncate"
                    >
                      {meta?.dimLabel || '—'}
                    </span>
                  </div>
                </div>

                {onOpenInReader && (
                  <button
                    type="button"
                    data-testid="global-drop-open-reader"
                    onClick={() => onOpenInReader(droppedFile)}
                    className="w-full min-h-[46px] rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors shadow-lg shadow-[#E52521]/25"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>{t('readerOpenInFocus')}</span>
                  </button>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]">
                    {t('dropModalChooseTool')}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {pdfTools.map((tool) => {
                      const Icon = tool.icon;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          data-testid={`global-drop-target-${tool.id}`}
                          onClick={() => onSelectTool(tool.id, droppedFile)}
                          className="flex items-center gap-2.5 p-3 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] hover:border-[#E52521]/70 transition-colors text-start"
                        >
                          <span className="w-8 h-8 rounded-lg bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="text-xs font-bold text-[#09090B] dark:text-white truncate">
                            {tool.shortTitle}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
