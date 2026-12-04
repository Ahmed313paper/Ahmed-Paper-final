import React, { useMemo, useState } from 'react';
import {
  Layers,
  X,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  Trash2,
  Type,
  Image as ImageIcon,
  Shapes,
  PenTool,
  Stamp,
  PenLine,
  StickyNote,
  Highlighter,
  ChevronRight,
  ChevronLeft,
  Copy,
  Check,
} from 'lucide-react';
import { buildPageLayerRows, BUILTIN_STAMPS } from '../../utils/annotationEngine.js';

function LayerRowThumbnail({ row }) {
  if (row.isInkGroup) {
    return (
      <div className="w-9 h-9 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/35 text-[#F43F5E] flex items-center justify-center shrink-0">
        <PenTool className="w-4 h-4" />
      </div>
    );
  }

  const item = row.item;
  if (
    (item?.type === 'image' || item?.type === 'signature' || item?.type === 'stamp') &&
    item?.dataUrl
  ) {
    return (
      <div className="w-9 h-9 rounded-xl bg-white/95 border border-white/15 overflow-hidden flex items-center justify-center shrink-0">
        <img
          src={item.dataUrl}
          alt=""
          className="w-full h-full object-contain pointer-events-none"
          draggable={false}
        />
      </div>
    );
  }

  if (item?.type === 'stamp') {
    const preset = BUILTIN_STAMPS.find((s) => s.id === item.stampPresetId);
    const stampColor = item.color || preset?.color || '#E11D48';
    return (
      <div
        className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
        style={{ borderColor: `${stampColor}66`, backgroundColor: `${stampColor}22`, color: stampColor }}
      >
        <Stamp className="w-4 h-4" />
      </div>
    );
  }

  if (item?.type === 'text') {
    return (
      <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-300 flex items-center justify-center shrink-0">
        <Type className="w-4 h-4" />
      </div>
    );
  }

  if (item?.type === 'shape') {
    return (
      <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
        <Shapes className="w-4 h-4" />
      </div>
    );
  }

  if (item?.type === 'note') {
    return (
      <div className="w-9 h-9 rounded-xl bg-yellow-400/15 border border-yellow-400/30 text-yellow-300 flex items-center justify-center shrink-0">
        <StickyNote className="w-4 h-4" />
      </div>
    );
  }

  if (item?.type === 'markup') {
    return (
      <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
        <Highlighter className="w-4 h-4" />
      </div>
    );
  }

  if (item?.type === 'signature') {
    return (
      <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-400/30 text-purple-300 flex items-center justify-center shrink-0">
        <PenLine className="w-4 h-4" />
      </div>
    );
  }

  return (
    <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/15 text-white/75 flex items-center justify-center shrink-0">
      <ImageIcon className="w-4 h-4" />
    </div>
  );
}

/**
 * Half-Height Per-Page Layers Bottom Sheet ("طبقات الصفحة").
 * Uses a light translucent backdrop (rgba(0,0,0,0.35)) so the user watches the PDF page update live above it.
 */
