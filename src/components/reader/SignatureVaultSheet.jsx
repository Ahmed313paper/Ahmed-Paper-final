import React, { useEffect, useRef, useState } from 'react';
import { X, Plus, Trash2, RotateCcw, Check, PenLine, ArrowRight, ArrowLeft } from 'lucide-react';
import {
  deleteSavedSignature,
  listSavedSignatures,
  saveSignatureToVault,
} from '../../utils/fileVault.js';
import { SIGNATURE_INK_PRESETS } from '../../utils/annotationEngine.js';
import { useI18n } from '../../utils/i18n.js';

const STROKE_WIDTH_PRESETS = [
  { id: 'fine', px: 2.2, key: 'sigWidthFine' },
  { id: 'medium', px: 3.6, key: 'sigWidthMedium' },
  { id: 'bold', px: 5.4, key: 'sigWidthBold' },
];

function drawSmoothCanvasStrokes(ctx, strokes, dpr) {
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of strokes) {
    if (!stroke.points || stroke.points.length === 0) continue;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.width;

    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.width / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length - 1; i += 1) {
      const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
      const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Exports drawn strokes to a trimmed, high-DPI transparent PNG data URL
 * removing excess surrounding whitespace while keeping clean margins.
 */
function exportTrimmedSignaturePng(strokes) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxStrokeW = 4;

  for (const s of strokes) {
    maxStrokeW = Math.max(maxStrokeW, s.width || 3);
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (!Number.isFinite(minX)) return null;

  const pad = Math.ceil(maxStrokeW * 2 + 10);
  const w = Math.max(40, Math.ceil(maxX - minX + pad * 2));
  const h = Math.max(24, Math.ceil(maxY - minY + pad * 2));
  const dpr = 2.5;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const shifted = strokes.map((s) => ({
    ...s,
    points: s.points.map((p) => ({
      x: p.x - minX + pad,
      y: p.y - minY + pad,
    })),
  }));

  drawSmoothCanvasStrokes(ctx, shifted, dpr);
  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: w,
    height: h,
  };
}

