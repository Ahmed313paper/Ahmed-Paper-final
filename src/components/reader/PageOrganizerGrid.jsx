import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  GripVertical,
  Layers,
  Loader2,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n';
import { renderPdfPageToCanvas } from '../../utils/pdfWorker';
import {
  deleteSelectedPages,
  duplicateSelectedPages,
  reorderSelectedPagesBatch,
  rotateSelectedPages,
} from '../../utils/pageOrganizerEngine';

function LazyPageThumbnail({ pdfDoc, sourcePageIndex, rotationDelta = 0, isDark }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || !pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        await renderPdfPageToCanvas(pdfDoc, sourcePageIndex + 1, canvasRef.current, 200);
        if (!cancelled) setRendered(true);
      } catch {
        // ignore thumbnail errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, sourcePageIndex, visible]);

  return (
    <div
      ref={containerRef}
      className={`relative w-full aspect-[3/4] rounded-xl overflow-hidden flex items-center justify-center ${
        isDark ? 'bg-[#18181D]' : 'bg-slate-200/70'
      }`}
    >
      {!rendered && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[var(--accent-crimson)]/60" />
        </div>
      )}
      <canvas
        ref={canvasRef}
        style={{
          transform: `rotate(${rotationDelta}deg)`,
          transition: 'transform 180ms ease-out',
        }}
        className="max-w-[92%] max-h-[92%] object-contain rounded shadow-sm bg-white"
      />
    </div>
  );
}

