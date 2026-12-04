import React, { useEffect, useRef, useState } from 'react';
import { X, Crop, RotateCcw, Check } from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';
import { computeCroppedRectNorm } from '../../utils/annotationEngine.js';

const DEFAULT_CROP = { x: 0.05, y: 0.05, width: 0.9, height: 0.9 };

export function ImageCropModal({ isOpen, dataUrl, onClose, onApplyCrop }) {
  const { t } = useI18n();
  const [crop, setCrop] = useState(DEFAULT_CROP);
  const containerRef = useRef(null);
  const dragRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setCrop(DEFAULT_CROP);
    }
  }, [isOpen, dataUrl]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  if (!isOpen || !dataUrl) return null;

  const startHandleDrag = (e, handle) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      rect,
      initial: { ...crop },
    };

    const onMove = (ev) => {
      if (!dragRef.current) return;
      const d = dragRef.current;
      const dx = (ev.clientX - d.startX) / d.rect.width;
      const dy = (ev.clientY - d.startY) / d.rect.height;
      const init = d.initial;

      if (d.handle === 'move') {
        const nx = Math.max(0, Math.min(1 - init.width, init.x + dx));
        const ny = Math.max(0, Math.min(1 - init.height, init.y + dy));
        setCrop({ x: nx, y: ny, width: init.width, height: init.height });
        return;
      }

      let left = init.x;
      let top = init.y;
      let right = init.x + init.width;
      let bottom = init.y + init.height;
      const minSize = 0.1;

      if (d.handle.includes('w')) left = Math.max(0, Math.min(right - minSize, init.x + dx));
      if (d.handle.includes('e')) right = Math.min(1, Math.max(left + minSize, init.x + init.width + dx));
      if (d.handle.includes('n')) top = Math.max(0, Math.min(bottom - minSize, init.y + dy));
      if (d.handle.includes('s')) bottom = Math.min(1, Math.max(top + minSize, init.y + init.height + dy));

      setCrop(
        computeCroppedRectNorm({
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
        })
      );
    };

    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleApply = () => {
    const img = new Image();
    img.onload = () => {
      try {
        const natW = img.naturalWidth || 400;
        const natH = img.naturalHeight || 300;
        const sx = Math.round(crop.x * natW);
        const sy = Math.round(crop.y * natH);
        const sw = Math.max(16, Math.round(crop.width * natW));
        const sh = Math.max(16, Math.round(crop.height * natH));

        const canvas = document.createElement('canvas');
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext('2d');
        if (!ctx) return onClose();
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

        const croppedDataUrl = canvas.toDataURL('image/png');
        const aspectRatio = Number((sw / Math.max(1, sh)).toFixed(3));
        onApplyCrop?.({ dataUrl: croppedDataUrl, aspectRatio });
        onClose();
      } catch {
        onClose();
      }
    };
    img.onerror = () => onClose();
    img.src = dataUrl;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="image-crop-modal"
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up select-none w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#27272A] bg-[#0D0D0F] text-white p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <Crop className="w-4 h-4 text-[#E52521] shrink-0" />
              <span>{t('cropModalTitle')}</span>
            </h2>
            <p className="text-xs text-[#A1A1AA] mt-0.5">{t('cropModalSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-9 h-9 rounded-xl border border-[#27272A] text-[#A1A1AA] hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Crop Canvas Area */}
        <div className="flex items-center justify-center rounded-2xl bg-[#141416] border border-[#27272A] p-4 overflow-hidden">
          <div
            ref={containerRef}
            className="relative inline-block max-h-[48vh] max-w-full select-none"
            style={{ touchAction: 'none' }}
          >
            <img
              src={dataUrl}
              alt=""
              draggable={false}
              className="block max-h-[46vh] max-w-full object-contain pointer-events-none"
            />
            {/* Darkened outer mask */}
            <div className="absolute inset-0 bg-black/55 pointer-events-none" />

            {/* Active Crop Window */}
            <div
              onPointerDown={(e) => startHandleDrag(e, 'move')}
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.width * 100}%`,
                height: `${crop.height * 100}%`,
              }}
              className="absolute border-2 border-[#E52521] bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] cursor-move"
            >
              {/* Rule of thirds subtle grid */}
              <div className="absolute inset-x-0 top-1/3 h-px bg-white/30 pointer-events-none" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-white/30 pointer-events-none" />
              <div className="absolute inset-y-0 left-1/3 w-px bg-white/30 pointer-events-none" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-white/30 pointer-events-none" />

              {/* 4 Corner Handles */}
              {[
                { id: 'nw', cls: '-top-2 -left-2 cursor-nwse-resize' },
                { id: 'ne', cls: '-top-2 -right-2 cursor-nesw-resize' },
                { id: 'se', cls: '-bottom-2 -right-2 cursor-nwse-resize' },
                { id: 'sw', cls: '-bottom-2 -left-2 cursor-nesw-resize' },
              ].map((h) => (
                <button
                  key={h.id}
                  type="button"
                  aria-label={h.id}
                  onPointerDown={(e) => startHandleDrag(e, h.id)}
                  className={`absolute ${h.cls} w-4 h-4 rounded-full bg-white border-2 border-[#E52521] shadow-md`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setCrop({ x: 0, y: 0, width: 1, height: 1 })}
            data-testid="crop-reset-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#27272A] text-xs font-bold text-[#A1A1AA] hover:text-white transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('cropResetBtn')}</span>
          </button>

          <button
            type="button"
            onClick={handleApply}
            data-testid="crop-apply-btn"
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold transition-colors"
          >
            <Check className="w-4 h-4" />
            <span>{t('cropApplyBtn')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default ImageCropModal;