export default function LayersBottomSheet({
  isOpen,
  onClose,
  pageNumber = 1,
  totalPages = 1,
  pageAnnotations = [],
  onToggleVisibility,
  onToggleLock,
  onReorderRow,
  onMoveOrCopyRow,
  onDeleteRow,
}) {
  const [transferRowId, setTransferRowId] = useState(null);
  const [targetPageInput, setTargetPageInput] = useState(String(pageNumber));
  const [copyInsteadOfMove, setCopyInsteadOfMove] = useState(false);

  const rows = useMemo(() => buildPageLayerRows(pageAnnotations), [pageAnnotations]);

  if (!isOpen) return null;

  const openTransferForRow = (rowId) => {
    if (transferRowId === rowId) {
      setTransferRowId(null);
      return;
    }
    const suggested = pageNumber < totalPages ? pageNumber + 1 : Math.max(1, pageNumber - 1);
    setTargetPageInput(String(suggested));
    setCopyInsteadOfMove(false);
    setTransferRowId(rowId);
  };

  const executeTransfer = (rowId, explicitPage) => {
    const parsed = Math.max(
      1,
      Math.min(Math.max(1, totalPages), Math.round(Number(explicitPage ?? targetPageInput) || pageNumber))
    );
    if (!copyInsteadOfMove && parsed === pageNumber) {
      return;
    }
    onMoveOrCopyRow?.(rowId, { targetPage: parsed, copy: copyInsteadOfMove });
    setTransferRowId(null);
  };

  return (
    <div
      data-testid="layers-bottom-sheet"
      data-reader-floating-ui="true"
      dir="rtl"
      className="fixed inset-0 z-50 flex flex-col justify-end"
    >
      {/* Light translucent backdrop (rgba(0,0,0,0.35)) so the live PDF page remains clearly visible above */}
      <div
        className="absolute inset-0 transition-opacity"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.35)' }}
        onClick={onClose}
      />

      {/* Half-Height Bottom Sheet */}
      <div
        className="relative z-10 w-full max-w-2xl mx-auto h-[50dvh] bg-[#0B0B0D]/96 backdrop-blur-2xl border-t border-x border-white/12 rounded-t-[26px] shadow-[0_-16px_48px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden"
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle */}
        <div className="flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[#E11D48]/15 border border-[#E11D48]/35 text-[#F43F5E] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-white truncate">
                  طبقات الصفحة (ص {pageNumber})
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#E11D48]/20 text-[#FB7185] border border-[#E11D48]/30 tabular-nums">
                  {rows.length}
                </span>
              </div>
              <p className="text-[11px] text-white/45">
                إخفاء، قفل، ترتيب الظهور، أو نقل الطبقات بين الصفحات
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            data-testid="layers-sheet-close"
            className="w-9 h-9 rounded-xl bg-white/8 hover:bg-white/15 text-white/80 flex items-center justify-center transition-colors shrink-0"
            aria-label="إغلاق طبقات الصفحة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Layer Rows List */}
        <div className="flex-1 overflow-y-auto px-3.5 py-2.5 space-y-2 overscroll-contain">
          {rows.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 py-8">
              <div className="w-12 h-12 rounded-2xl bg-white/6 border border-white/10 flex items-center justify-center text-white/35 mb-3">
                <Layers className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-white/75">لا توجد طبقات في الصفحة {pageNumber}</p>
              <p className="text-xs text-white/40 mt-1">
                أضف نصاً أو صورة أو شكلاً أو رسماً حراً ليظهر هنا وتتحكم به.
              </p>
            </div>
          ) : (
            rows.map((row, idx) => {
              const isTop = idx === 0;
              const isBottom = idx === rows.length - 1;
              const isTransferOpen = transferRowId === row.id;

              return (
                <div
                  key={row.id}
                  data-testid={`layer-row-${row.id}`}
                  className={`rounded-2xl border transition-all ${
                    row.visible
                      ? 'bg-[#141418] border-white/10'
                      : 'bg-[#101013]/70 border-white/5 opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 px-2.5 py-2">
                    <LayerRowThumbnail row={row} />

                    {/* Title & Meta */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white truncate">
                          {row.label}
                        </span>
                        {row.isInkGroup && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#E11D48]/18 text-[#FB7185] text-[10px] font-bold shrink-0 tabular-nums">
                            {row.count}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-white/45">
                        {!row.visible && <span className="text-amber-300/90">مخفي</span>}
                        {row.locked && <span className="text-sky-300/90">مقفل</span>}
                        {row.visible && !row.locked && (
                          <span>الترتيب {rows.length - idx}</span>
                        )}
                      </div>
                    </div>

                    {/* 5 Exact Per-Layer Controls */}
                    <div className="flex items-center gap-1 shrink-0">
                      {/* 1. Show / Hide */}
                      <button
                        type="button"
                        onClick={() => onToggleVisibility?.(row.id)}
                        data-testid={`layer-toggle-vis-${row.id}`}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                          row.visible
                            ? 'bg-white/8 text-white/85 hover:bg-white/15'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-400/35'
                        }`}
                        title={row.visible ? 'إخفاء الطبقة' : 'إظهار الطبقة'}
                        aria-label={row.visible ? 'إخفاء الطبقة' : 'إظهار الطبقة'}
                      >
                        {row.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>

                      {/* 2. Lock / Unlock */}
                      <button
                        type="button"
                        onClick={() => onToggleLock?.(row.id)}
                        data-testid={`layer-toggle-lock-${row.id}`}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                          row.locked
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-400/35'
                            : 'bg-white/8 text-white/75 hover:bg-white/15'
                        }`}
                        title={row.locked ? 'فتح قفل الطبقة' : 'قفل الطبقة'}
                        aria-label={row.locked ? 'فتح قفل الطبقة' : 'قفل الطبقة'}
                      >
                        {row.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      </button>

                      {/* 3. Reorder Z-Index (Up / Down) */}
                      <div className="flex items-center bg-white/6 rounded-xl p-0.5">
                        <button
                          type="button"
                          disabled={isTop}
                          onClick={() => onReorderRow?.(row.id, 'up')}
                          data-testid={`layer-up-${row.id}`}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-white/80 hover:bg-white/12 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                          title="رفع للأمام"
                          aria-label="رفع للأمام"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={isBottom}
                          onClick={() => onReorderRow?.(row.id, 'down')}
                          data-testid={`layer-down-${row.id}`}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-white/80 hover:bg-white/12 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                          title="إنزال للخلف"
                          aria-label="إنزال للخلف"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* 4. Move / Copy Between Pages */}
                      <button
                        type="button"
                        disabled={totalPages <= 1 && !copyInsteadOfMove}
                        onClick={() => openTransferForRow(row.id)}
                        data-testid={`layer-move-btn-${row.id}`}
                        className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors disabled:opacity-30 ${
                          isTransferOpen
                            ? 'bg-[#E11D48] text-white shadow-sm'
                            : 'bg-white/8 text-white/80 hover:bg-white/15'
                        }`}
                        title="نقل إلى صفحة"
                        aria-label="نقل إلى صفحة"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                      </button>

                      {/* 5. Delete */}
                      <button
                        type="button"
                        onClick={() => onDeleteRow?.(row.id)}
                        data-testid={`layer-delete-${row.id}`}
                        className="w-8 h-8 rounded-xl bg-white/8 hover:bg-red-500/25 text-white/70 hover:text-red-300 flex items-center justify-center transition-colors"
                        title="حذف الطبقة"
                        aria-label="حذف الطبقة"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Compact Move / Copy Page Picker */}
                  {isTransferOpen && (
                    <div
                      data-testid={`layer-transfer-picker-${row.id}`}
                      className="px-3 pb-3 pt-2 border-t border-white/8 bg-[#0E0E12]/90 rounded-b-2xl space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={pageNumber <= 1}
                          onClick={() => executeTransfer(row.id, pageNumber - 1)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-30 text-white text-[11px] font-bold transition-colors"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                          <span>الصفحة السابقة</span>
                        </button>
                        <button
                          type="button"
                          disabled={pageNumber >= totalPages}
                          onClick={() => executeTransfer(row.id, pageNumber + 1)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 disabled:opacity-30 text-white text-[11px] font-bold transition-colors"
                        >
                          <span>الصفحة التالية</span>
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>

                        <div className="flex items-center gap-1.5 mr-auto">
                          <label className="text-[11px] text-white/60 whitespace-nowrap">
                            رقم صفحة محدد:
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, totalPages)}
                            value={targetPageInput}
                            onChange={(e) => setTargetPageInput(e.target.value)}
                            className="w-14 px-2 py-1 rounded-lg bg-black/70 border border-white/15 text-center text-xs font-bold text-white focus:outline-none focus:border-[#E11D48] tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() => executeTransfer(row.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] text-white text-[11px] font-black flex items-center gap-1 transition-colors"
                          >
                            <Check className="w-3 h-3" />
                            <span>{copyInsteadOfMove ? 'نسخ' : 'نقل'}</span>
                          </button>
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-[11px] text-white/75 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={copyInsteadOfMove}
                          onChange={(e) => setCopyInsteadOfMove(e.target.checked)}
                          className="w-3.5 h-3.5 rounded accent-[#E11D48]"
                        />
                        <Copy className="w-3 h-3 text-white/55" />
                        <span>نسخ بدل النقل</span>
                        <span className="text-white/40 mr-auto tabular-nums">
                          (1 - {Math.max(1, totalPages)})
                        </span>
                      </label>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