export default function PageOrganizerGrid({
  pdfDoc,
  initialDescriptors = [],
  initialAnnotations = [],
  currentPage = 1,
  isDark = true,
  onJumpToPage,
  onCommitChanges,
  onClose,
  onNotify,
}) {
  const { t, lang } = useI18n();
  const [descriptors, setDescriptors] = useState(() =>
    initialDescriptors.map((d) => ({ ...d }))
  );
  const [draftAnnotations, setDraftAnnotations] = useState(() =>
    initialAnnotations.map((a) => ({ ...a }))
  );
  const [hasChanges, setHasChanges] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  // Multi-select state
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  // Pointer & Drag-and-Drop state (supports single & multi-select batch drag)
  const [draggingIds, setDraggingIds] = useState(null); // string[] | null
  const [dragHoverIndex, setDragHoverIndex] = useState(null);
  const [dragGhostPos, setDragGhostPos] = useState(null);
  const longPressTimerRef = useRef(null);
  const pointerDragRef = useRef(null);
  const gridRef = useRef(null);

  const selectedCount = selectedIds.size;

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const toggleSelectId = useCallback((pageId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  }, []);

  const handleToggleMultiSelectMode = () => {
    setMultiSelectMode((prev) => {
      if (prev) {
        setSelectedIds(new Set());
      }
      return !prev;
    });
  };

  const handleSelectAll = () => {
    setMultiSelectMode(true);
    setSelectedIds(new Set(descriptors.map((d) => d.pageId)));
  };

  const handleClearSelection = () => {
    setSelectedIds(new Set());
  };

  const applyRotate = (ids, delta) => {
    const res = rotateSelectedPages(descriptors, draftAnnotations, ids, delta);
    setDescriptors(res.descriptors);
    setDraftAnnotations(res.annotations);
    setHasChanges(true);
  };

  const applyDuplicate = (ids) => {
    const res = duplicateSelectedPages(descriptors, draftAnnotations, ids);
    setDescriptors(res.descriptors);
    setDraftAnnotations(res.annotations);
    setHasChanges(true);
  };

  const applyDelete = (ids) => {
    const res = deleteSelectedPages(descriptors, draftAnnotations, ids);
    if (res.blocked) {
      onNotify?.(t('organizerCannotDeleteAll'), 'error');
      return;
    }
    setDescriptors(res.descriptors);
    setDraftAnnotations(res.annotations);
    setSelectedIds((prev) => {
      const idSet = new Set(ids);
      const next = new Set();
      prev.forEach((id) => {
        if (!idSet.has(id)) next.add(id);
      });
      return next;
    });
    setHasChanges(true);
  };

  // HTML5 Drag & Drop for desktop mouse
  const handleHtmlDragStart = (e, pageId) => {
    const idsToMove =
      multiSelectMode && selectedIds.has(pageId)
        ? descriptors.filter((d) => selectedIds.has(d.pageId)).map((d) => d.pageId)
        : [pageId];
    setDraggingIds(idsToMove);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', idsToMove.join(','));
    } catch {
      // ignore
    }
  };

  const handleHtmlDragOver = (e, index) => {
    e.preventDefault();
    if (dragHoverIndex !== index) {
      setDragHoverIndex(index);
    }
  };

  const handleHtmlDrop = (e, targetIndex) => {
    e.preventDefault();
    if (!draggingIds || draggingIds.length === 0) return;
    const res = reorderSelectedPagesBatch(
      descriptors,
      draftAnnotations,
      draggingIds,
      targetIndex
    );
    setDescriptors(res.descriptors);
    setDraftAnnotations(res.annotations);
    setHasChanges(true);
    setDraggingIds(null);
    setDragHoverIndex(null);
    setDragGhostPos(null);
  };

  const handleHtmlDragEnd = () => {
    setDraggingIds(null);
    setDragHoverIndex(null);
    setDragGhostPos(null);
  };

  // Touch & Pointer Drag via explicit drag handle (works seamlessly on mobile)
  const startPointerBatchDrag = (e, pageId) => {
    e.stopPropagation();
    const idsToMove =
      multiSelectMode && selectedIds.has(pageId)
        ? descriptors.filter((d) => selectedIds.has(d.pageId)).map((d) => d.pageId)
        : [pageId];
    setDraggingIds(idsToMove);
    setDragGhostPos({ x: e.clientX, y: e.clientY });
    pointerDragRef.current = { idsToMove };
    try {
      navigator.vibrate?.(12);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!pointerDragRef.current) return undefined;

    const findHoverCardIndex = (clientX, clientY) => {
      const cards = gridRef.current?.querySelectorAll('[data-org-index]');
      if (!cards) return null;
      for (const card of cards) {
        const rect = card.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const idx = Number(card.getAttribute('data-org-index'));
          return Number.isFinite(idx) ? idx : null;
        }
      }
      return null;
    };

    const onMove = (ev) => {
      setDragGhostPos({ x: ev.clientX, y: ev.clientY });
      const idx = findHoverCardIndex(ev.clientX, ev.clientY);
      if (idx !== null) setDragHoverIndex(idx);
    };

    const onUp = (ev) => {
      const active = pointerDragRef.current;
      pointerDragRef.current = null;
      if (active?.idsToMove?.length) {
        const idx = findHoverCardIndex(ev.clientX, ev.clientY);
        if (idx !== null) {
          const res = reorderSelectedPagesBatch(
            descriptors,
            draftAnnotations,
            active.idsToMove,
            idx
          );
          setDescriptors(res.descriptors);
          setDraftAnnotations(res.annotations);
          setHasChanges(true);
        }
      }
      setDraggingIds(null);
      setDragHoverIndex(null);
      setDragGhostPos(null);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [descriptors, draftAnnotations, draggingIds]);

  const handleCardPointerDown = (e, pageId) => {
    if (e.button && e.button !== 0) return;
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      try {
        navigator.vibrate?.(14);
      } catch {
        // ignore
      }
      setMultiSelectMode(true);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.add(pageId);
        return next;
      });
    }, 380);
  };

  const handleCardClick = (descriptor, index) => {
    if (multiSelectMode) {
      toggleSelectId(descriptor.pageId);
      return;
    }
    if (!hasChanges) {
      onJumpToPage?.(index + 1);
      onClose?.();
    }
  };

  const handleCommit = async () => {
    if (!hasChanges) {
      onClose?.();
      return;
    }
    setIsApplying(true);
    try {
      await onCommitChanges?.({
        descriptors,
        annotations: draftAnnotations,
      });
      onClose?.();
    } finally {
      setIsApplying(false);
    }
  };

  const selectedArray = useMemo(() => Array.from(selectedIds), [selectedIds]);

  return (
    <div
      data-testid="page-organizer-grid"
      className={`fixed inset-0 h-[100vh] h-[100dvh] z-[60] flex flex-col ${
        isDark ? 'bg-[#050507] text-white' : 'bg-[#F8FAFC] text-slate-900'
      }`}
    >
      {/* Top Bar */}
      <header
        style={{ paddingTop: 'var(--ap-safe-top-pad-lg)' }}
        className={`flex-none sticky top-0 z-[100] isolate pointer-events-auto box-border h-auto pb-3 px-3 sm:px-5 border-b flex items-center justify-between gap-2 ${
          isDark
            ? 'bg-[#0B0B0D] border-white/10'
            : 'bg-[#FFFFFF] border-slate-200'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isApplying}
            data-testid="organizer-close-btn"
            aria-label={t('close')}
            className={`p-2 rounded-xl transition-all active:scale-95 ${
              isDark ? 'hover:bg-white/10 text-white' : 'hover:bg-slate-100 text-slate-800'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-black truncate">
              {t('organizerTitle')}
            </h2>
            <p
              className={`text-[11px] truncate ${
                isDark ? 'text-white/50' : 'text-slate-500'
              }`}
            >
              {descriptors.length} {t('pagesWord')}
              {multiSelectMode && selectedCount > 0
                ? ` • ${selectedCount} ${t('organizerSelectedCount')}`
                : ` • ${t('organizerDragHint')}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleMultiSelectMode}
            data-testid="organizer-select-toggle"
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
              multiSelectMode
                ? 'bg-[var(--accent-crimson)]/20 border-[var(--accent-crimson)] text-[var(--accent-crimson)]'
                : isDark
                  ? 'bg-white/5 border-white/10 text-white/85 hover:bg-white/10'
                  : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {multiSelectMode ? (
              <CheckSquare className="w-3.5 h-3.5" />
            ) : (
              <Square className="w-3.5 h-3.5" />
            )}
            <span>{t('organizerSelect')}</span>
          </button>

          {hasChanges && (
            <button
              type="button"
              onClick={handleCommit}
              disabled={isApplying}
              data-testid="organizer-apply-btn"
              className="px-3.5 py-1.5 rounded-xl bg-[var(--accent-crimson)] hover:bg-[var(--accent-crimson-hover)] text-white text-xs font-extrabold shadow-md shadow-[var(--accent-crimson)]/25 flex items-center gap-1.5 disabled:opacity-60"
            >
              {isApplying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>{isApplying ? t('organizerApplying') : t('organizerApplyChanges')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Multi-Select Sub-toolbar */}
      {multiSelectMode && (
        <div
          data-testid="organizer-multiselect-bar"
          className={`flex-none px-4 py-2 border-b flex items-center justify-between gap-2 text-xs ${
            isDark
              ? 'bg-[#101015] border-white/10 text-white/85'
              : 'bg-slate-100/90 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent-crimson)] text-white font-extrabold text-[11px]">
              {selectedCount} {t('organizerSelectedCount')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              data-testid="organizer-select-all"
              className="px-2.5 py-1 rounded-lg font-bold hover:bg-[var(--accent-crimson)]/15 text-[var(--accent-crimson)]"
            >
              {t('organizerSelectAll')}
            </button>
            <button
              type="button"
              onClick={handleClearSelection}
              data-testid="organizer-clear-selection"
              className={`px-2.5 py-1 rounded-lg font-bold ${
                isDark ? 'hover:bg-white/10 text-white/70' : 'hover:bg-slate-200 text-slate-600'
              }`}
            >
              {t('organizerClearSelection')}
            </button>
          </div>
        </div>
      )}

      {/* Thumbnail Grid */}
      <div
        ref={gridRef}
        className="flex-1 overflow-y-auto px-3 sm:px-6 py-5 pb-32"
      >
        <div className="max-w-5xl mx-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
          {descriptors.map((desc, idx) => {
            const pageNum = idx + 1;
            const isSelected = selectedIds.has(desc.pageId);
            const isCurrent = pageNum === currentPage && !hasChanges;
            const isDragged = draggingIds?.includes(desc.pageId);
            const isDropTarget = dragHoverIndex === idx && draggingIds && !isDragged;

            return (
              <div
                key={desc.pageId}
                data-org-index={idx}
                data-testid={`organizer-card-${idx + 1}`}
                draggable
                onDragStart={(e) => handleHtmlDragStart(e, desc.pageId)}
                onDragOver={(e) => handleHtmlDragOver(e, idx)}
                onDrop={(e) => handleHtmlDrop(e, idx)}
                onDragEnd={handleHtmlDragEnd}
                onPointerDown={(e) => handleCardPointerDown(e, desc.pageId)}
                onPointerUp={clearLongPress}
                onPointerCancel={clearLongPress}
                onPointerLeave={clearLongPress}
                onClick={() => handleCardClick(desc, idx)}
                className={`group relative rounded-2xl p-2 border transition-all select-none cursor-pointer ${
                  isDropTarget
                    ? 'ring-2 ring-[var(--accent-crimson)] scale-[1.02] border-[var(--accent-crimson)]'
                    : isSelected
                      ? 'border-[var(--accent-crimson)] ring-2 ring-[var(--accent-crimson)]/50 bg-[var(--accent-crimson)]/10'
                      : isCurrent
                        ? 'border-[var(--accent-crimson)]/70 bg-[var(--accent-crimson)]/5'
                        : isDark
                          ? 'border-white/10 bg-[#121217] hover:border-white/25'
                          : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm'
                } ${isDragged ? 'opacity-40 scale-95' : ''}`}
              >
                {/* Top corner selection checkbox + drag handle */}
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!multiSelectMode) setMultiSelectMode(true);
                      toggleSelectId(desc.pageId);
                    }}
                    data-testid={`organizer-checkbox-${idx + 1}`}
                    aria-label={t('organizerSelect')}
                    className={`w-6 h-6 rounded-lg flex items-center justify-center border transition-all ${
                      isSelected
                        ? 'bg-[var(--accent-crimson)] border-[var(--accent-crimson)] text-white'
                        : isDark
                          ? 'border-white/20 bg-black/40 text-white/40 hover:text-white'
                          : 'border-slate-300 bg-slate-50 text-slate-400 hover:text-slate-700'
                    }`}
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                  </button>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-black tabular-nums ${
                      isCurrent
                        ? 'bg-[var(--accent-crimson)] text-white'
                        : isDark
                          ? 'bg-white/10 text-white/85'
                          : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {pageNum}
                  </span>

                  <button
                    type="button"
                    onPointerDown={(e) => startPointerBatchDrag(e, desc.pageId)}
                    onClick={(e) => e.stopPropagation()}
                    data-testid={`organizer-drag-handle-${idx + 1}`}
                    aria-label="Drag page"
                    className={`p-1 rounded-lg touch-none cursor-grab active:cursor-grabbing ${
                      isDark
                        ? 'text-white/50 hover:text-white hover:bg-white/10'
                        : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <GripVertical className="w-4 h-4" />
                  </button>
                </div>

                {/* Lazy Page Thumbnail */}
                <LazyPageThumbnail
                  pdfDoc={pdfDoc}
                  sourcePageIndex={desc.sourcePageIndex}
                  rotationDelta={desc.rotationDelta || 0}
                  isDark={isDark}
                />

                {/* Single-Page Quick Actions */}
                <div
                  className="mt-2 flex items-center justify-between gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => applyRotate([desc.pageId], -90)}
                    data-testid={`organizer-rotate-ccw-${idx + 1}`}
                    title={t('organizerRotateCcw')}
                    className={`flex-1 py-1.5 rounded-lg flex items-center justify-center transition-colors ${
                      isDark
                        ? 'bg-white/5 hover:bg-white/15 text-white/80'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyRotate([desc.pageId], 90)}
                    data-testid={`organizer-rotate-cw-${idx + 1}`}
                    title={t('organizerRotateCw')}
                    className={`flex-1 py-1.5 rounded-lg flex items-center justify-center transition-colors ${
                      isDark
                        ? 'bg-white/5 hover:bg-white/15 text-white/80'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDuplicate([desc.pageId])}
                    data-testid={`organizer-dup-${idx + 1}`}
                    title={t('organizerDuplicate')}
                    className={`flex-1 py-1.5 rounded-lg flex items-center justify-center transition-colors ${
                      isDark
                        ? 'bg-white/5 hover:bg-white/15 text-white/80'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDelete([desc.pageId])}
                    disabled={descriptors.length <= 1}
                    data-testid={`organizer-del-${idx + 1}`}
                    title={t('organizerDelete')}
                    className={`flex-1 py-1.5 rounded-lg flex items-center justify-center transition-colors disabled:opacity-30 ${
                      isDark
                        ? 'bg-red-500/10 hover:bg-red-500/25 text-red-400'
                        : 'bg-red-50 hover:bg-red-100 text-red-600'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating Batch Action Bar (when Multi-Select has >= 1 selected page) */}
      {multiSelectMode && selectedCount > 0 && (
        <div
          data-testid="organizer-batch-bar"
          className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-[64] pb-[env(safe-area-inset-bottom)]"
        >
          <div className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-2xl bg-[#111114]/95 backdrop-blur-xl border border-white/15 shadow-2xl text-white">
            <button
              type="button"
              onClick={() => applyRotate(selectedArray, -90)}
              data-testid="organizer-batch-rotate-ccw"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold hover:bg-white/10 active:scale-95 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">{t('organizerRotateCcw')}</span>
            </button>
            <button
              type="button"
              onClick={() => applyRotate(selectedArray, 90)}
              data-testid="organizer-batch-rotate-cw"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold hover:bg-white/10 active:scale-95 transition-all"
            >
              <RotateCw className="w-4 h-4" />
              <span>{t('organizerRotateCw')}</span>
            </button>
            <button
              type="button"
              onClick={() => applyDuplicate(selectedArray)}
              data-testid="organizer-batch-duplicate"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold hover:bg-white/10 active:scale-95 transition-all"
            >
              <Copy className="w-4 h-4" />
              <span>{t('organizerDuplicate')}</span>
            </button>
            <button
              type="button"
              onClick={() => applyDelete(selectedArray)}
              data-testid="organizer-batch-delete"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold text-red-400 hover:bg-red-500/20 active:scale-95 transition-all"
            >
              <Trash2 className="w-4 h-4" />
              <span>{t('organizerDelete')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Stacked Drag Preview Badge during Batch / Pointer Drag */}
      {draggingIds && dragGhostPos && (
        <div
          style={{
            left: `${dragGhostPos.x + 14}px`,
            top: `${dragGhostPos.y - 24}px`,
          }}
          className="fixed z-[75] pointer-events-none select-none flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[var(--accent-crimson)] text-white shadow-2xl border border-white/25"
        >
          <Layers className="w-4 h-4" />
          <span className="text-xs font-black tabular-nums">
            {draggingIds.length}{' '}
            {draggingIds.length === 1
              ? t('pageNumLabel')
              : lang === 'ar'
                ? t('organizerPagesCountBadge')
                : t('organizerPagesCountBadge')}
          </span>
        </div>
      )}
    </div>
  );
}