export default function SignatureVaultSheet({
  open,
  onClose,
  onPlaceSignature,
  onNotify,
}) {
  const { isRtl, t } = useI18n();
  const [mode, setMode] = useState('list'); // 'list' | 'draw'
  const [signatures, setSignatures] = useState([]);
  const [inkColor, setInkColor] = useState(SIGNATURE_INK_PRESETS[0].hex);
  const [strokePreset, setStrokePreset] = useState('medium');
  const [strokes, setStrokes] = useState([]);

  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const activeStrokeRef = useRef(null);

  const loadVault = async () => {
    const list = await listSavedSignatures();
    setSignatures(list);
  };

  useEffect(() => {
    if (!open) return;
    setMode('list');
    setStrokes([]);
    loadVault();
  }, [open]);

  // Redraw high-DPI signature pad whenever strokes or canvas resizes
  useEffect(() => {
    if (!open || mode !== 'draw') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(280, Math.round(rect.width));
    const h = Math.max(180, Math.round(rect.height));

    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const all = activeStrokeRef.current ? [...strokes, activeStrokeRef.current] : strokes;
    drawSmoothCanvasStrokes(ctx, all, dpr);
  }, [open, mode, strokes]);

  if (!open) return null;

  const activeStrokePx =
    STROKE_WIDTH_PRESETS.find((s) => s.id === strokePreset)?.px || 3.6;

  const redrawLive = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const all = activeStrokeRef.current ? [...strokes, activeStrokeRef.current] : strokes;
    drawSmoothCanvasStrokes(ctx, all, dpr);
  };

  const getLocalPoint = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const pt = getLocalPoint(e);
    activeStrokeRef.current = {
      color: inkColor,
      width: activeStrokePx,
      points: [pt],
    };
    redrawLive();
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getLocalPoint(e);
    const pts = activeStrokeRef.current.points;
    const prev = pts[pts.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.5) {
      pts.push(pt);
      redrawLive();
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    drawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes((prev) => [...prev, finished]);
  };

  const handleSaveSignature = async () => {
    if (strokes.length === 0) return;
    const trimmed = exportTrimmedSignaturePng(strokes);
    if (!trimmed) return;
    const saved = await saveSignatureToVault({
      dataUrl: trimmed.dataUrl,
      width: trimmed.width,
      height: trimmed.height,
      color: inkColor,
    });
    if (saved) {
      await loadVault();
      setStrokes([]);
      setMode('list');
      onNotify?.(t('sigSavedToast'), 'success');
    }
  };

  const handleDeleteSig = async (e, id) => {
    e.stopPropagation();
    await deleteSavedSignature(id);
    setSignatures((prev) => prev.filter((s) => s.id !== id));
  };

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-reader-floating-ui="true"
      data-testid="signature-vault-sheet"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-[#111114] border border-white/14 p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-5 text-white shadow-2xl space-y-4"
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden -mt-1" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {mode === 'draw' && (
              <button
                type="button"
                onClick={() => setMode('list')}
                aria-label={t('back')}
                className="w-8 h-8 rounded-xl bg-white/[0.07] hover:bg-white/14 flex items-center justify-center text-white shrink-0"
              >
                <BackIcon className="w-4 h-4 text-[#E52521]" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-white truncate">
                {mode === 'draw' ? t('sigNewBtn').replace(/^\+\s*/, '') : t('sigVaultTitle')}
              </h2>
              <p className="text-xs text-white/60 truncate">{t('sigVaultSubtitle')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-8 h-8 rounded-xl bg-white/[0.06] hover:bg-white/14 flex items-center justify-center text-white/70 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {mode === 'list' ? (
          <div className="space-y-3">
            <button
              type="button"
              data-testid="sig-new-btn"
              onClick={() => {
                setStrokes([]);
                setMode('draw');
              }}
              className="w-full min-h-[46px] rounded-2xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#E52521]/25 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{t('sigNewBtn').replace(/^\+\s*/, '')}</span>
            </button>

            {signatures.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-[#E52521]/15 text-[#E52521] mx-auto flex items-center justify-center">
                  <PenLine className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-white">{t('sigVaultEmpty')}</p>
                <p className="text-xs text-white/55 max-w-xs mx-auto leading-relaxed">
                  {t('sigVaultEmptyDesc')}
                </p>
              </div>
            ) : (
              <div data-testid="sig-vault-list" className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {signatures.map((sig) => (
                  <div
                    key={sig.id}
                    data-testid={`saved-sig-card-${sig.id}`}
                    className="group relative rounded-2xl border border-white/12 bg-white hover:border-[#E52521] overflow-hidden transition-all"
                  >
                    <button
                      type="button"
                      data-testid={`place-sig-btn-${sig.id}`}
                      onClick={() => {
                        onPlaceSignature?.(sig);
                        onClose?.();
                      }}
                      className="w-full h-24 p-3 flex items-center justify-center"
                    >
                      <img
                        src={sig.dataUrl}
                        alt="Signature"
                        className="max-w-full max-h-full object-contain pointer-events-none"
                      />
                    </button>
                    <button
                      type="button"
                      data-testid={`delete-sig-btn-${sig.id}`}
                      onClick={(e) => handleDeleteSig(e, sig.id)}
                      aria-label={t('editDelete')}
                      className="absolute top-2 end-2 w-7 h-7 rounded-lg bg-black/75 text-white/80 hover:bg-[#E52521] hover:text-white flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div data-testid="sig-draw-pad" className="space-y-3">
            {/* Ink color presets + Stroke width toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {SIGNATURE_INK_PRESETS.map((preset) => {
                  const selected = inkColor === preset.hex;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`sig-ink-${preset.id}`}
                      onClick={() => setInkColor(preset.hex)}
                      className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors ${
                        selected
                          ? 'border-[#E52521] bg-[#E52521]/18 text-white'
                          : 'border-white/12 bg-white/[0.04] text-white/70 hover:text-white'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/40"
                        style={{ backgroundColor: preset.hex }}
                      />
                      <span>{t(preset.key)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-white/[0.06]">
                {STROKE_WIDTH_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setStrokePreset(preset.id)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition-colors ${
                      strokePreset === preset.id
                        ? 'bg-[#E52521] text-white'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {t(preset.key)}
                  </button>
                ))}
              </div>
            </div>

            {/* Clean Paper Drawing Canvas */}
            <div className="relative rounded-2xl bg-[#FCFCFA] border-2 border-dashed border-white/25 overflow-hidden">
              <canvas
                ref={canvasRef}
                data-testid="sig-pad-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{ touchAction: 'none' }}
                className="block w-full h-48 cursor-crosshair"
              />
              {strokes.length === 0 && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-[#71717A]">
                  <span className="text-xs font-semibold">{t('sigDrawHint')}</span>
                </div>
              )}
              <div className="pointer-events-none absolute bottom-7 inset-x-8 border-b border-[#D4D4D8]" />
            </div>

            {/* Clear & Save to Vault Actions */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  activeStrokeRef.current = null;
                  setStrokes([]);
                }}
                disabled={strokes.length === 0}
                className="h-11 px-4 rounded-xl border border-white/14 bg-white/[0.05] hover:bg-white/10 text-xs font-bold text-white/80 inline-flex items-center gap-1.5 disabled:opacity-35"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('sigClearBtn')}</span>
              </button>

              <button
                type="button"
                data-testid="sig-save-btn"
                disabled={strokes.length === 0}
                onClick={handleSaveSignature}
                className="flex-1 h-11 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#E52521]/25 disabled:opacity-40 transition-colors"
              >
                <Check className="w-4 h-4" />
                <span>{t('sigSaveToVault')}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
